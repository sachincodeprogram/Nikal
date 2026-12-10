import Booking from "../models/Booking.js";
import Ride, { WAIT_MIN_CHOICES } from "../models/Ride.js";
import { hasVerifiedDrivingLicence } from "../models/User.js";
import Vehicle from "../models/Vehicle.js";
import { fetchRoute } from "../services/directions.js";
import { maxPriceFor, suggestPricePerSeat } from "../services/pricing.js";
import { refundPayment } from "../services/payments.js";
import { isLateCancel, parseCancellation } from "../services/cancellation.js";
import { buildPickupPoints, nearestPickupPoint, rideStops, withPickupFares } from "../services/pickupPoints.js";
import { endLiveTrip, isLive, liveAccess, liveWindow, snapshotFor } from "../services/liveTrip.js";
import { notifyRideCancelled, notifyTripFeedback } from "../services/tripNotifications.js";
import { matchRide, sampleWaypoints } from "../services/rideMatching.js";
import { markRatedByMe } from "./ratingController.js";
import { kycRequired, missingKycSteps } from "../services/verification.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { haversineMeters } from "../utils/geo.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MIN_LEAD_MIN = 10; // a ride must leave at least this far in the future
const MAX_AHEAD_DAYS = 60;
const STATUS_TRANSITIONS = ["started", "completed", "cancelled"];

function toGeoPlace({ name, lat, lng }) {
  return { name, loc: { type: "Point", coordinates: [lng, lat] } };
}

// Falls back to a straight from→to line when GOOGLE_MAPS_API_KEY isn't set,
// so ride creation still works in dev without that key configured. Any
// other Directions API failure (bad key, quota, network) still throws.
async function resolveRoute(from, to) {
  try {
    return await fetchRoute({ lat: from.lat, lng: from.lng }, { lat: to.lat, lng: to.lng });
  } catch (err) {
    if (!process.env.GOOGLE_MAPS_API_KEY) {
      console.warn("GOOGLE_MAPS_API_KEY not set — using a straight-line route fallback");
      return {
        polyline: null,
        points: [[from.lat, from.lng], [to.lat, to.lng]],
        distanceMeters: haversineMeters(from, to),
      };
    }
    throw err;
  }
}

export const getPriceSuggestion = asyncHandler(async (req, res) => {
  const { fromLat, fromLng, toLat, toLng } = req.query;
  if (!fromLat || !fromLng || !toLat || !toLng) {
    return res.status(400).json({ message: "fromLat, fromLng, toLat and toLng are required" });
  }

  const from = { lat: Number(fromLat), lng: Number(fromLng) };
  const to = { lat: Number(toLat), lng: Number(toLng) };
  if ([from.lat, from.lng, to.lat, to.lng].some(Number.isNaN)) {
    return res.status(400).json({ message: "fromLat/fromLng/toLat/toLng must be numbers" });
  }

  const route = await resolveRoute(from, to);
  // polyline lets the app draw the route while the driver places pickup points.
  res.json({ ...suggestPricePerSeat(route.distanceMeters / 1000), polyline: route.polyline });
});

