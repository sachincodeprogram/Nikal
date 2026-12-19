import Booking from "../models/Booking.js";
import Payout from "../models/Payout.js";
import Rating from "../models/Rating.js";
import Report from "../models/Report.js";
import Ride from "../models/Ride.js";
import User from "../models/User.js";
import Vehicle from "../models/Vehicle.js";
import { notifyUser } from "../services/push.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { paginate, paginationParams } from "../utils/pagination.js";

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const DAY_MS = 24 * 60 * 60 * 1000;

// KYC is complete when both steps are done (see services/verification.js):
// an OTP-verified mobile number (`phone` is only ever set from one) and a
// verified ID. These filters let the admin find users by KYC state.
const HAS_PHONE = { phone: { $exists: true, $nin: [null, ""] } };
const NO_PHONE = { $or: [{ phone: { $exists: false } }, { phone: null }, { phone: "" }] };
const KYC_FILTERS = {
  complete: { ...HAS_PHONE, "kyc.status": "verified" },
  incomplete: { $or: [...NO_PHONE.$or, { "kyc.status": { $ne: "verified" } }] },
  no_phone: NO_PHONE,
};

// Booking → which side wrote a rating, and the trip it was for.
const RATING_POPULATE = [
  { path: "fromUser", select: "name phone email photo" },
  { path: "toUser", select: "name phone email photo" },
  {
    path: "bookingId",
    select: "passengerId driverId rideId pickup drop",
    populate: { path: "rideId", select: "from to departureAt" },
  },
];

// Everything the admin dashboard's tiles and signup chart need, in one call.
export const getStats = asyncHandler(async (req, res) => {
  // The last 14 calendar days in India time (YYYY-MM-DD), oldest first.
  const IST_MS = 5.5 * 60 * 60 * 1000;
  const todayIst = new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
  const days = Array.from({ length: 14 }, (_, i) =>
    new Date(Date.parse(todayIst) - (13 - i) * DAY_MS).toISOString().slice(0, 10)
  );
  const since = new Date(`${days[0]}T00:00:00+05:30`);

  const [
    users,
    verifiedUsers,
    kycPending,
    licencesPending,
    vehiclesPending,
    activeRides,
    completedRides,
    bookings,
    openReports,
    pendingPayouts,
    revenue,
    signups,
    kycComplete,
    phoneUnverified,
    ratingSummary,
    activeToday,
    activeWeek,
    recentUsers,
  ] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ isVerified: true }),
    User.countDocuments({ "kyc.status": "pending", banned: { $ne: true } }), // banned users need no review
    User.countDocuments({ "drivingLicence.status": "pending" }),
    Vehicle.countDocuments({ docsStatus: "pending" }),
    Ride.countDocuments({ status: { $in: ["active", "full", "started"] } }),
    Ride.countDocuments({ status: "completed" }),
    Booking.countDocuments({ status: { $in: ["confirmed", "completed"] } }),
    Report.countDocuments({ status: { $in: ["open", "reviewing"] } }),
    Payout.aggregate([{ $match: { status: "pending" } }, { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: "$amount" } } }]),
    Booking.aggregate([
      { $match: { status: { $in: ["confirmed", "completed"] } } },
      { $group: { _id: null, gmv: { $sum: "$amount" }, fees: { $sum: "$serviceFee" } } },
    ]),
    User.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Kolkata" } }, count: { $sum: 1 } } },
    ]),
    User.countDocuments(KYC_FILTERS.complete),
    User.countDocuments(KYC_FILTERS.no_phone),
    Rating.aggregate([
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          avg: { $avg: "$stars" },
          low: { $sum: { $cond: [{ $lte: ["$stars", 2] }, 1, 0] } },
        },
      },
    ]),
    User.countDocuments({ lastActiveAt: { $gte: new Date(Date.now() - DAY_MS) } }),
    User.countDocuments({ lastActiveAt: { $gte: new Date(Date.now() - 7 * DAY_MS) } }),
    User.find()
      .sort({ createdAt: -1 })
      .limit(8)
      .select("name phone email photo role createdAt lastActiveAt kyc.status banned isAdmin device.appVersion")
      .lean(),
  ]);

  const byDay = Object.fromEntries(signups.map((d) => [d._id, d.count]));
  const signupsByDay = days.map((day) => ({ day, count: byDay[day] ?? 0 }));

  res.json({
    users,
    verifiedUsers,
    kycPending,
    licencesPending,
    vehiclesPending,
    activeRides,
    completedRides,
    bookings,
    openReports,
    pendingPayouts: { count: pendingPayouts[0]?.count ?? 0, amount: pendingPayouts[0]?.amount ?? 0 },
    gmv: revenue[0]?.gmv ?? 0,
    serviceFees: revenue[0]?.fees ?? 0,
    signupsByDay,
    kycComplete,
    phoneUnverified,
    ratings: {
      count: ratingSummary[0]?.count ?? 0,
      avg: ratingSummary[0]?.avg ?? null,
      low: ratingSummary[0]?.low ?? 0,
    },
    activeToday,
    activeWeek,
    recentUsers,
  });
});

