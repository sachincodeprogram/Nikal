import { jest } from "@jest/globals";
import { destination, point } from "@turf/turf";

// A straight 40 km route, ₹400 a seat end to end, pins at km 0, 10 and 30.
const ORIGIN = point([77.5946, 12.9716]);
function along(km) {
  const [lng, lat] = destination(ORIGIN, km, 90, { units: "kilometers" }).geometry.coordinates;
  return { lat, lng };
}
const geo = ({ lat, lng }) => ({ type: "Point", coordinates: [lng, lat] });
const pin = (id, name, km) => ({ _id: id, name, offsetMin: 0, loc: geo(along(km)) });

let ride;
let created;
let openBooking;
jest.unstable_mockModule("../models/Ride.js", () => ({
  default: {
    findById: async () => ride,
    // Mimics the conditional update: only when enough seats are free.
    findOneAndUpdate: async (q, u) => {
      if (ride.status !== "active" || ride.seatsLeft < q.seatsLeft.$gte) return null;
      ride.seatsLeft += u.$inc.seatsLeft;
      return { ...ride };
    },
    updateOne: async (q, u) => {
      if (u.$set?.status === "full" && ride.seatsLeft <= 0) ride.status = "full";
      if (u.$inc) ride.seatsLeft += u.$inc.seatsLeft;
    },
  },
  MAX_PICKUP_OFFSET_MIN: 240,
  MAX_PICKUP_POINTS: 5,
}));
jest.unstable_mockModule("../models/Booking.js", () => ({
  default: {
    create: async (doc) => (created = { _id: "bk", ...doc }),
    findOne: async () => openBooking,
  },
}));
jest.unstable_mockModule("../models/User.js", () => ({ default: {} }));
jest.unstable_mockModule("../services/payments.js", () => ({ refundPayment: async () => {} }));
jest.unstable_mockModule("../services/liveTrip.js", () => ({ forgetPassenger: () => {}, refreshTripPlan: () => {} }));
jest.unstable_mockModule("../services/tripNotifications.js", () => ({
  notifyBookingCancelled: () => {},
  notifyBookingDecision: () => {},
  notifyNewBooking: () => {},
}));

const { createBooking } = await import("./bookingController.js");

const VERIFIED = { _id: "passenger", name: "P", phone: "+919000000001", kyc: { status: "verified" } };

function call(body, user = VERIFIED) {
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
    createBooking({ body, user }, res, (err) => resolve({ code: 500, body: err }));
  });
}

beforeEach(() => {
  created = null;
  openBooking = null;
  ride = {
    _id: "ride",
    driverId: "driver",
    status: "active",
    approval: "manual",
    seatsLeft: 3,
    pricePerSeat: 400,
    from: { name: "Origin", loc: geo(along(0)) },
    to: { name: "Destination", loc: geo(along(40)) },
    waypoints: [0, 10, 20, 30, 40].map((km) => ({ loc: geo(along(km)) })),
    pickupPoints: [pin("p1", "Gate", 0), pin("p2", "Chowk", 10), pin("p3", "Mall", 30)],
    save: async () => {},
  };
});

const base = { rideId: "ride", seats: 1, pickupPointId: "p1", pickup: along(0) };

test("charges only up to the chosen drop pin", async () => {
  const r = await call({ ...base, dropPointId: "p2" });
  expect(r.code).toBe(201);
  expect(created).toMatchObject({ amount: 100, dropPointId: "p2", drop: { name: "Chowk" } });
});

test('"end" charges the whole way', async () => {
  const r = await call({ ...base, dropPointId: "end" });
  expect(r.code).toBe(201);
  expect(created.amount).toBe(400);
  expect(created.drop.name).toBe("Destination");
});

test("amount is per seat times seats", async () => {
  await call({ ...base, seats: 2, dropPointId: "p3" });
  expect(created.amount).toBe(600);
});

test("a searched place on the route, by coordinates", async () => {
  const r = await call({ ...base, drop: { name: "Sector 62", ...along(20) } });
  expect(r.code).toBe(201);
  expect(created).toMatchObject({ amount: 200, drop: { name: "Sector 62" } });
  expect(created.dropPointId).toBeUndefined();
});

test("can't get off before getting on", async () => {
  const r = await call({ ...base, pickupPointId: "p3", pickup: along(30), dropPointId: "p2" });
  expect(r.code).toBe(400);
  expect(created).toBeNull();
});

test("unknown drop pin is refused", async () => {
  const r = await call({ ...base, dropPointId: "other-ride-pin" });
  expect(r.code).toBe(400);
});

test("no drop at all is refused", async () => {
  const r = await call({ ...base });
  expect(r.code).toBe(400);
});

test("a passenger can't book the same ride twice", async () => {
  openBooking = { _id: "old", status: "confirmed" };
  const r = await call({ ...base, dropPointId: "end" });
  expect(r.code).toBe(409);
  expect(r.body.bookingId).toBe("old");
  expect(created).toBeNull();
});

test("auto-confirm takes the seats and marks the ride full at zero", async () => {
  ride.approval = "auto";
  ride.seatsLeft = 2;
  const r = await call({ ...base, seats: 2, dropPointId: "end" });
  expect(r.code).toBe(201);
  expect(created.status).toBe("confirmed");
  expect(ride.seatsLeft).toBe(0);
  expect(ride.status).toBe("full");
});

test("seats must be a whole number", async () => {
  const r = await call({ ...base, seats: 1.5, dropPointId: "end" });
  expect(r.code).toBe(400);
});

describe("KYC before booking", () => {
  const body = () => ({ rideId: "ride", seats: 1, pickup: along(0), dropPointId: "end" });

  test("refuses a passenger without an OTP-verified mobile number", async () => {
    const r = await call(body(), { ...VERIFIED, phone: undefined });
    expect(r.code).toBe(403);
    expect(r.body).toMatchObject({ code: "KYC_REQUIRED", missing: ["phone"] });
    expect(created).toBeNull();
  });

  test("refuses a passenger whose ID is not verified", async () => {
    const r = await call(body(), { ...VERIFIED, kyc: { status: "pending" } });
    expect(r.code).toBe(403);
    expect(r.body.missing).toEqual(["identity"]);
    expect(created).toBeNull();
  });
});