export const createRide = asyncHandler(async (req, res) => {
  const { from, to, departureAt, seatsTotal, pricePerSeat, approval, prefs, vehicleId, pickupPoints, waitMin } = req.body;
  if (waitMin != null && !WAIT_MIN_CHOICES.includes(Number(waitMin))) {
    return res.status(400).json({ message: `waitMin must be one of ${WAIT_MIN_CHOICES.join(", ")}` });
  }

  if (!from?.name || from?.lat == null || from?.lng == null) {
    return res.status(400).json({ message: "from.name, from.lat and from.lng are required" });
  }
  if (!to?.name || to?.lat == null || to?.lng == null) {
    return res.status(400).json({ message: "to.name, to.lat and to.lng are required" });
  }
  if (!departureAt || !seatsTotal || !pricePerSeat || !vehicleId) {
    return res
      .status(400)
      .json({ message: "departureAt, seatsTotal, pricePerSeat and vehicleId are required" });
  }
  const departure = new Date(departureAt);
  if (Number.isNaN(departure.getTime())) {
    return res.status(400).json({ message: "departureAt sahi date/time nahi hai" });
  }
  if (departure.getTime() < Date.now() + MIN_LEAD_MIN * 60_000) {
    return res.status(400).json({
      message: `Departure time kam se kam ${MIN_LEAD_MIN} minute baad ka hona chahiye. Beeta hua time nahi chun sakte.`,
    });
  }
  if (departure.getTime() > Date.now() + MAX_AHEAD_DAYS * 86_400_000) {
    return res.status(400).json({ message: `Ride sirf agle ${MAX_AHEAD_DAYS} din tak ke liye publish kar sakte ho` });
  }

  const vehicle = await Vehicle.findOne({ _id: vehicleId, userId: req.user._id });
  if (!vehicle) return res.status(400).json({ message: "Vehicle not found for this user" });

  // Only fully verified drivers may offer rides: complete KYC (mobile number
  // OTP + ID), then a verified licence and vehicle.
  const missingKyc = missingKycSteps(req.user);
  if (missingKyc.length) return kycRequired(res, missingKyc, "publish a ride");
  if (!hasVerifiedDrivingLicence(req.user)) {
    return res.status(403).json({ message: "Ride publish karne se pehle driving licence verify karo (Profile me)." });
  }
  if (!vehicle.verified) {
    return res.status(403).json({
      message: `${vehicle.make} ${vehicle.model} abhi verified nahi hai — RC aur insurance verify hone ke baad ride publish kar sakoge.`,
    });
  }

  const price = Number(pricePerSeat);
  if (!Number.isInteger(price) || price < 1) {
    return res.status(400).json({ message: "Price per seat ek poora number (₹1 ya zyada) hona chahiye" });
  }

  const route = await resolveRoute(from, to);
  const distanceKm = Math.round((route.distanceMeters / 1000) * 10) / 10;
  const cap = maxPriceFor(distanceKm);
  if (cap != null && price > cap) {
    return res.status(400).json({
      message: `Is route (${distanceKm} km) ke liye zyada se zyada ₹${cap} per seat rakh sakte ho. Price kam karo.`,
    });
  }
  const waypoints = sampleWaypoints(route.points, 2).map(([lat, lng]) => ({
    loc: { type: "Point", coordinates: [lng, lat] },
  }));

  const geoFrom = toGeoPlace(from);
  const geoTo = toGeoPlace(to);
  const pickups = buildPickupPoints(pickupPoints, { from: geoFrom, to: geoTo, waypoints, pricePerSeat });
  if (pickups.error) return res.status(400).json({ message: pickups.error });

  const ride = await Ride.create({
    driverId: req.user._id,
    vehicleId,
    from: geoFrom,
    to: geoTo,
    routePolyline: route.polyline,
    distanceKm,
    waypoints,
    pickupPoints: pickups.points,
    waitMin: waitMin == null ? undefined : Number(waitMin),
    departureAt: departure,
    seatsTotal,
    seatsLeft: seatsTotal,
    pricePerSeat: price,
    approval: approval || "auto",
    prefs,
  });

  res.status(201).json(ride);
});

