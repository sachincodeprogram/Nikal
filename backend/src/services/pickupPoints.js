import { MAX_PICKUP_OFFSET_MIN, MAX_PICKUP_POINTS } from "../models/Ride.js";
import { haversineMeters } from "../utils/geo.js";
import { length, nearestPointOnLine, pointToLineDistance, point as turfPoint } from "@turf/turf";
import { buildRouteLine, CITY_RADIUS_KM, matchRide, NEARBY_RADIUS_KM, routeKm } from "./rideMatching.js";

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
    return { error: `Zyada se zyada ${MAX_PICKUP_POINTS} stops daal sakte ho` };
  }

  const drop = lngLatOf(rideShape.to);
  const points = [];
  for (const [i, raw] of input.entries()) {
    const label = `Stop ${i + 1}`;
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
// drop may be a city rather than a spot on the route: the fare is then to
// the driver's stop in that city.
export function nearestPickupPoint(ride, from, drop, { snapKm = CITY_RADIUS_KM } = {}) {
  const points = ride.pickupPoints?.length
    ? ride.pickupPoints
    : [{ _id: null, name: ride.from.name, loc: ride.from.loc, offsetMin: 0 }];
  let best = null;
  for (const p of points) {
    const at = lngLatOf(p);
    const distanceM = Math.round(haversineMeters(from, at));
    if (!best || distanceM < best.distanceM) best = { p, at, distanceM };
  }
  const m = matchRide(ride, best.at, drop, { snapKm });
  // rideKm: how far they ride from this stop, in road km (the route line is
  // a sampled copy of the road, a little shorter than Google's distance).
  const rideKm = m && m.totalKm > 0 ? Math.round((m.segmentKm * routeKm(ride)) / m.totalKm) : null;
  return {
    _id: best.p._id,
    name: best.p.name,
    offsetMin: best.p.offsetMin ?? 0,
    distanceM: best.distanceM,
    fare: m?.passengerFare ?? null,
    rideKm,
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

// Where a passenger can get on and off, and what a seat costs between each
// pair. The passenger gets off at one of the driver's pins that comes later
// on the route, at the end of the route, or at the place they searched for
// (if it is on the route). Fares are proportional to the distance ridden.
//
// Returns {
//   pickups: [{ key, _id, name, offsetMin, lat, lng }],
//   drops:   [{ key, kind: "point" | "search" | "end", _id?, name, offsetMin?, lat, lng, alongKm }],
//   fares:   { [pickupKey]: { [dropKey]: fare } }   (only pairs that work)
//   totalKm: length of the whole route
//   searchKey: the drop matching the searched place, or null
// Pickups and drops carry alongKm: how far along the route they are.
// }
// Pickup keys: point id, or "start" for rides from before pickup points.
// Drop keys: point id, "end", or "search".
export function rideStops(ride, searchDrop) {
  const line = buildRouteLine(ride);
  // Distances are given in road km (the published route length), so the
  // passenger sees the same km as the driver: the stored line is a sampled
  // copy of the road and measures a little short.
  const lineKm = length(line, { units: "kilometers" });
  const toRoadKm = lineKm > 0 ? routeKm(ride) / lineKm : 1;
  const along = (at) =>
    nearestPointOnLine(line, turfPoint([at.lng, at.lat]), { units: "kilometers" }).properties.location * toRoadKm;

  const pins = (ride.pickupPoints ?? []).map((p) => ({
    _id: String(p._id),
    name: p.name,
    note: p.note,
    offsetMin: p.offsetMin ?? 0,
    ...lngLatOf(p),
  }));
  const pickups = pins.length
    ? pins.map((p) => ({ key: p._id, ...p }))
    : [{ key: "start", _id: "", name: ride.from.name, offsetMin: 0, ...lngLatOf(ride.from) }];

  const drops = pins.map((p) => ({ key: p._id, kind: "point", ...p }));
  const end = lngLatOf(ride.to);
  drops.push({ key: "end", kind: "end", name: ride.to.name, ...end });
  // searchKey: the drop that stands for the place they searched for. A
  // searched place at the destination or at one of the pins is that stop,
  // not a new one, so the app pre-selects it (and its fare).
  let searchKey = null;
  const hasSearch = searchDrop && Number.isFinite(searchDrop.lat) && Number.isFinite(searchDrop.lng);
  if (hasSearch) {
    const samePin = drops.find((d) => d.kind === "point" && haversineMeters(searchDrop, d) <= 150);
    if (haversineMeters(searchDrop, end) <= 300) searchKey = "end";
    else if (samePin) searchKey = samePin.key;
    else if (pointToLineDistance(turfPoint([searchDrop.lng, searchDrop.lat]), line, { units: "kilometers" }) > 3) {
      // A city off the road itself ("Shamli" when the highway passes
      // outside it): the driver's stop in that city.
      const inCity = drops
        .map((d) => ({ d, m: haversineMeters(searchDrop, d) }))
        .filter(({ m }) => m <= CITY_RADIUS_KM * 1000)
        .sort((a, b) => a.m - b.m)[0];
      if (inCity) searchKey = inCity.d.key;
    }
  }
  if (hasSearch && !searchKey) {
    searchKey = "search";
    drops.push({
      key: "search",
      kind: "search",
      name: (typeof searchDrop.name === "string" && searchDrop.name.trim().slice(0, 120)) || "Aapki manzil",
      lat: searchDrop.lat,
      lng: searchDrop.lng,
    });
  }
  for (const d of drops) d.alongKm = Math.round(along(d) * 10) / 10;
  for (const p of pickups) p.alongKm = Math.round(along(p) * 10) / 10;
  drops.sort((a, b) => a.alongKm - b.alongKm);

  const fares = {};
  for (const p of pickups) {
    fares[p.key] = {};
    for (const d of drops) {
      if (d.key === p.key) continue;
      const m = matchRide(ride, p, d);
      if (m) fares[p.key][d.key] = m.passengerFare;
    }
  }
  // A searched place no pickup can reach (off the route) isn't offered.
  const reachable = new Set(Object.values(fares).flatMap((f) => Object.keys(f)));
  // totalKm: the whole route, so the app can show what share a passenger rides.
  const totalKm = Math.round(lineKm * toRoadKm * 10) / 10;
  if (searchKey && !reachable.has(searchKey)) searchKey = null;
  return { pickups, drops: drops.filter((d) => reachable.has(d.key)), fares, totalKm, searchKey };
}

// The drop a booking uses, from what the app sent: one of the ride's pins,
// "end", or (older builds and a searched place) plain coordinates.
// Returns { drop: { name, lat, lng }, dropPointId? } or { error }.
export function chooseDrop(ride, dropPointId, drop) {
  if (dropPointId === "end") return { drop: { name: ride.to.name, ...lngLatOf(ride.to) } };
  if (dropPointId) {
    const p = (ride.pickupPoints ?? []).find((x) => String(x._id) === String(dropPointId));
    if (!p) return { error: "Yeh drop point is ride me nahi hai. Driver ka koi point chuno." };
    return { drop: { name: p.name, ...lngLatOf(p) }, dropPointId: p._id };
  }
  if (drop?.lat == null || drop?.lng == null) return { drop: { name: ride.to.name, ...lngLatOf(ride.to) } };
  return { drop: { name: typeof drop.name === "string" ? drop.name.slice(0, 120) : undefined, lat: drop.lat, lng: drop.lng } };
}

// A ride that does not serve the searched places but passes near both, in
// the right direction (Noida → Khurja: Surajpur → Bulandshahr). Worth showing
// only when the passenger still rides most of the way: the trips to the
// pickup and from the drop together stay a small part of their journey.
export function nearbyMatch(ride, pickup, drop, directKm) {
  const m = matchRide(ride, pickup, drop, { snapKm: NEARBY_RADIUS_KM });
  if (!m) return null;
  const pickupKm = haversineMeters(pickup, m.boardAt) / 1000;
  const dropKm = haversineMeters(drop, m.getOffAt) / 1000;
  if (pickupKm > NEARBY_RADIUS_KM || dropKm > NEARBY_RADIUS_KM) return null;
  if (pickupKm + dropKm > Math.max(15, directKm * 0.6)) return null;
  const nearestPickup = nearestPickupPoint(ride, pickup, drop, { snapKm: NEARBY_RADIUS_KM });
  const round = (km) => Math.round(km * 10) / 10;
  return {
    ...ride,
    ...m,
    nearestPickup,
    passengerFare: nearestPickup?.fare ?? m.passengerFare,
    nearby: {
      // Where they meet the car and where it leaves them, and how far each
      // is from the places they searched (straight-line km).
      pickupName: nearestPickup?.name ?? m.pickupStop ?? ride.from.name,
      pickupKm: round((nearestPickup?.distanceM ?? pickupKm * 1000) / 1000),
      dropName: m.dropStop ?? null,
      dropKm: round(dropKm),
      dropLat: m.getOffAt.lat,
      dropLng: m.getOffAt.lng,
    },
  };
}

