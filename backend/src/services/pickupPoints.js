import { MAX_PICKUP_OFFSET_MIN, MAX_PICKUP_POINTS } from "../models/Ride.js";
import { haversineMeters } from "../utils/geo.js";
import { matchRide } from "./rideMatching.js";

function isCoord(n, limit) {
  return typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= limit;
}

function lngLatOf(place) {
  const [lng, lat] = place.loc.coordinates;
  return { lat, lng };
}

// Validates the pickup points a driver sent with a new ride and turns them
// into Ride.pickupPoints subdocuments, ordered by time.
//
// rideShape: { from, to, waypoints } as they will be stored (GeoJSON).
// Older app builds send no points: those rides get the start of the route as
// their one pickup point, so every ride has at least one.
// Returns { points } or { error } (a message for a 400 response).
export function buildPickupPoints(input, rideShape) {
  if (input == null || (Array.isArray(input) && input.length === 0)) {
    return {
      points: [{ name: rideShape.from.name, loc: rideShape.from.loc, offsetMin: 0 }],
    };
  }
  if (!Array.isArray(input)) return { error: "pickupPoints must be a list" };
  if (input.length > MAX_PICKUP_POINTS) {
    return { error: `Zyada se zyada ${MAX_PICKUP_POINTS} pickup points daal sakte ho` };
  }

  const drop = lngLatOf(rideShape.to);
  const points = [];
  for (const [i, raw] of input.entries()) {
    const label = `Pickup point ${i + 1}`;
    const name = typeof raw?.name === "string" ? raw.name.trim() : "";
    if (!name) return { error: `${label}: naam (landmark) likhna zaroori hai` };
    if (name.length > 80) return { error: `${label}: naam 80 characters se chhota rakho` };
    if (!isCoord(raw.lat, 90) || !isCoord(raw.lng, 180)) {
      return { error: `${label}: map location sahi nahi hai` };
    }
    const offsetMin = raw.offsetMin == null ? 0 : Number(raw.offsetMin);
    if (!Number.isInteger(offsetMin) || offsetMin < 0 || offsetMin > MAX_PICKUP_OFFSET_MIN) {
      return { error: `${label}: time departure ke 0 se ${MAX_PICKUP_OFFSET_MIN / 60} ghante ke andar hona chahiye` };
    }
    const note = typeof raw.note === "string" ? raw.note.trim().slice(0, 120) : undefined;

    // The point must lie on the route (near the start or within the route
    // corridor) and before the destination, or no booking from it would match.
    if (!matchRide(rideShape, { lat: raw.lat, lng: raw.lng }, drop)) {
      return { error: `"${name}" ride ke route par nahi hai. Route ke paas wali jagah chuno.` };
    }

    points.push({ name, note: note || undefined, offsetMin, loc: { type: "Point", coordinates: [raw.lng, raw.lat] } });
  }

  points.sort((a, b) => a.offsetMin - b.offsetMin);
  return { points };
}

// Adds what a seat costs from each pickup point to the end of the route.
export function withPickupFares(ride) {
  const drop = lngLatOf(ride.to);
  return {
    ...ride,
    pickupPoints: (ride.pickupPoints ?? []).map((p) => ({
      ...p,
      fare: matchRide(ride, lngLatOf(p), drop)?.passengerFare ?? ride.pricePerSeat,
    })),
  };
}

// The ride's pickup point closest to where a passenger searches from, with
// the walking distance and the seat fare from there to `drop`. Rides from
// before pickup points existed board at their start.
export function nearestPickupPoint(ride, from, drop) {
  const points = ride.pickupPoints?.length
    ? ride.pickupPoints
    : [{ _id: null, name: ride.from.name, loc: ride.from.loc, offsetMin: 0 }];
  let best = null;
  for (const p of points) {
    const at = lngLatOf(p);
    const distanceM = Math.round(haversineMeters(from, at));
    if (!best || distanceM < best.distanceM) best = { p, at, distanceM };
  }
  const fare = matchRide(ride, best.at, drop)?.passengerFare;
  return {
    _id: best.p._id,
    name: best.p.name,
    offsetMin: best.p.offsetMin ?? 0,
    distanceM: best.distanceM,
    fare: fare ?? null,
  };
}

// The pickup point a booking uses. A new app sends the chosen point's id; an
// older build sends only coordinates, so it gets the point closest to them.
export function choosePickupPoint(ride, pickupPointId, pickup) {
  const points = ride.pickupPoints ?? [];
  if (points.length === 0) return null;
  if (pickupPointId) {
    return points.find((p) => p._id.toString() === String(pickupPointId)) ?? null;
  }
  if (pickup?.lat == null || pickup?.lng == null) return points[0];
  const sq = (p) => {
    const { lat, lng } = lngLatOf(p);
    return (lat - pickup.lat) ** 2 + (lng - pickup.lng) ** 2;
  };
  return points.reduce((best, p) => (sq(p) < sq(best) ? p : best));
}
