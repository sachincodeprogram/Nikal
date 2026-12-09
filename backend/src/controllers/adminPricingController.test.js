import { jest } from "@jest/globals";

let ride;
const pushes = [];
jest.unstable_mockModule("../models/Ride.js", () => ({
  default: {
    findById: async () => ride,
    find: () => ({ sort: () => ({ select: () => ({ populate: () => ({ lean: async () => (ride ? [ride] : []) }) }) }) }),
  },
  MAX_PICKUP_OFFSET_MIN: 240,
  MAX_PICKUP_POINTS: 5,
}));
jest.unstable_mockModule("../models/Booking.js", () => ({ default: { countDocuments: async () => 2 } }));
jest.unstable_mockModule("../models/Setting.js", () => ({ default: { findOne: () => ({ populate: () => ({ lean: async () => null }) }) } }));
jest.unstable_mockModule("../services/push.js", () => ({ notifyUser: (to, msg) => pushes.push({ to, msg }) }));

const { updateRidePrice, listRidePrices } = await import("./adminPricingController.js");

function call(handler, { body = {}, params = {}, query = {} } = {}) {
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
    handler({ body, params, query, user: { _id: "admin" } }, res, (err) => resolve({ code: 500, body: err }));
  });
}

beforeEach(() => {
  pushes.length = 0;
  ride = {
    _id: "r1",
    driverId: "driver",
    status: "active",
    from: { name: "A" },
    to: { name: "B" },
    departureAt: new Date("2026-12-10T04:30:00Z"),
    pricePerSeat: 900,
    distanceKm: 100,
    priceEdits: [],
    save: async () => {},
  };
});

test("sets the price, records it, tells the driver", async () => {
  const r = await call(updateRidePrice, { params: { id: "r1" }, body: { pricePerSeat: 400, note: "Bahut mehenga" } });
  expect(r.code).toBe(200);
  expect(ride.pricePerSeat).toBe(400);
  expect(ride.priceEdits).toEqual([expect.objectContaining({ from: 900, to: 400, note: "Bahut mehenga", by: "admin" })]);
  expect(r.body).toMatchObject({ bookedUnchanged: 2, verdict: { state: "good", perKm: 4 } });
  expect(pushes[0].to).toBe("driver");
  expect(pushes[0].msg.body).toMatch(/₹900 se ₹400/);
  expect(pushes[0].msg.body).toMatch(/Bahut mehenga/);
});

test("rejects bad prices and closed rides", async () => {
  for (const p of [0, -5, 12.5, "abc", 200000]) {
    expect((await call(updateRidePrice, { params: { id: "r1" }, body: { pricePerSeat: p } })).code).toBe(400);
  }
  expect((await call(updateRidePrice, { params: { id: "r1" }, body: { pricePerSeat: 900 } })).code).toBe(400);
  ride.status = "completed";
  expect((await call(updateRidePrice, { params: { id: "r1" }, body: { pricePerSeat: 400 } })).code).toBe(400);
  expect(pushes).toHaveLength(0);
});

test("lists open rides with how their price compares", async () => {
  const r = await call(listRidePrices, { query: {} });
  expect(r.body.items[0].verdict).toMatchObject({ state: "high", recommended: 400, perKm: 9 });
  expect(r.body.items[0].waypoints).toBeUndefined();
  expect((await call(listRidePrices, { query: { state: "good" } })).body.total).toBe(0);
});
