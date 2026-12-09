import Booking from "../models/Booking.js";
import Message from "../models/Message.js";
import { asyncHandler } from "../utils/asyncHandler.js";

async function bookingFor(req, res) {
  const booking = await Booking.findById(req.params.bookingId).select("passengerId driverId");
  if (!booking) {
    res.status(404).json({ message: "Booking not found" });
    return null;
  }
  const userId = req.user._id.toString();
  if (booking.passengerId.toString() !== userId && booking.driverId.toString() !== userId) {
    res.status(403).json({ message: "You weren't part of this booking" });
    return null;
  }
  return booking;
}

function markRead(bookingId, userId) {
  return Message.updateMany({ bookingId, to: userId, readAt: null }, { readAt: new Date() });
}

// Opening a chat reads it.
export const getMessages = asyncHandler(async (req, res) => {
  const booking = await bookingFor(req, res);
  if (!booking) return;
  await markRead(booking._id, req.user._id);
  const messages = await Message.find({ bookingId: booking._id }).sort({ createdAt: 1 }).lean();
  res.json(messages);
});

// Called while the chat is open and a new message comes in.
export const markMessagesRead = asyncHandler(async (req, res) => {
  const booking = await bookingFor(req, res);
  if (!booking) return;
  await markRead(booking._id, req.user._id);
  res.json({ ok: true });
});

// Unread messages for the red dots: per booking, and split by the role the
// user has in it (My Bookings = passenger, My Published Rides = driver).
export const getUnread = asyncHandler(async (req, res) => {
  const me = req.user._id;
  const rows = await Message.aggregate([
    { $match: { to: me, readAt: null } },
    { $group: { _id: "$bookingId", count: { $sum: 1 } } },
  ]);
  const bookings = await Booking.find({ _id: { $in: rows.map((r) => r._id) } })
    .select("passengerId")
    .lean();
  const passengerOf = new Map(bookings.map((b) => [String(b._id), String(b.passengerId) === String(me)]));

  const byBooking = {};
  let asPassenger = 0;
  let asDriver = 0;
  for (const r of rows) {
    const id = String(r._id);
    if (!passengerOf.has(id)) continue; // booking no longer exists
    byBooking[id] = r.count;
    if (passengerOf.get(id)) asPassenger += r.count;
    else asDriver += r.count;
  }
  res.json({ total: asPassenger + asDriver, asPassenger, asDriver, byBooking });
});
