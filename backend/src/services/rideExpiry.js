// Closes rides that were never closed by hand. The app has no "start" or
// "complete" button, so without this every ride would stay open forever:
// passengers could never rate, and old rides would linger as "active".
//
// A ride still open EXPIRE_AFTER_HOURS after departure is closed:
//  - it had confirmed passengers (or was started) -> "completed": the trip is
//    taken to have happened, as carpool apps commonly do, and the
//    passengers and driver are asked to rate each other;
//  - nobody was confirmed -> "expired".
// Requests the driver never answered are closed either way.
import Booking from "../models/Booking.js";
import Ride from "../models/Ride.js";
import { endLiveTrip } from "./liveTrip.js";
import { notifyRequestExpired, notifyTripFeedback } from "./tripNotifications.js";

// Same as the end of the live-trip window: until then the trip may be under way.
export const EXPIRE_AFTER_HOURS = 12;
const OPEN = ["active", "full", "started"];
const SWEEP_EVERY_MS = 15 * 60_000;

export function closingStatus(rideStatus, confirmedCount) {
  return rideStatus === "started" || confirmedCount > 0 ? "completed" : "expired";
}

export async function closeStaleRides(now = new Date()) {
  const cutoff = new Date(now.getTime() - EXPIRE_AFTER_HOURS * 3600_000);
  const stale = await Ride.find({ status: { $in: OPEN }, departureAt: { $lt: cutoff } })
    .select("_id status from to departureAt driverId")
    .lean();

  const summary = { completed: 0, expired: 0, requestsClosed: 0 };
  for (const ride of stale) {
    const confirmed = await Booking.find({ rideId: ride._id, status: "confirmed" }).select("_id passengerId").lean();
    const status = closingStatus(ride.status, confirmed.length);

    // Only one sweep (or a driver tapping cancel at that moment) can close it.
    const won = await Ride.updateOne({ _id: ride._id, status: ride.status }, { status, closedAutomatically: true });
    if (won.modifiedCount !== 1) continue;
    summary[status] += 1;

    if (status === "completed" && confirmed.length) {
      await Booking.updateMany({ rideId: ride._id, status: "confirmed" }, { status: "completed" });
      notifyTripFeedback(ride, confirmed);
    }

    const pending = await Booking.find({ rideId: ride._id, status: "pending" }).select("_id passengerId").lean();
    if (pending.length) {
      await Booking.updateMany(
        { rideId: ride._id, status: "pending" },
        {
          status: "cancelled",
          cancellation: {
            by: "system",
            reasonCode: "request_expired",
            reasonLabel: "Driver ne time par request accept nahi ki",
            late: false,
            at: now,
          },
        }
      );
      summary.requestsClosed += pending.length;
      notifyRequestExpired(ride, pending.map((b) => b.passengerId));
    }

    endLiveTrip(ride._id);
  }
  return summary;
}

// Runs once at start-up (a sleeping free instance catches up when it wakes)
// and then every 15 minutes.
export function startRideExpiry() {
  const run = () =>
    closeStaleRides()
      .then((s) => {
        if (s.completed || s.expired || s.requestsClosed) console.log("[rideExpiry]", s);
      })
      .catch((err) => console.error("[rideExpiry] failed:", err.message));
  run();
  setInterval(run, SWEEP_EVERY_MS).unref();
}
