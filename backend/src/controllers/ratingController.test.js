import { jest } from "@jest/globals";

// In-memory Booking / Rating / User, just enough for the rating rules.
let bookings = [];
let ratings = [];
const query = (rows) => ({ select: () => ({ lean: async () => rows }), lean: async () => rows });
const inIds = (cond, v) => (cond?.$in ? cond.$in.map(String).includes(String(v)) : String(cond) === String(v));

jest.unstable_mockModule("../models/Booking.js", () => ({
  default: {
    findById: async (id) => bookings.find((b) => b._id === id) ?? null,
    find: (f) =>
      query(bookings.filter((b) => inIds(f.rideId, b.rideId) && (!f.status || b.status === f.status))),
  },
}));
jest.unstable_mockModule("../models/Rating.js", () => ({
  default: {
    find: (f) =>
      query(ratings.filter((r) => String(r.fromUser) === String(f.fromUser) && inIds(f.bookingId, r.bookingId))),
    exists: async (f) =>
      ratings.some(
        (r) =>
          String(r.fromUser) === String(f.fromUser) &&
          String(r.toUser) === String(f.toUser) &&
          inIds(f.bookingId, r.bookingId)
      ),
    create: async (doc) => {
      if (ratings.some((r) => r.bookingId === doc.bookingId && String(r.fromUser) === String(doc.fromUser))) {
        throw Object.assign(new Error("dup"), { code: 11000 });
      }
      ratings.push(doc);
    },
  },
}));
jest.unstable_mockModule("../models/User.js", () => ({ default: { updateOne: async () => {} } }));

const { createRating, markRatedByMe } = await import("./ratingController.js");

function rate(userId, body) {
  return new Promise((resolve) => {
    let code = 200;
    const res = {
      status(c) {
        code = c;
        return res;
      },
      json(b) {
        resolve({ code, body: b });
        return res;
      },
    };
    createRating({ body, user: { _id: userId } }, res, (err) => resolve({ code: 500, body: err }));
  });
}

beforeEach(() => {
  // One ride, the same passenger booked it three times (one seat each).
  bookings = ["b1", "b2", "b3"].map((_id) => ({
    _id,
    rideId: "ride1",
    passengerId: "pass",
    driverId: "drv",
    status: "completed",
  }));
  ratings = [];
});

test("the driver rates a passenger once per trip, whichever booking they use", async () => {
  expect((await rate("drv", { bookingId: "b1", stars: 5 })).code).toBe(201);
  const again = await rate("drv", { bookingId: "b2", stars: 1 });
  expect(again.code).toBe(409);
  expect(ratings).toHaveLength(1);
});

test("the passenger rates the driver once per trip", async () => {
  expect((await rate("pass", { bookingId: "b3", stars: 4 })).code).toBe(201);
  expect((await rate("pass", { bookingId: "b1", stars: 4 })).code).toBe(409);
});

test("rating one booking marks all bookings of that trip as rated", async () => {
  await rate("drv", { bookingId: "b2", stars: 5 });
  const list = bookings.map((b) => ({ ...b }));
  await markRatedByMe(list, "drv");
  expect(list.map((b) => b.ratedByMe)).toEqual([true, true, true]);
  // The passenger has not rated the driver yet.
  const mine = bookings.map((b) => ({ ...b }));
  await markRatedByMe(mine, "pass");
  expect(mine.map((b) => b.ratedByMe)).toEqual([false, false, false]);
});

test("different passengers on the same ride are rated separately", async () => {
  bookings.push({ _id: "b4", rideId: "ride1", passengerId: "other", driverId: "drv", status: "completed" });
  expect((await rate("drv", { bookingId: "b1", stars: 5 })).code).toBe(201);
  expect((await rate("drv", { bookingId: "b4", stars: 3 })).code).toBe(201);
});
