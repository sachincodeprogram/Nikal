import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import Booking from "../models/Booking.js";
import Message from "../models/Message.js";
import { attachLiveTrip, isDriverDriving, registerLiveTripHandlers } from "../services/liveTrip.js";

async function isBookingParticipant(bookingId, userId) {
  const booking = await Booking.findById(bookingId).select("passengerId driverId rideId");
  if (!booking) return null;
  const isParticipant = [booking.passengerId, booking.driverId].some((id) => id.toString() === userId);
  return isParticipant ? booking : null;
}

export const initSockets = (httpServer) => {
  const io = new Server(httpServer, {
    cors: { origin: process.env.CLIENT_ORIGIN || "*" },
  });

  io.use((socket, next) => {
    try {
      const payload = jwt.verify(socket.handshake.auth?.token, process.env.JWT_SECRET);
      socket.userId = payload.sub;
      next();
    } catch (err) {
      next(new Error("Unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    // Chat: one room per booking, restricted to its two participants.
    socket.on("booking:join", async (bookingId) => {
      const booking = await isBookingParticipant(bookingId, socket.userId);
      if (booking) socket.join(`booking:${bookingId}`);
    });

    socket.on("message:send", async ({ bookingId, text }) => {
      if (!text?.trim()) return;
      const booking = await isBookingParticipant(bookingId, socket.userId);
      if (!booking) return;

      const to =
        booking.passengerId.toString() === socket.userId ? booking.driverId : booking.passengerId;
      const message = await Message.create({ bookingId, from: socket.userId, to, text });
      io.to(`booking:${bookingId}`).emit("message:new", message);

      // A passenger messaging a driver who is driving right now gets told so,
      // and pointed at the live map instead of waiting for a reply.
      const fromPassenger = booking.passengerId.toString() === socket.userId;
      if (fromPassenger && isDriverDriving(booking.rideId)) {
        socket.emit("chat:notice", {
          bookingId,
          text: "Driver abhi gaadi chala rahe hain, isliye reply nahi kar payenge. Live trip me unki location dekho.",
        });
      }
    });

    // Live trip: driver and confirmed passengers see each other around
    // departure time. Rules live in services/liveTrip.js.
    registerLiveTripHandlers(socket);
  });

  attachLiveTrip(io);
  return io;
};
