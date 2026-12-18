import { jest } from "@jest/globals";

const P = "u_passenger";
const D = "u_driver";
const X = "u_stranger";
const db = { bookings: [], messages: [] };

const lean = (v) => ({ lean: async () => v, then: (r) => r(v) });
jest.unstable_mockModule("../models/Booking.js", () => ({
  default: {
    findById: (id) => ({ select: async () => db.bookings.find((b) => b._id === String(id)) ?? null }),
    find: (q) => ({ select: () => lean(db.bookings.filter((b) => q._id.$in.map(String).includes(b._id))) }),
  },
}));
jest.unstable_mockModule("../models/Message.js", () => ({
  default: {
    updateMany: async (q, set) =>
      db.messages
        .filter((m) => m.bookingId === String(q.bookingId) && m.to === String(q.to) && m.readAt === null)
        .forEach((m) => Object.assign(m, set)),
    find: (q) => ({ sort: () => lean(db.messages.filter((m) => m.bookingId === String(q.bookingId))) }),
    aggregate: async ([{ $match }]) => {
      const counts = {};
      for (const m of db.messages) {
        if (m.to === String($match.to) && m.readAt === null) counts[m.bookingId] = (counts[m.bookingId] ?? 0) + 1;
      }
      return Object.entries(counts).map(([_id, count]) => ({ _id, count }));
    },
  },
}));

const people = { [P]: { name: "Priya", phone: "+919000000001" }, [D]: { name: "Dev", phone: "+919000000002" } };
jest.unstable_mockModule("../models/User.js", () => ({
  default: { findById: (id) => ({ select: () => lean(people[String(id)] ?? null) }) },
}));
const driving = new Set();
jest.unstable_mockModule("../services/liveTrip.js", () => ({ isDriverDriving: (rideId) => driving.has(String(rideId)) }));

const { getContact, getMessages, getUnread, markMessagesRead } = await import("./messageController.js");

async function call(handler, user, params = {}) {
  let code = 200;
  let body;
  const res = {
    status(c) {
      code = c;
      return this;
    },
    json(b) {
      body = b;
      return this;
    },
  };
  await new Promise((resolve) => {
    res.json = (b) => {
      body = b;
      resolve();
      return res;
    };
    handler({ user: { _id: user }, params }, res, resolve);
  });
  return { code, body };
}

beforeEach(() => {
  db.bookings = [
    { _id: "b1", passengerId: P, driverId: D, status: "confirmed", rideId: "r1" }, // P rides with D
    { _id: "b2", passengerId: D, driverId: "u_other", status: "pending", rideId: "r2" }, // D is a passenger here
  ];
  driving.clear();
  const msg = (bookingId, to, readAt = null) => ({ bookingId, to, readAt });
  db.messages = [msg("b1", D), msg("b1", D), msg("b1", P), msg("b2", D), msg("b1", D, new Date())];
});

test("unread split by role", async () => {
  const { body } = await call(getUnread, D);
  expect(body).toEqual({ total: 3, asPassenger: 1, asDriver: 2, byBooking: { b1: 2, b2: 1 } });
  expect((await call(getUnread, P)).body).toEqual({ total: 1, asPassenger: 1, asDriver: 0, byBooking: { b1: 1 } });
});

test("opening a chat reads only my messages in it", async () => {
  await call(getMessages, D, { bookingId: "b1" });
  expect((await call(getUnread, D)).body.byBooking).toEqual({ b2: 1 });
  expect((await call(getUnread, P)).body.total).toBe(1); // the other side's unread is untouched
});

test("mark read endpoint", async () => {
  await call(markMessagesRead, D, { bookingId: "b2" });
  expect((await call(getUnread, D)).body).toMatchObject({ asPassenger: 0, asDriver: 2 });
});

test("strangers can't read or mark a chat", async () => {
  expect((await call(getMessages, X, { bookingId: "b1" })).code).toBe(403);
  expect((await call(markMessagesRead, X, { bookingId: "b1" })).code).toBe(403);
  expect((await call(getUnread, D)).body.total).toBe(3);
});

describe("contact (chat + call)", () => {
  test("a confirmed booking shares the other person's number", async () => {
    const { code, body } = await call(getContact, P, { bookingId: "b1" });
    expect(code).toBe(200);
    expect(body).toMatchObject({ canContact: true, reason: null, myRole: "passenger", driverDriving: false });
    expect(body.other).toEqual({ name: "Dev", phone: "+919000000002" });
    expect((await call(getContact, D, { bookingId: "b1" })).body).toMatchObject({
      myRole: "driver",
      other: { name: "Priya", phone: "+919000000001" },
    });
  });

  test("says when the driver is driving", async () => {
    driving.add("r1");
    expect((await call(getContact, P, { bookingId: "b1" })).body.driverDriving).toBe(true);
  });

  test.each(["pending", "completed", "cancelled", "rejected"])("no number while the booking is %s", async (status) => {
    db.bookings[0].status = status;
    const { body } = await call(getContact, P, { bookingId: "b1" });
    expect(body.canContact).toBe(false);
    expect(body.other.phone).toBeNull();
    expect(body.reason).toEqual(expect.any(String));
  });

  test("strangers get nothing", async () => {
    expect((await call(getContact, X, { bookingId: "b1" })).code).toBe(403);
  });
});
