import Booking from "../models/Booking.js";
import Ride from "../models/Ride.js";
import { driverEvents, isDriving, passengerAtPoint, speedOf } from "./tripGeofence.js";
import { notifyDriverApproaching, notifyDriverArrived, notifyTripStatus } from "./tripNotifications.js";

// Live trip: around departure the driver and each confirmed passenger see
// each other on the map, and tap a status ("arrived", "at pickup") instead of
// calling. Privacy rules:
//  - the driver's location goes to every confirmed passenger of the ride;
//  - a passenger's location and status go to the driver only, never to the
//    other passengers;
//  - nothing is shared outside the live window, or after the ride ends.

export const LIVE_LEAD_MIN = 30; // sharing opens this long before departure
export const LIVE_TAIL_HOURS = 12; // and closes this long after, at the latest
const OPEN_STATUSES = ["active", "full", "started"];
const MIN_UPDATE_MS = 2000;
const RIDE_CACHE_MS = 20_000;

export const STATUS_CODES = {
  driver: ["on_way", "arrived", "waiting"],
  passenger: ["coming", "at_pickup", "late_5", "late_10"],
};

export function liveWindow(ride) {
  const dep = new Date(ride.departureAt).getTime();
  return {
    startsAt: new Date(dep - LIVE_LEAD_MIN * 60_000),
    endsAt: new Date(dep + LIVE_TAIL_HOURS * 3_600_000),
  };
}

export function isLive(ride, now = Date.now()) {
  if (!OPEN_STATUSES.includes(ride.status)) return false;
  const { startsAt, endsAt } = liveWindow(ride);
  return now >= startsAt.getTime() && now <= endsAt.getTime();
}

// ---- who may see the trip ------------------------------------------------

// Returns { ride, role, booking } when userId is the ride's driver or one of
// its confirmed passengers, otherwise null.
export async function liveAccess(rideId, userId) {
  const ride = await getRide(rideId);
  if (!ride) return null;
  if (ride.driverId.toString() === String(userId)) return { ride, role: "driver", booking: null };
  const booking = await Booking.findOne({ rideId: ride._id, passengerId: userId, status: "confirmed" }).lean();
  return booking ? { ride, role: "passenger", booking } : null;
}

const rideCache = new Map(); // rideId -> { ride, at }

async function getRide(rideId) {
  const key = String(rideId);
  const hit = rideCache.get(key);
  if (hit && Date.now() - hit.at < RIDE_CACHE_MS) return hit.ride;
  let ride = null;
  try {
    ride = await Ride.findById(key).select("driverId departureAt status").lean();
  } catch {
    return null; // malformed id
  }
  if (ride) rideCache.set(key, { ride, at: Date.now() });
  return ride;
}

// ---- last known positions and statuses (in memory) -------------------------

// rideId -> { driver: {userId, lat, lng, heading, at} | null,
//             passengers: Map<userId, {lat, lng, at}>,
//             statuses: Map<userId, {role, code, at}> }
const trips = new Map();

function tripOf(rideId) {
  const key = String(rideId);
  if (!trips.has(key)) trips.set(key, { driver: null, passengers: new Map(), statuses: new Map(), fired: new Set() });
  return trips.get(key);
}

// What a participant may see right now: a driver sees everyone, a passenger
// sees the driver and their own status only.
export function snapshotFor(rideId, role, userId) {
  const trip = trips.get(String(rideId));
  if (!trip) return { driver: null, passengers: [], statuses: [] };
  const statuses = [...trip.statuses.entries()]
    .filter(([uid, s]) => role === "driver" || s.role === "driver" || uid === String(userId))
    .map(([uid, s]) => ({ userId: uid, ...s }));
  return {
    driver: trip.driver,
    passengers: role === "driver" ? [...trip.passengers.entries()].map(([uid, p]) => ({ userId: uid, ...p })) : [],
    statuses,
  };
}

function validCoords(lat, lng) {
  return (
    typeof lat === "number" && typeof lng === "number" &&
    Number.isFinite(lat) && Number.isFinite(lng) &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180
  );
}

let io = null;

const room = (rideId) => `trip:${rideId}`;
const driverRoom = (rideId) => `trip:${rideId}:driver`;

export function attachLiveTrip(server) {
  io = server;
}

