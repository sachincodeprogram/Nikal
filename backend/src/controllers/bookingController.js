import Booking from "../models/Booking.js";
import Ride from "../models/Ride.js";
import User from "../models/User.js";
import { parseCancellation } from "../services/cancellation.js";
import { refundPayment } from "../services/payments.js";
import { forgetPassenger, refreshTripPlan } from "../services/liveTrip.js";
import { chooseDrop, choosePickupPoint } from "../services/pickupPoints.js";
import { notifyBookingCancelled, notifyBookingDecision, notifyNewBooking } from "../services/tripNotifications.js";
import { matchRide } from "../services/rideMatching.js";
import { markRatedByMe } from "./ratingController.js";
import { kycRequired, missingKycSteps } from "../services/verification.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const APPROVAL_STATUSES = ["confirmed", "rejected"];
const CLOSED_STATUSES = ["cancelled", "rejected", "completed"];

// Takes seats off a ride in one step, only if they are still free, so two
// passengers booking at the same moment cannot both get the last seat.
// Returns the updated ride, or null when the seats are gone.
async function takeSeats(rideId, seats, statuses = ["active"]) {
  const ride = await Ride.findOneAndUpdate(
    { _id: rideId, status: { $in: statuses }, seatsLeft: { $gte: seats } },
    { $inc: { seatsLeft: -seats } },
    { new: true }
  );
  if (ride && ride.seatsLeft <= 0) {
    await Ride.updateOne({ _id: rideId, seatsLeft: { $lte: 0 }, status: "active" }, { $set: { status: "full" } });
    ride.status = "full";
  }
  return ride;
}

async function giveSeatsBack(rideId, seats) {
  await Ride.updateOne({ _id: rideId }, { $inc: { seatsLeft: seats } });
  await Ride.updateOne({ _id: rideId, status: "full", seatsLeft: { $gt: 0 } }, { $set: { status: "active" } });
}

function toGeoStop({ name, lat, lng }) {
  return { name, loc: { type: "Point", coordinates: [lng, lat] } };
}

export const createBooking = asyncHandler(async (req, res) => {
  const { rideId, seats, pickup, drop, dropPointId } = req.body;
  // Where they get off: dropPointId ("end" or one of the ride's pins), or
  // drop coordinates (a searched place, and older app builds).
  const hasDrop = !!dropPointId || (drop?.lat != null && drop?.lng != null);

  if (!rideId || !seats || pickup?.lat == null || pickup?.lng == null || !hasDrop) {
    return res
      .status(400)
      .json({ message: "rideId, seats, pickup {lat,lng} and dropPointId or drop {lat,lng} are required" });
  }
  if (!Number.isInteger(seats) || seats < 1) return res.status(400).json({ message: "seats must be a whole number, at least 1" });
  // Only passengers with complete KYC (mobile number OTP + ID) may book.
  const missingKyc = missingKycSteps(req.user);
  if (missingKyc.length) return kycRequired(res, missingKyc, "book a ride");

  const ride = await Ride.findById(rideId);
  if (!ride) return res.status(404).json({ message: "Ride not found" });
  if (ride.driverId.toString() === req.user._id.toString()) {
    return res.status(400).json({ message: "You cannot book your own ride" });
  }
  if (ride.status !== "active") {
    return res.status(400).json({ message: `Ride is not open for booking (status: ${ride.status})` });
  }
  if (ride.seatsLeft < seats) {
    return res.status(400).json({ message: "Not enough seats left" });
  }
  // One open booking per passenger per ride: a double tap or a second try
  // must not book (and charge) twice.
  const open = await Booking.findOne({
    rideId: ride._id,
    passengerId: req.user._id,
    status: { $in: ["pending", "confirmed"] },
  });
  if (open) {
    return res.status(409).json({
      message:
        open.status === "pending"
          ? "Is ride ke liye aapki request pehle se bheji hui hai. Driver ke jawab ka intezaar karo."
          : "Aap is ride me pehle se booked ho. My Bookings me dekho.",
      bookingId: open._id,
    });
  }

  // Passengers board only at one of the driver's pickup points, never at an
  // ad-hoc spot, so the driver need not take calls on the road about where
  // to meet. Rides published before pickup points existed have none.
  let boardAt = pickup;
  const point = choosePickupPoint(ride, req.body.pickupPointId, pickup);
  if (ride.pickupPoints?.length && !point) {
    return res.status(400).json({ message: "Yeh pickup point is ride me nahi hai. Driver ka koi pickup point chuno." });
  }
  if (point) {
    const [lng, lat] = point.loc.coordinates;
    boardAt = { name: point.name, lat, lng };
  }

  const dropChoice = chooseDrop(ride, dropPointId, drop);
  if (dropChoice.error) return res.status(400).json({ message: dropChoice.error });
  const getOffAt = dropChoice.drop;

  const match = matchRide(ride, boardAt, getOffAt);
  if (!match) {
    return res.status(400).json({ message: "Drop point pickup ke baad route par hona chahiye. Aage wala point chuno." });
  }

  const autoConfirm = ride.approval === "auto";
  let rideNow = ride;
  if (autoConfirm) {
    rideNow = await takeSeats(ride._id, seats);
    if (!rideNow) return res.status(409).json({ message: "Itni seats ab khaali nahi hain. Kisi ne abhi book kar li." });
  }

  let booking;
  try {
    booking = await Booking.create({
    rideId: ride._id,
    passengerId: req.user._id,
    driverId: ride.driverId,
    seats,
    pickup: toGeoStop(boardAt),
    pickupPointId: point?._id,
    drop: toGeoStop(getOffAt),
    dropPointId: dropChoice.dropPointId,
    amount: match.passengerFare * seats,
    status: autoConfirm ? "confirmed" : "pending",
    respondedAt: autoConfirm ? new Date() : undefined,
    });
  } catch (err) {
    if (autoConfirm) await giveSeatsBack(ride._id, seats);
    throw err;
  }

  if (autoConfirm) refreshTripPlan(ride._id);
  notifyNewBooking(rideNow, booking, req.user.name);
  res.status(201).json(booking);
});

