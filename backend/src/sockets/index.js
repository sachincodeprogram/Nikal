import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import Booking from "../models/Booking.js";
import Message from "../models/Message.js";
import User from "../models/User.js";
import { notifyUser } from "../services/push.js";
import { canContact, contactClosedReason } from "../services/contact.js";
import { attachLiveTrip, isDriverDriving, registerLiveTripHandlers } from "../services/liveTrip.js";

async function isBookingParticipant(bookingId, userId) {
  const booking = await Booking.findById(bookingId).select("passengerId driverId rideId status");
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
      socket.data.userId = String(payload.sub); // readable via fetchSockets()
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
      // Chat is open only while the booking is confirmed.
      if (!canContact(booking)) {
        socket.emit("chat:notice", { bookingId, text: contactClosedReason(booking.status, booking.driverId?.toString() === socket.userId?.toString() ? "driver" : "passenger"), closed: true });
        return;
      }

      const to =
        booking.passengerId.toString() === socket.userId ? booking.driverId : booking.passengerId;
      const message = await Message.create({ bookingId, from: socket.userId, to, text: text.trim().slice(0, 2000) });
      io.to(`booking:${bookingId}`).emit("message:new", message);
      // Red dot in the recipient's app, wherever they are in it.
      io.to(`user:${to}`).emit("message:unread", { bookingId: String(bookingId) });

      // Phone notification, unless they have this chat open right now.
      const inChat = (await io.in(`booking:${bookingId}`).fetchSockets()).some((s) => s.data.userId === String(to));
      if (!inChat) {
        const sender = await User.findById(socket.userId).select("name").lean();
        notifyUser(to, {
          title: sender?.name ? `${sender.name} ka message` : "Naya message",
          body: message.text.length > 140 ? `${message.text.slice(0, 140)}…` : message.text,
          data: { screen: "Chat", bookingId: String(bookingId), otherUserName: sender?.name ?? "" },
        });
      }

      // A passenger messaging a driver who is driving right now gets told so,
      // and pointed at the live map instead of waiting for a reply.
      const fromPassenger = booking.passengerId.toString() === socket.userId;
      if (fromPassenger && isDriverDriving(booking.rideId)) {
        socket.emit("chat:notice", {
          bookingId,
          text: "Your driver is on the road right now and will reply once it's safe to stop. You can follow their location in Live trip.",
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