export const unbanUser = asyncHandler(async (req, res) => {
  const user = await User.findByIdAndUpdate(
    req.params.id,
    { banned: false, $unset: { banReason: 1, bannedAt: 1, bannedBy: 1 } },
    { new: true }
  );
  if (!user) return res.status(404).json({ message: "User not found" });
  res.json(user);
  notifyUser(user._id, {
    title: "Account unblock ho gaya",
    body: "Aap phir se Nikal use kar sakte ho.",
    data: { type: "account_unblocked" },
  });
});

// Everything an admin needs to review one user: the profile with all KYC and
// licence photos, their vehicles, activity counts, and who blocked them.
export const getUserDetail = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!/^[a-f\d]{24}$/i.test(id)) return res.status(404).json({ message: "User not found" });
  const user = await User.findById(id).populate("bannedBy", "name email phone");
  if (!user) return res.status(404).json({ message: "User not found" });

  const uid = user._id;
  const [
    vehicles,
    ridesPublished,
    bookingsAsPassenger,
    reportsAgainst,
    reviewsReceived,
    reviewsGiven,
    ratingsGiven,
    asPassenger,
    asDriver,
    ridesByStatus,
    lastBooking,
    lastRide,
  ] = await Promise.all([
      Vehicle.find({ userId: id }).sort({ createdAt: -1 }),
      Ride.countDocuments({ driverId: id }),
      Booking.countDocuments({ passengerId: id }),
      Report.countDocuments({ reportedId: id }),
      Rating.find({ toUser: id }).sort({ createdAt: -1 }).limit(20).populate(RATING_POPULATE).lean(),
      Rating.find({ fromUser: id }).sort({ createdAt: -1 }).limit(20).populate(RATING_POPULATE).lean(),
      Rating.countDocuments({ fromUser: id }),
      Booking.aggregate([{ $match: { passengerId: uid } }, { $group: { _id: "$status", count: { $sum: 1 }, amount: { $sum: "$amount" } } }]),
      Booking.aggregate([
        { $match: { driverId: uid, status: "completed" } },
        { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: "$amount" } } },
      ]),
      Ride.aggregate([{ $match: { driverId: uid } }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
      Booking.findOne({ passengerId: uid }).sort({ createdAt: -1 }).select("createdAt").lean(),
      Ride.findOne({ driverId: uid }).sort({ createdAt: -1 }).select("createdAt").lean(),
    ]);
  const byStatus = Object.fromEntries(asPassenger.map((s) => [s._id, s]));
  const ridesBy = Object.fromEntries(ridesByStatus.map((s) => [s._id, s.count]));
  // Cancellations this user made: their own bookings, and their own rides.
  const passengerCancels = await Booking.countDocuments({ passengerId: uid, status: "cancelled", "cancellation.by": "passenger" });
  res.json({
    user,
    vehicles,
    stats: {
      ridesPublished,
      bookingsAsPassenger,
      reportsAgainst,
      ratingsGiven,
      tripsAsPassenger: byStatus.completed?.count ?? 0,
      tripsAsDriver: ridesBy.completed ?? 0,
      cancellations: passengerCancels + (ridesBy.cancelled ?? 0),
      spent: byStatus.completed?.amount ?? 0,
      earned: asDriver[0]?.amount ?? 0,
      passengersCarried: asDriver[0]?.count ?? 0,
      lastBookingAt: lastBooking?.createdAt ?? null,
      lastRideAt: lastRide?.createdAt ?? null,
    },
    reviewsReceived,
    reviewsGiven,
  });
});

export const dismissReport = asyncHandler(async (req, res) => {
  const report = await Report.findByIdAndUpdate(req.params.id, { status: "dismissed" }, { new: true });
  if (!report) return res.status(404).json({ message: "Report not found" });
  res.json(report);
});