export const searchRides = asyncHandler(async (req, res) => {
  const { fromLat, fromLng, toLat, toLng, date } = req.query;

  if (!fromLat || !fromLng || !toLat || !toLng || !date) {
    return res
      .status(400)
      .json({ message: "fromLat, fromLng, toLat, toLng and date are all required" });
  }
  if (!DATE_RE.test(date)) {
    return res.status(400).json({ message: "date must be in YYYY-MM-DD format" });
  }

  const pickup = { lat: Number(fromLat), lng: Number(fromLng) };
  const drop = { lat: Number(toLat), lng: Number(toLng) };
  if ([pickup.lat, pickup.lng, drop.lat, drop.lng].some(Number.isNaN)) {
    return res.status(400).json({ message: "fromLat/fromLng/toLat/toLng must be numbers" });
  }

  // `date` is the searcher's local calendar day, so bound it by their local
  // midnight, not UTC midnight. tzOffset is Date#getTimezoneOffset() from the
  // app (minutes, IST = -330); older app builds don't send it, so default to IST.
  const parsedOffset = Number(req.query.tzOffset);
  const tzOffsetMin =
    Number.isFinite(parsedOffset) && Math.abs(parsedOffset) <= 14 * 60 ? parsedOffset : -330;
  const [y, m, d] = date.split("-").map(Number);
  const dayStart = new Date(Date.UTC(y, m - 1, d) + tzOffsetMin * 60_000);
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60_000 - 1);

  const candidates = await Ride.find({
    status: "active",
    seatsLeft: { $gt: 0 },
    departureAt: { $gte: dayStart, $lte: dayEnd },
  })
    .populate("driverId", "name avgRating ratingCount blocked")
    .populate("vehicleId", "type make model")
    .lean();

  const myId = req.user?._id?.toString();
  const myBlocked = new Set((req.user?.blocked ?? []).map(String));

  const results = candidates
    .map((ride) => {
      const match = matchRide(ride, pickup, drop);
      if (!match) return null;
      // Where this passenger would board: the driver's pickup point closest
      // to where they search from, with the fare from there.
      const nearestPickup = nearestPickupPoint(ride, pickup, drop);
      return { ...ride, ...match, nearestPickup, passengerFare: nearestPickup?.fare ?? match.passengerFare };
    })
    .filter(Boolean)
    .filter((ride) => {
      if (!myId) return true;
      const driver = ride.driverId;
      if (!driver) return true;
      // Your own ride is not something you can book, so it is not a result.
      if (driver._id.toString() === myId) return false;
      if (myBlocked.has(driver._id.toString())) return false;
      if ((driver.blocked ?? []).some((id) => id.toString() === myId)) return false;
      return true;
    })
    .map((ride) => {
      // driverId.blocked is only needed for the filter above — never expose
      // one driver's block list to whoever is searching.
      if (ride.driverId) delete ride.driverId.blocked;
      return ride;
    })
    .sort((a, b) => new Date(a.departureAt) - new Date(b.departureAt));

  res.json(results);
});

// A driver's own published rides, each with its bookings attached — powers
// the "My Published Rides" screen (pending-request approve/reject + cancel).
export const getMyRides = asyncHandler(async (req, res) => {
  const rides = await Ride.find({ driverId: req.user._id })
    .sort({ departureAt: -1 })
    .populate("vehicleId", "type make model")
    .lean();

  const rideIds = rides.map((r) => r._id);
  const bookings = await Booking.find({ rideId: { $in: rideIds } })
    .populate("passengerId", "name photo avgRating ratingCount")
    .lean();
  await markRatedByMe(bookings, req.user._id);

  const bookingsByRide = new Map();
  for (const booking of bookings) {
    const key = booking.rideId.toString();
    if (!bookingsByRide.has(key)) bookingsByRide.set(key, []);
    bookingsByRide.get(key).push(booking);
  }

  res.json(rides.map((ride) => ({ ...ride, bookings: bookingsByRide.get(ride._id.toString()) || [] })));
});

export const getRide = asyncHandler(async (req, res) => {
  const ride = await Ride.findById(req.params.id)
    .populate("driverId", "name photo avgRating ratingCount")
    .populate("vehicleId")
    .lean();
  if (!ride) return res.status(404).json({ message: "Ride not found" });
  // ?dropLat&dropLng&dropName: where the passenger searched to, offered as a stop.
  const { dropLat, dropLng, dropName } = req.query;
  const searchDrop = dropLat != null && dropLng != null ? { lat: Number(dropLat), lng: Number(dropLng), name: dropName } : null;
  res.json({ ...withPickupFares(ride), stops: rideStops(ride, searchDrop) });
});

