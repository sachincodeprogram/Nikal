import Booking from "../models/Booking.js";
import Rating from "../models/Rating.js";
import User from "../models/User.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const idOf = (x) => String(x?._id ?? x);

// One rating per person per trip: a passenger may hold several bookings on
// the same ride, but the driver rates them (and they rate the driver) once.
// "Trip" = the ride; the key is the ride plus the person being rated.
const tripKey = (rideId, toUser) => `${idOf(rideId)}:${idOf(toUser)}`;

// Sets `ratedByMe` on each completed booking (plain objects) so the app can
// show "Rated" instead of asking again. A booking counts as rated when I have
// already rated the other person for that ride, on any of its bookings.
export async function markRatedByMe(bookings, userId) {
  const done = bookings.filter((b) => b.status === "completed");
  if (!done.length) return bookings;
  const me = String(userId);
  const otherSide = (b) => (idOf(b.driverId) === me ? b.passengerId : b.driverId);
  const rideIds = [...new Set(done.map((b) => idOf(b.rideId)))];
  const tripBookings = await Booking.find({ rideId: { $in: rideIds }, status: "completed" })
    .select("_id rideId")
    .lean();
  const rideOf = new Map(tripBookings.map((b) => [String(b._id), b.rideId]));
  const rated = await Rating.find({ fromUser: userId, bookingId: { $in: [...rideOf.keys()] } })
    .select("bookingId toUser")
    .lean();
  const keys = new Set(rated.map((r) => tripKey(rideOf.get(String(r.bookingId)), r.toUser)));
  for (const b of done) b.ratedByMe = keys.has(tripKey(b.rideId, otherSide(b)));
  return bookings;
}

export const createRating = asyncHandler(async (req, res) => {
  const { bookingId, stars, comment } = req.body;

  if (!bookingId || !stars) {
    return res.status(400).json({ message: "bookingId and stars are required" });
  }
  if (stars < 1 || stars > 5) {
    return res.status(400).json({ message: "stars must be between 1 and 5" });
  }

  const booking = await Booking.findById(bookingId);
  if (!booking) return res.status(404).json({ message: "Booking not found" });
  if (booking.status !== "completed") {
    return res.status(400).json({ message: "You can only rate a completed booking" });
  }

  const raterId = req.user._id.toString();
  let toUser;
  if (booking.passengerId.toString() === raterId) {
    toUser = booking.driverId;
  } else if (booking.driverId.toString() === raterId) {
    toUser = booking.passengerId;
  } else {
    return res.status(403).json({ message: "You weren't part of this booking" });
  }

  // Already rated this person for this trip on another of its bookings?
  const sameTrip = await Booking.find({ rideId: booking.rideId, status: "completed" }).select("_id").lean();
  const already = await Rating.exists({
    fromUser: req.user._id,
    toUser,
    bookingId: { $in: sameTrip.map((b) => b._id) },
  });
  if (already) {
    return res.status(409).json({ message: "You've already rated this person for this trip" });
  }

  try {
    await Rating.create({ bookingId, fromUser: req.user._id, toUser, stars, comment });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: "You've already rated this booking" });
    }
    throw err;
  }

  // Atomic pipeline update so concurrent ratings for the same user can't
  // race a read-then-write average calculation.
  await User.updateOne({ _id: toUser }, [
    {
      $set: {
        avgRating: {
          $round: [
            {
              $divide: [
                { $add: [{ $multiply: ["$avgRating", "$ratingCount"] }, stars] },
                { $add: ["$ratingCount", 1] },
              ],
            },
            2,
          ],
        },
        ratingCount: { $add: ["$ratingCount", 1] },
      },
    },
  ]);

  res.status(201).json({ ok: true });
});
