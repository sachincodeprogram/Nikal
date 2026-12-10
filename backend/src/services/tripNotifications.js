// Push messages for bookings and the live trip, so nobody has to phone the
// other side to find out what changed. Every function is fire-and-forget:
// notifyUser never rejects.
import User from "../models/User.js";
import { notifyUser } from "./push.js";

// The app serves India, so times in notifications are IST.
export function istTime(date) {
  return new Date(date).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
}

export function istDateTime(date) {
  return new Date(date).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function pickupLine(ride, booking) {
  const points = ride.pickupPoints ?? [];
  const i = points.findIndex((p) => booking.pickupPointId && p._id.toString() === booking.pickupPointId.toString());
  const point = i >= 0 ? points[i] : null;
  const name = point?.name ?? booking.pickup?.name ?? ride.from?.name;
  const when = istTime(new Date(ride.departureAt).getTime() + (point?.offsetMin ?? 0) * 60_000);
  return `Pickup ${i >= 0 ? i + 1 : 1}: ${name}, ${when}`;
}

function dropLine(ride, booking) {
  const name = booking.drop?.name || ride.to?.name;
  return `Drop: ${name} · ₹${booking.amount}`;
}

export function notifyNewBooking(ride, booking, passengerName) {
  const confirmed = booking.status === "confirmed";
  notifyUser(ride.driverId, {
    title: confirmed ? "Nayi booking confirm hui" : "Nayi booking request",
    body: `${passengerName ?? "Passenger"}, ${booking.seats} seat · ${pickupLine(ride, booking)} · ${dropLine(ride, booking)}${confirmed ? "" : " · Approve ya reject karo"}`,
    data: { screen: "DriverRides", rideId: ride._id },
  });
}

export function notifyBookingDecision(ride, booking) {
  const confirmed = booking.status === "confirmed";
  notifyUser(booking.passengerId, {
    title: confirmed ? "Booking confirm ho gayi" : "Booking request reject hui",
    body: confirmed
      ? `${pickupLine(ride, booking)} · ${dropLine(ride, booking)}`
      : `${ride.from.name} → ${ride.to.name}, ${istDateTime(ride.departureAt)}. Doosri ride dhoondh sakte ho.`,
    data: { screen: "MyBookings", rideId: ride._id },
  });
}

// `passengerName` is shown to the driver; the reason goes to whoever didn't cancel.
export function notifyBookingCancelled(ride, booking, byDriver, { passengerName, refunded } = {}) {
  const route = `${ride.from.name} → ${ride.to.name}, ${istDateTime(ride.departureAt)}`;
  const reason = booking.cancellation?.reasonLabel ? `Wajah: ${booking.cancellation.reasonLabel}.` : "";
  if (byDriver) {
    notifyUser(booking.passengerId, {
      title: "Driver ne aapki booking cancel ki",
      body: [route, reason, refunded ? "Payment refund ho jayega." : "", "Doosri ride dhoondh lo."].filter(Boolean).join(" "),
      data: { screen: "MyBookings", rideId: String(ride._id) },
    });
  } else {
    const seats = `${booking.seats} seat${booking.seats > 1 ? "s" : ""} wapas khul gayi.`;
    notifyUser(booking.driverId, {
      title: `${passengerName ?? "Passenger"} ne booking cancel ki`,
      body: [route, reason, seats].filter(Boolean).join(" "),
      data: { screen: "DriverRides", rideId: String(ride._id) },
    });
  }
}

export function notifyRideCancelled(ride, passengerIds) {
  const reason = ride.cancellation?.reasonLabel ? ` Wajah: ${ride.cancellation.reasonLabel}.` : "";
  for (const id of new Set(passengerIds.map(String))) {
    notifyUser(id, {
      title: "Driver ne ride cancel kar di",
      body: `${ride.from.name} → ${ride.to.name}, ${istDateTime(ride.departureAt)}.${reason} Payment hua tha to refund ho jayega. Doosri ride dhoondh lo.`,
      data: { screen: "MyBookings", rideId: String(ride._id) },
    });
  }
}

// When a trip ends (closed by the driver or by the sweep): ask both sides
// for feedback. Each passenger rates the driver; the driver rates the
// passengers. `bookings` are the bookings that just became "completed".
// A tap opens the rating screen directly when there is one person to rate.
export async function notifyTripFeedback(ride, bookings) {
  try {
    if (!bookings.length) return;
    // One entry per passenger, even if they held several bookings.
    const byPassenger = new Map();
    for (const b of bookings) {
      const id = String(b.passengerId?._id ?? b.passengerId);
      if (!byPassenger.has(id)) byPassenger.set(id, b);
    }
    const users = await User.find({ _id: { $in: [...byPassenger.keys(), String(ride.driverId)] } })
      .select("name")
      .lean();
    const nameOf = (id) => users.find((u) => String(u._id) === String(id))?.name?.trim() ?? "";
    const route = `${ride.from.name} → ${ride.to.name}`;
    const driverName = nameOf(ride.driverId);

    for (const [passengerId, b] of byPassenger) {
      notifyUser(passengerId, {
        title: "Your trip is complete. How was your ride?",
        body: `Thank you for travelling with ${driverName || "your driver"} (${route}). Please take a moment to rate your driver and share your feedback. It helps keep our community safe and reliable.`,
        data: { screen: "RateTrip", rideId: String(ride._id), bookingId: String(b._id), rateeName: driverName },
      });
    }

    const only = byPassenger.size === 1 ? [...byPassenger.entries()][0] : null;
    notifyUser(ride.driverId, {
      title: "Trip completed successfully",
      body: only
        ? `Thank you for driving with Nikal (${route}). Please rate ${nameOf(only[0]) || "your passenger"} and share your feedback. It helps other drivers travel with confidence.`
        : `Thank you for driving with Nikal (${route}). Please rate your ${byPassenger.size} passengers and share your feedback. It helps other drivers travel with confidence.`,
      data: only
        ? { screen: "RateTrip", rideId: String(ride._id), bookingId: String(only[1]._id), rateeName: nameOf(only[0]) }
        : { screen: "DriverRides", rideId: String(ride._id) },
    });
  } catch (err) {
    console.error("Feedback push failed:", err.message);
  }
}

// A request the driver never answered closed when the ride did.
export function notifyRequestExpired(ride, passengerIds) {
  for (const id of new Set(passengerIds.map(String))) {
    notifyUser(id, {
      title: "Booking request expire ho gayi",
      body: `${ride.from.name} → ${ride.to.name}, ${istDateTime(ride.departureAt)}. Driver ne time par accept nahi ki. Koi payment nahi kata.`,
      data: { screen: "MyBookings", rideId: String(ride._id) },
    });
  }
}

// Sent automatically from the driver's live position: the driver never
// taps anything for these.
export function notifyDriverApproaching({ rideId, recipients, pointName, distanceM }) {
  const minutes = Math.max(2, Math.round(((distanceM * 1.3) / 1000 / 22) * 60));
  for (const id of recipients) {
    notifyUser(id, {
      title: `Driver lagbhag ${minutes} min me pahunchega`,
      body: `${pointName} par aa jao. Live map par gaadi dekho.`,
      data: { screen: "LiveTrip", rideId: String(rideId) },
    });
  }
}

export function notifyDriverArrived({ rideId, recipients, pointName, vehicleLabel, waitMin }) {
  for (const id of recipients) {
    notifyUser(id, {
      title: `Driver ${pointName} par pahunch gaya`,
      body: `${vehicleLabel ? `Gaadi: ${vehicleLabel}. ` : ""}Driver ${waitMin} min tak rukega.`,
      data: { screen: "LiveTrip", rideId: String(rideId) },
    });
  }
}

const DRIVER_STATUS = {
  on_way: ["Driver nikal gaya hai", "Live map par dekho driver kahan hai"],
  arrived: ["Driver pickup par pahunch gaya", "Apne pickup point par aa jao"],
  waiting: ["Driver aapka wait kar raha hai", "Jaldi pickup point par pahuncho"],
};
const PASSENGER_STATUS = {
  coming: "aa raha hai",
  at_pickup: "pickup point par pahunch gaya",
  late_5: "5 min late hai",
  late_10: "10 min late hai",
};

// A live-trip status tap: a driver's goes to every confirmed passenger, a
// passenger's goes to the driver.
export function notifyTripStatus({ rideId, code, recipients, senderName }) {
  let title;
  let body;
  if (DRIVER_STATUS[code]) [title, body] = DRIVER_STATUS[code];
  else if (PASSENGER_STATUS[code]) {
    title = `${senderName || "Passenger"} ${PASSENGER_STATUS[code]}`;
    body = "Live trip me dekho";
  } else return;
  for (const id of recipients) {
    notifyUser(id, { title, body, data: { screen: "LiveTrip", rideId: String(rideId) } });
  }
}