export const listUsers = asyncHandler(async (req, res) => {
  const { kycStatus, banned, kyc } = req.query;
  // Escaped: an admin typing "+91" must not hit a regex syntax error.
  const q = req.query.q ? new RegExp(escapeRegex(String(req.query.q)), "i") : null;
  const filter = {
    ...(q ? { $or: [{ name: q }, { phone: q }, { email: q }] } : {}),
    ...(kycStatus ? { "kyc.status": kycStatus } : {}),
    ...(KYC_FILTERS[kyc] ? { $and: [KYC_FILTERS[kyc]] } : {}),
    // Older accounts have no `banned` field at all, so "not banned" is $ne.
    ...(banned === "true" ? { banned: true } : banned === "false" ? { banned: { $ne: true } } : {}),
  };
  const result = await paginate(User, filter, paginationParams(req));
  const ids = result.items.map((u) => u._id);
  const [rides, bookings] = await Promise.all([
    Ride.aggregate([{ $match: { driverId: { $in: ids } } }, { $group: { _id: "$driverId", count: { $sum: 1 } } }]),
    Booking.aggregate([{ $match: { passengerId: { $in: ids } } }, { $group: { _id: "$passengerId", count: { $sum: 1 } } }]),
  ]);
  const ridesOf = Object.fromEntries(rides.map((r) => [String(r._id), r.count]));
  const bookingsOf = Object.fromEntries(bookings.map((b) => [String(b._id), b.count]));
  result.items = result.items.map((u) => ({
    ...u,
    activity: { rides: ridesOf[String(u._id)] ?? 0, bookings: bookingsOf[String(u._id)] ?? 0 },
  }));
  res.json(result);
});

export const verifyUser = asyncHandler(async (req, res) => {
  const user = await User.findByIdAndUpdate(
    req.params.id,
    { isVerified: true, "kyc.status": "verified", "kyc.verifiedVia": "manual", "kyc.reviewedAt": new Date(), $unset: { "kyc.rejectionReason": 1 } },
    { new: true }
  );
  if (!user) return res.status(404).json({ message: "User not found" });
  res.json(user);
  notifyUser(user._id, {
    title: "KYC verified ✅",
    body: "Aapki identity verify ho gayi. Verified badge ab sabko dikhega.",
    data: { type: "kyc_verified" },
  });
});

export const rejectUserKyc = asyncHandler(async (req, res) => {
  const reason = req.body.reason || "Documents unclear";
  const user = await User.findByIdAndUpdate(
    req.params.id,
    { isVerified: false, "kyc.status": "rejected", "kyc.rejectionReason": reason, "kyc.reviewedAt": new Date() },
    { new: true }
  );
  if (!user) return res.status(404).json({ message: "User not found" });
  res.json(user);
  notifyUser(user._id, {
    title: "KYC reject hui",
    body: `${reason}. Profile me jaakar dobara bhejo.`,
    data: { type: "kyc_rejected" },
  });
});

// Driver documents: vehicles (RC + insurance) and driving licences.
export const listVehicles = asyncHandler(async (req, res) => {
  const { docsStatus } = req.query;
  const filter = docsStatus ? { docsStatus } : {};
  const result = await paginate(Vehicle, filter, {
    ...paginationParams(req),
    populate: { path: "userId", select: "name phone email" },
  });
  res.json(result);
});

export const verifyVehicle = asyncHandler(async (req, res) => {
  const vehicle = await Vehicle.findByIdAndUpdate(
    req.params.id,
    { verified: true, docsStatus: "verified", $unset: { rejectionReason: 1 } },
    { new: true }
  );
  if (!vehicle) return res.status(404).json({ message: "Vehicle not found" });
  res.json(vehicle);
  notifyUser(vehicle.userId, {
    title: "Gaadi verified ✅",
    body: `${vehicle.make} ${vehicle.model} (${vehicle.plateNo}) verify ho gayi.`,
    data: { type: "vehicle_verified", vehicleId: vehicle._id },
  });
});

export const rejectVehicle = asyncHandler(async (req, res) => {
  const reason = req.body.reason || "Documents saaf nahi hain";
  const vehicle = await Vehicle.findByIdAndUpdate(
    req.params.id,
    { verified: false, docsStatus: "rejected", rejectionReason: reason },
    { new: true }
  );
  if (!vehicle) return res.status(404).json({ message: "Vehicle not found" });
  res.json(vehicle);
  notifyUser(vehicle.userId, {
    title: "Gaadi ke documents reject hue",
    body: `${vehicle.plateNo}: ${reason}. Profile me jaakar dobara bhejo.`,
    data: { type: "vehicle_rejected", vehicleId: vehicle._id },
  });
});

export const listDrivingLicences = asyncHandler(async (req, res) => {
  const { status } = req.query;
  const filter = status
    ? { "drivingLicence.status": status }
    : { "drivingLicence.status": { $in: ["pending", "verified", "rejected"] } };
  const result = await paginate(User, filter, paginationParams(req));
  res.json(result);
});