export const getMyBookings = asyncHandler(async (req, res) => {
  const bookings = await Booking.find({ passengerId: req.user._id })
    .sort({ createdAt: -1 })
    .populate("rideId", "from to departureAt status pickupPoints")
    .populate("driverId", "name photo avgRating ratingCount")
    .lean();
  res.json(await markRatedByMe(bookings, req.user._id));
});

export const getDriverBookings = asyncHandler(async (req, res) => {
  const bookings = await Booking.find({ driverId: req.user._id })
    .sort({ createdAt: -1 })
    .populate("rideId", "from to departureAt status")
    .populate("passengerId", "name photo avgRating ratingCount");
  res.json(bookings);
});

// Driver approves/rejects a booking that needed manual approval.
export const updateBookingStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  if (!APPROVAL_STATUSES.includes(status)) {
    return res.status(400).json({ message: `status must be one of ${APPROVAL_STATUSES.join(", ")}` });
  }

  const booking = await Booking.findById(req.params.id);
  if (!booking) return res.status(404).json({ message: "Booking not found" });
  if (booking.driverId.toString() !== req.user._id.toString()) {
    return res.status(403).json({ message: "Only the driver can approve or reject this booking" });
  }
  if (booking.status !== "pending") {
    return res.status(400).json({ message: `Booking is already ${booking.status}` });
  }

  let ride = await Ride.findById(booking.rideId);
  if (status === "confirmed") {
    ride = await takeSeats(booking.rideId, booking.seats, ["active", "started"]);
    if (!ride) {
      return res.status(400).json({ message: "Itni seats khaali nahi hain, yeh request confirm nahi ho sakti." });
    }
  }

  booking.status = status;
  booking.respondedAt = new Date();
  await booking.save();
  if (ride) notifyBookingDecision(ride, booking);
  if (status === "confirmed") refreshTripPlan(booking.rideId);
  res.json(booking);
});

// Passenger or driver cancels a pending/confirmed booking, at any time before
// the ride ends, with a reason (body: { reasonCode, note? }). Confirmed
// bookings free their seats on the ride and trigger a refund.
export const cancelBooking = asyncHandler(async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking) return res.status(404).json({ message: "Booking not found" });

  const isPassenger = booking.passengerId.toString() === req.user._id.toString();
  const isDriver = booking.driverId.toString() === req.user._id.toString();
  if (!isPassenger && !isDriver) {
    return res.status(403).json({ message: "Not authorized to cancel this booking" });
  }
  if (CLOSED_STATUSES.includes(booking.status)) {
    return res.status(400).json({ message: `Booking pehle se ${booking.status} hai` });
  }

  const ride = await Ride.findById(booking.rideId);
  if (ride && ["completed", "cancelled", "expired"].includes(ride.status)) {
    return res.status(400).json({ message: `Ride pehle se ${ride.status} hai` });
  }

  // A driver who is also the passenger (own test booking) cancels as passenger.
  const by = isPassenger ? "passenger" : "driver";
  const { cancellation, error } = parseCancellation(req.body, by === "passenger" ? "passenger" : "driverBooking", {
    departureAt: ride?.departureAt ?? new Date(),
  });
  if (error) return res.status(400).json({ message: error });

  // Only one cancel can win, even if both sides tap at the same moment.
  const before = await Booking.findOneAndUpdate(
    { _id: booking._id, status: { $in: ["pending", "confirmed"] } },
    { status: "cancelled", cancellation: { ...cancellation, by } },
    { new: false }
  );
  if (!before) return res.status(409).json({ message: "Booking pehle hi band ho chuki hai" });

  const wasConfirmed = before.status === "confirmed";
  if (wasConfirmed) {
    if (ride) {
      const updated = await Ride.findByIdAndUpdate(ride._id, { $inc: { seatsLeft: before.seats } }, { new: true });
      if (updated?.status === "full" && updated.seatsLeft > 0) {
        await Ride.updateOne({ _id: ride._id, status: "full" }, { status: "active" });
      }
    }
    await refundPayment(before.paymentId);
    await forgetPassenger(before.rideId, before.passengerId);
  }

  const saved = await Booking.findById(booking._id);
  if (ride) {
    const passenger = by === "passenger" ? await User.findById(saved.passengerId).select("name").lean() : null;
    notifyBookingCancelled(ride, saved, by === "driver", {
      passengerName: passenger?.name,
      refunded: wasConfirmed && !!saved.paymentId,
    });
  }

  res.json(saved);
});