// Socket handlers. socket.userId is set by the auth middleware.
export function registerLiveTripHandlers(socket) {
  // rideId -> role. On socket.data so forgetPassenger can revoke it.
  const joined = (socket.data.trips = new Map());
  const lastUpdate = new Map(); // rideId -> ms
  socket.join(`user:${socket.userId}`);

  socket.on("trip:join", async (rideId, ack) => {
    const access = await liveAccess(rideId, socket.userId);
    if (!access) return ack?.({ ok: false, message: "Is ride ka live trip aap nahi dekh sakte" });
    const id = String(rideId);
    joined.set(id, access.role);
    socket.join(room(id));
    if (access.role === "driver") socket.join(driverRoom(id));
    ack?.({ ok: true, role: access.role, live: isLive(access.ride), snapshot: snapshotFor(id, access.role, socket.userId) });
  });

  socket.on("trip:leave", (rideId) => {
    const id = String(rideId);
    joined.delete(id);
    socket.leave(room(id));
    socket.leave(driverRoom(id));
  });

  socket.on("trip:location", async ({ rideId, lat, lng, heading, speed } = {}) => {
    const id = String(rideId);
    const role = joined.get(id);
    if (!role || !validCoords(lat, lng)) return;
    const now = Date.now();
    if (now - (lastUpdate.get(id) ?? 0) < MIN_UPDATE_MS) return;
    lastUpdate.set(id, now);

    const ride = await getRide(id);
    if (!ride || !isLive(ride, now)) return;

    const trip = tripOf(id);
    if (role === "driver") {
      const h = typeof heading === "number" && Number.isFinite(heading) ? heading : null;
      const next = { userId: socket.userId, lat, lng, heading: h, at: now, speed };
      next.speed = speedOf(trip.driver, next);
      trip.driver = next;
      io?.to(room(id)).emit("trip:location", { rideId: id, role, ...trip.driver });
      await onDriverMoved(id, ride, trip).catch((err) => console.error("Geofence failed:", err.message));
    } else {
      trip.passengers.set(socket.userId, { lat, lng, at: now });
      io?.to(driverRoom(id)).emit("trip:location", { rideId: id, role, userId: socket.userId, lat, lng, at: now });
      await onPassengerMoved(id, ride, trip, socket.userId, { lat, lng }).catch((err) =>
        console.error("Geofence failed:", err.message)
      );
    }
  });

  socket.on("trip:status", async ({ rideId, code } = {}, ack) => {
    const id = String(rideId);
    const role = joined.get(id);
    if (!role || !STATUS_CODES[role].includes(code)) return ack?.({ ok: false });
    const ride = await getRide(id);
    if (!ride || !isLive(ride)) return ack?.({ ok: false, message: "Live trip abhi shuru nahi hua" });
    await applyStatus(id, ride, socket.userId, role, code);
    ack?.({ ok: true });
  });
}

// ---- trip plan: who boards where (cached) ---------------------------------

const PLAN_CACHE_MS = 30_000;
const planCache = new Map(); // rideId -> { plan, at }

async function getPlan(rideId) {
  const id = String(rideId);
  const hit = planCache.get(id);
  if (hit && Date.now() - hit.at < PLAN_CACHE_MS) return hit.plan;

  const ride = await Ride.findById(id)
    .select("from pickupPoints waitMin vehicleId")
    .populate("vehicleId", "make model color plateNo")
    .lean();
  if (!ride) return null;
  const bookings = await Booking.find({ rideId: id, status: "confirmed" })
    .select("passengerId pickupPointId")
    .populate("passengerId", "name")
    .lean();

  const source = ride.pickupPoints?.length ? ride.pickupPoints : [{ _id: null, name: ride.from.name, loc: ride.from.loc }];
  const points = source.map((p) => ({
    id: p._id ? String(p._id) : null,
    name: p.name,
    lat: p.loc.coordinates[1],
    lng: p.loc.coordinates[0],
    passengerIds: [],
  }));
  const pointOfPassenger = new Map();
  const names = new Map();
  for (const b of bookings) {
    const pid = String(b.passengerId?._id ?? b.passengerId);
    let i = points.findIndex((p) => p.id && b.pickupPointId && p.id === String(b.pickupPointId));
    if (i < 0) i = 0;
    points[i].passengerIds.push(pid);
    pointOfPassenger.set(pid, i);
    names.set(pid, b.passengerId?.name);
  }
  const v = ride.vehicleId;
  const plan = {
    points,
    pointOfPassenger,
    names,
    waitMin: ride.waitMin ?? 3,
    vehicleLabel: v ? `${[v.color, v.make, v.model].filter(Boolean).join(" ")}, ${v.plateNo}` : "",
  };
  planCache.set(id, { plan, at: Date.now() });
  return plan;
}

// ---- statuses, manual and automatic -----------------------------------------