export const verifyDrivingLicence = asyncHandler(async (req, res) => {
  const user = await User.findByIdAndUpdate(
    req.params.id,
    { "drivingLicence.status": "verified", "drivingLicence.reviewedAt": new Date(), $unset: { "drivingLicence.rejectionReason": 1 } },
    { new: true }
  );
  if (!user) return res.status(404).json({ message: "User not found" });
  res.json(user);
  notifyUser(user._id, {
    title: "Driving licence verified ✅",
    body: "Ab aap ride publish kar sakte ho (gaadi bhi verified honi chahiye).",
    data: { type: "dl_verified" },
  });
});

export const rejectDrivingLicence = asyncHandler(async (req, res) => {
  const reason = req.body.reason || "Licence ki photo saaf nahi hai";
  const user = await User.findByIdAndUpdate(
    req.params.id,
    { "drivingLicence.status": "rejected", "drivingLicence.rejectionReason": reason, "drivingLicence.reviewedAt": new Date() },
    { new: true }
  );
  if (!user) return res.status(404).json({ message: "User not found" });
  res.json(user);
  notifyUser(user._id, {
    title: "Driving licence reject hua",
    body: `${reason}. Profile me jaakar dobara bhejo.`,
    data: { type: "dl_rejected" },
  });
});

export const banUser = asyncHandler(async (req, res) => {
  const reason = String(req.body.reason ?? "").trim().slice(0, 300) || "Nikal ki policy ka ullanghan";
  const target = await User.findById(req.params.id);
  if (!target) return res.status(404).json({ message: "User not found" });
  if (target._id.equals(req.user._id)) {
    return res.status(400).json({ message: "Aap khud ko block nahi kar sakte" });
  }
  if (target.isAdmin) {
    return res.status(400).json({ message: "Admin account block nahi ho sakta — pehle admin access hatao" });
  }

  target.banned = true;
  target.banReason = reason;
  target.bannedAt = new Date();
  target.bannedBy = req.user._id;
  await target.save();
  res.json(target);
  // Sent while the device token is still on file, so the user learns why.
  notifyUser(target._id, {
    title: "Account block ho gaya",
    body: `${reason}. Sawal ho to Nikal support se sampark karein.`,
    data: { type: "account_blocked" },
  });
});

// All trip feedback (both directions), newest first. `stars=low` is 1–2★,
// `withComment=true` only reviews that have written feedback.
export const listRatings = asyncHandler(async (req, res) => {
  const { stars, withComment } = req.query;
  const filter = {
    ...(stars === "low" ? { stars: { $lte: 2 } } : /^[1-5]$/.test(String(stars ?? "")) ? { stars: Number(stars) } : {}),
    ...(withComment === "true" ? { comment: { $exists: true, $nin: [null, ""] } } : {}),
  };
  const result = await paginate(Rating, filter, { ...paginationParams(req), populate: RATING_POPULATE });
  res.json(result);
});

export const listRides = asyncHandler(async (req, res) => {
  const { status } = req.query;
  const filter = status ? { status } : {};
  const result = await paginate(Ride, filter, {
    ...paginationParams(req),
    populate: [
      { path: "driverId", select: "name phone email" },
      { path: "vehicleId", select: "type make model plateNo color" },
    ],
  });
  res.json(result);
});

export const listBookings = asyncHandler(async (req, res) => {
  const { status } = req.query;
  const filter = status ? { status } : {};
  const result = await paginate(Booking, filter, {
    ...paginationParams(req),
    populate: [
      { path: "rideId", select: "from to departureAt status" },
      { path: "passengerId", select: "name phone email" },
      { path: "driverId", select: "name phone email" },
    ],
  });
  res.json(result);
});

export const listReports = asyncHandler(async (req, res) => {
  const { status } = req.query;
  const filter = status ? { status } : {};
  const result = await paginate(Report, filter, {
    ...paginationParams(req),
    populate: [
      { path: "reporterId", select: "name phone" },
      { path: "reportedId", select: "name phone" },
    ],
  });
  res.json(result);
});

export const resolveReport = asyncHandler(async (req, res) => {
  const report = await Report.findByIdAndUpdate(
    req.params.id,
    { status: "resolved" },
    { new: true }
  );
  if (!report) return res.status(404).json({ message: "Report not found" });
  res.json(report);
});

export const listPayouts = asyncHandler(async (req, res) => {
  const { status } = req.query;
  const filter = status ? { status } : {};
  const result = await paginate(Payout, filter, {
    ...paginationParams(req),
    populate: [{ path: "driverId", select: "name phone" }],
  });
  res.json(result);
});

export const markPayoutPaid = asyncHandler(async (req, res) => {
  const payout = await Payout.findByIdAndUpdate(req.params.id, { status: "paid" }, { new: true });
  if (!payout) return res.status(404).json({ message: "Payout not found" });
  res.json(payout);
});