// Everything the live trip screen needs in one call. Only the driver and
// confirmed passengers get it; a passenger sees the driver and their own
// booking, the driver sees every confirmed passenger and where they board.
export const getLiveTrip = asyncHandler(async (req, res) => {
  const access = await liveAccess(req.params.id, req.user._id);
  if (!access) return res.status(403).json({ message: "Is ride ka live trip sirf driver aur confirmed passengers dekh sakte hain" });

  const ride = await Ride.findById(req.params.id)
    .select("driverId vehicleId from to routePolyline pickupPoints waitMin departureAt status")
    .populate("driverId", "name photo avgRating")
    .populate("vehicleId", "type make model color plateNo")
    .lean();
  if (!ride) return res.status(404).json({ message: "Ride not found" });

  const shape = (b) => ({
    bookingId: b._id,
    userId: b.passengerId?._id ?? b.passengerId,
    name: b.passengerId?.name,
    photo: b.passengerId?.photo,
    seats: b.seats,
    pickupPointId: b.pickupPointId,
    pickup: b.pickup,
  });

  let passengers = [];
  let me = null;
  if (access.role === "driver") {
    const bookings = await Booking.find({ rideId: ride._id, status: "confirmed" })
      .populate("passengerId", "name photo")
      .lean();
    passengers = bookings.map(shape);
  } else {
    me = shape(access.booking);
  }

  const { driverId: driver, vehicleId: vehicle, ...rest } = ride;
  res.json({
    role: access.role,
    ride: rest,
    driver: { _id: driver?._id, name: driver?.name, photo: driver?.photo, avgRating: driver?.avgRating },
    vehicle,
    passengers,
    me,
    window: liveWindow(ride),
    live: isLive(ride),
    snapshot: snapshotFor(ride._id, access.role, req.user._id),
  });
});

export const updateRideStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  if (!STATUS_TRANSITIONS.includes(status)) {
    return res.status(400).json({ message: `status must be one of ${STATUS_TRANSITIONS.join(", ")}` });
  }

  const ride = await Ride.findById(req.params.id);
  if (!ride) return res.status(404).json({ message: "Ride not found" });
  if (ride.driverId.toString() !== req.user._id.toString()) {
    return res.status(403).json({ message: "Only the driver can update this ride's status" });
  }
  if (["completed", "cancelled", "expired"].includes(ride.status)) {
    return res.status(400).json({ message: `Ride pehle se ${ride.status} hai` });
  }

  // Cancelling (allowed at any time until the ride ends) needs a reason.
  let cancellation;
  if (status === "cancelled") {
    if (req.body.reasonCode === undefined) {
      // App builds up to versionCode 6 send no reason at all. Let them still
      // cancel; remove once those builds are gone from the Play Store.
      cancellation = { by: "driver", reasonCode: "not_given", reasonLabel: "Wajah nahi batayi", late: isLateCancel(ride.departureAt), at: new Date() };
    } else {
      const parsed = parseCancellation(req.body, "ride", { departureAt: ride.departureAt });
      if (parsed.error) return res.status(400).json({ message: parsed.error });
      cancellation = { ...parsed.cancellation, by: "driver" };
    }
    ride.cancellation = cancellation;
  }

  ride.status = status;
  await ride.save();

  if (status === "cancelled") {
    // Pending requests are closed too, so they don't hang around forever.
    const bookings = await Booking.find({ rideId: ride._id, status: { $in: ["confirmed", "pending"] } });
    for (const booking of bookings) {
      const wasConfirmed = booking.status === "confirmed";
      booking.status = "cancelled";
      booking.cancellation = { ...cancellation, rideCancelled: true };
      await booking.save();
      if (wasConfirmed) await refundPayment(booking.paymentId);
    }
    notifyRideCancelled(ride, bookings.map((b) => b.passengerId));
  } else if (status === "completed") {
    const finished = await Booking.find({ rideId: ride._id, status: "confirmed" }).select("_id passengerId").lean();
    await Booking.updateMany({ rideId: ride._id, status: "confirmed" }, { status: "completed" });
    notifyTripFeedback(ride, finished);
  }
  if (status === "cancelled" || status === "completed") endLiveTrip(ride._id);

  res.json(ride);
});