// Records a status and sends it to whoever may see it. Pushes go out only
// when the status changes. A passenger's status is pushed to the driver only
// if the driver isn't already watching the live screen: a notification sound
// while driving is a distraction, and the screen already shows it.
async function applyStatus(id, ride, userId, role, code, extra = {}) {
  const trip = tripOf(id);
  const previous = trip.statuses.get(userId);
  const status = { role, code, at: Date.now(), ...extra };
  trip.statuses.set(userId, status);
  const event = { rideId: id, userId, ...status };

  if (role === "driver") {
    io?.to(room(id)).emit("trip:status", event);
  } else {
    io?.to(driverRoom(id)).emit("trip:status", event);
    io?.to(`user:${userId}`).emit("trip:status", event);
  }
  if (previous?.code === code && previous?.pointIndex === extra.pointIndex) return;

  try {
    const plan = await getPlan(id);
    if (!plan) return;
    if (role === "driver") {
      if (extra.auto) return; // automatic driver events send their own, targeted pushes
      notifyTripStatus({ rideId: id, code, recipients: [...plan.pointOfPassenger.keys()] });
    } else if (!(await driverWatching(id))) {
      notifyTripStatus({ rideId: id, code, recipients: [ride.driverId], senderName: plan.names.get(userId) });
    }
  } catch (err) {
    console.error("Trip status push failed:", err.message);
  }
}

async function driverWatching(id) {
  if (!io) return false;
  return (await io.in(driverRoom(id)).fetchSockets()).length > 0;
}

// Driver position -> "nearly there" / "arrived" for the passengers of each point.
async function onDriverMoved(id, ride, trip) {
  const plan = await getPlan(id);
  if (!plan) return;
  for (const ev of driverEvents(plan, trip.driver, trip.fired)) {
    const point = plan.points[ev.pointIndex];
    if (ev.type === "arrive") {
      await applyStatus(id, ride, String(ride.driverId), "driver", "arrived", {
        auto: true,
        pointIndex: ev.pointIndex,
        pointName: point.name,
      });
      notifyDriverArrived({ rideId: id, recipients: point.passengerIds, pointName: point.name, vehicleLabel: plan.vehicleLabel, waitMin: plan.waitMin });
    } else {
      for (const pid of point.passengerIds) {
        io?.to(`user:${pid}`).emit("trip:approach", { rideId: id, pointIndex: ev.pointIndex, distanceM: ev.distanceM });
      }
      notifyDriverApproaching({ rideId: id, recipients: point.passengerIds, pointName: point.name, distanceM: ev.distanceM });
    }
  }
}

// Passenger position -> "at the pickup point", shown to the driver.
async function onPassengerMoved(id, ride, trip, userId, pos) {
  if (trip.statuses.get(userId)?.code === "at_pickup") return;
  const plan = await getPlan(id);
  const i = plan?.pointOfPassenger.get(userId);
  if (i == null || !passengerAtPoint(plan.points[i], pos)) return;
  await applyStatus(id, ride, userId, "passenger", "at_pickup", { auto: true, pointIndex: i });
}

// A booking was confirmed: count its passenger at their pickup point now.
export function refreshTripPlan(rideId) {
  planCache.delete(String(rideId));
}

// Whether the driver of a ride is driving right now (for the chat notice).
export function isDriverDriving(rideId) {
  return isDriving(trips.get(String(rideId))?.driver);
}

// The ride finished or was cancelled: stop sharing and forget positions.
export function endLiveTrip(rideId) {
  const id = String(rideId);
  trips.delete(id);
  rideCache.delete(id);
  planCache.delete(id);
  io?.to(room(id)).emit("trip:ended", { rideId: id });
}

// A booking stopped being confirmed: that passenger loses access at once.
export async function forgetPassenger(rideId, passengerId) {
  const id = String(rideId);
  planCache.delete(id); // their pickup point no longer counts
  const trip = trips.get(id);
  if (trip) {
    trip.passengers.delete(String(passengerId));
    trip.statuses.delete(String(passengerId));
    io?.to(driverRoom(id)).emit("trip:passengerLeft", { rideId: id, userId: String(passengerId) });
  }
  if (!io) return;
  const sockets = await io.in(`user:${passengerId}`).fetchSockets();
  for (const s of sockets) {
    s.data.trips?.delete(id);
    s.leave(room(id));
    s.emit("trip:ended", { rideId: id });
  }
}

// Drop trips whose window has closed, so memory doesn't grow forever.
setInterval(() => {
  const cutoff = Date.now() - LIVE_TAIL_HOURS * 3_600_000;
  for (const [id, trip] of trips) {
    const last = Math.max(trip.driver?.at ?? 0, ...[...trip.passengers.values()].map((p) => p.at));
    if (last < cutoff) trips.delete(id);
  }
}, 15 * 60_000).unref();
