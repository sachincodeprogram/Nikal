import { jest } from "@jest/globals";

// In-memory stand-ins for the two collections the sweep touches.
const db = { rides: [], bookings: [] };
const notified = { rate: [], expired: [] };
const ended = [];

const matches = (doc, q) =>
  Object.entries(q).every(([k, v]) => {
    const val = k === "_id" || k === "rideId" ? String(doc[k]) : doc[k];
    if (v && typeof v === "object" && !(v instanceof Date)) {
      if (v.$in) return v.$in.includes(val);
      if (v.$lt) return doc[k] < v.$lt;
    }
    return val === (typeof v === "object" ? String(v) : v);
  });
const query = (rows) => ({ select: () => ({ lean: async () => rows }) });

jest.unstable_mockModule("../models/Ride.js", () => ({
  default: {
    find: (q) => query(db.rides.filter((r) => matches(r, q))),
    updateOne: async (q, set) => {
      const r = db.rides.find((x) => matches(x, q));
      if (!r) return { modifiedCount: 0 };
      Object.assign(r, set);
      return { modifiedCount: 1 };
    },
  },
}));
jest.unstable_mockModule("../models/Booking.js", () => ({
  default: {
    find: (q) => query(db.bookings.filter((b) => matches(b, q))),
    updateMany: async (q, set) => db.bookings.filter((b) => matches(b, q)).forEach((b) => Object.assign(b, set)),
  },
}));
jest.unstable_mockModule("./liveTrip.js", () => ({ endLiveTrip: (id) => ended.push(String(id)) }));
jest.unstable_mockModule("./tripNotifications.js", () => ({
  notifyTripFeedback: (ride, bs) => notified.rate.push(...bs.map((b) => b.passengerId)),
  notifyRequestExpired: (ride, ids) => notified.expired.push(...ids),
}));

const { closeStaleRides, closingStatus, EXPIRE_AFTER_HOURS } = await import("./rideExpiry.js");

const NOW = new Date("2026-12-09T12:00:00Z");
const hoursAgo = (h) => new Date(NOW.getTime() - h * 3600_000);
const ride = (id, status, h) => ({ _id: id, status, departureAt: hoursAgo(h), from: { name: "A" }, to: { name: "B" } });
const booking = (id, rideId, status, passengerId) => ({ _id: id, rideId, status, passengerId });

beforeEach(() => {
  db.rides = [
    ride("r1", "active", 20), // nobody booked -> expired
    ride("r2", "full", 20), // confirmed passenger -> completed
    ride("r3", "active", 2), // too recent -> untouched
    ride("r4", "cancelled", 30), // already closed -> untouched
    ride("r5", "started", 20), // started, no one confirmed -> completed
  ];
  db.bookings = [
    booking("b1", "r1", "pending", "p1"),
    booking("b2", "r2", "confirmed", "p2"),
    booking("b3", "r2", "pending", "p3"),
    booking("b4", "r3", "confirmed", "p4"),
  ];
  notified.rate = [];
  notified.expired = [];
  ended.length = 0;
});

test("closingStatus", () => {
  expect(closingStatus("active", 0)).toBe("expired");
  expect(closingStatus("full", 2)).toBe("completed");
  expect(closingStatus("started", 0)).toBe("completed");
});

test("closes only rides past the window, the right way", async () => {
  const s = await closeStaleRides(NOW);
  const st = Object.fromEntries(db.rides.map((r) => [r._id, r.status]));
  expect(st).toEqual({ r1: "expired", r2: "completed", r3: "active", r4: "cancelled", r5: "completed" });
  expect(s).toEqual({ completed: 2, expired: 1, requestsClosed: 2 });
  expect(db.rides.find((r) => r._id === "r1").closedAutomatically).toBe(true);
});

test("bookings: confirmed -> completed, pending -> cancelled with reason", async () => {
  await closeStaleRides(NOW);
  const b = Object.fromEntries(db.bookings.map((x) => [x._id, x]));
  expect(b.b2.status).toBe("completed");
  expect(b.b4.status).toBe("confirmed");
  for (const id of ["b1", "b3"]) {
    expect(b[id].status).toBe("cancelled");
    expect(b[id].cancellation).toMatchObject({ by: "system", reasonCode: "request_expired" });
  }
  expect(notified.rate).toEqual(["p2"]);
  expect(notified.expired.sort()).toEqual(["p1", "p3"]);
  expect(ended.sort()).toEqual(["r1", "r2", "r5"]);
});

test("a second sweep changes nothing", async () => {
  await closeStaleRides(NOW);
  const s = await closeStaleRides(NOW);
  expect(s).toEqual({ completed: 0, expired: 0, requestsClosed: 0 });
});

test("window is 12 hours", () => {
  expect(EXPIRE_AFTER_HOURS).toBe(12);
});
