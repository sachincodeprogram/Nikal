import { distance, length, lineString, nearestPointOnLine, point, pointToLineDistance } from "@turf/turf";
import { getPricing } from "./pricing.js";

// Walks a decoded polyline ([lat, lng] pairs) and keeps a point roughly every
// `stepKm`, always including the first and last point. Used to shrink a
// dense Directions API polyline down to a manageable set of route waypoints.
export function sampleWaypoints(latLngPoints, stepKm = 2) {
  if (!latLngPoints || latLngPoints.length === 0) return [];
  if (latLngPoints.length === 1) return [latLngPoints[0]];

  const sampled = [latLngPoints[0]];
  let distSinceLast = 0;

  for (let i = 1; i < latLngPoints.length; i++) {
    const [lat1, lng1] = latLngPoints[i - 1];
    const [lat2, lng2] = latLngPoints[i];
    distSinceLast += distance(point([lng1, lat1]), point([lng2, lat2]), { units: "kilometers" });

    if (distSinceLast >= stepKm) {
      sampled.push(latLngPoints[i]);
      distSinceLast = 0;
    }
  }

  const last = latLngPoints[latLngPoints.length - 1];
  if (sampled[sampled.length - 1] !== last) sampled.push(last);
  return sampled;
}

// Builds a turf LineString ([lng, lat] order) representing a ride's route:
// its sampled waypoints when available, falling back to a straight
// from→to line for rides created before route fetching existed.
export function buildRouteLine(ride) {
  const coords =
    ride.waypoints && ride.waypoints.length >= 2
      ? ride.waypoints.map((w) => w.loc.coordinates)
      : [ride.from.loc.coordinates, ride.to.loc.coordinates];
  return lineString(coords);
}

// Length of a ride's route in km: stored since rides record it, measured
// along the waypoints for older ones.
export function routeKm(ride) {
  if (ride.distanceKm) return ride.distanceKm;
  return Math.round(length(buildRouteLine(ride), { units: "kilometers" }) * 10) / 10;
}

// How far from a driver's stop a searched place may be and still count as
// "that city": a search for "Shamli" finds a ride whose stop is the toll
// plaza outside Shamli, though the highway passes a few km from the centre.
export const CITY_RADIUS_KM = 15;

// "Aas-paas ki rides": when a ride does not serve the searched places, it is
// still worth showing if it starts and ends within this distance of them
// (Noida → Khurja finds Surajpur → Bulandshahr). Shown apart, with how far
// the passenger must get to the pickup and from the drop.
export const NEARBY_RADIUS_KM = 40;

// The ride's stops a passenger can use: the driver's pins, plus the
// destination (for getting off).
function stopsOf(ride, { withEnd }) {
  const stops = (ride.pickupPoints ?? []).map((p) => ({ name: p.name, loc: p.loc }));
  if (withEnd) stops.push({ name: ride.to.name, loc: ride.to.loc, end: true });
  return stops;
}

// Stops within radiusKm of `at`, nearest first: [{ name, at: {lat,lng}, km }].
function stopsNear(ride, at, radiusKm, { withEnd }) {
  const here = point([at.lng, at.lat]);
  return stopsOf(ride, { withEnd })
    .map((s) => ({ name: s.name, at: { lng: s.loc.coordinates[0], lat: s.loc.coordinates[1] }, km: distance(here, point(s.loc.coordinates), { units: "kilometers" }) }))
    .filter((s) => s.km <= radiusKm)
    .sort((a, b) => a.km - b.km);
}

// Decides whether a ride matches a passenger's requested pickup/drop, and if
// so, what segment of the route they'd ride and what it should cost.
//
// pickup/drop: { lat, lng }
// snapKm: when a place is not on the route, use the driver's nearest stop
// within this many km instead (search by city). 0 = the places must be on
// the route themselves (bookings, checking a driver's pins).
// Returns null when the ride doesn't match, otherwise
// { pickupDistanceKm, dropDistanceKm, segmentKm, totalKm, passengerFare,
//   pickupStop, dropStop } (the stop names used when snapped, else null).
export function matchRide(ride, pickup, drop, { pickupRadiusKm = 10, corridorKm = 3, snapKm = 0 } = {}) {
  const line = buildRouteLine(ride);
  const originPoint = point(ride.from.loc.coordinates);
  const alongOf = (at) => nearestPointOnLine(line, point([at.lng, at.lat]), { units: "kilometers" }).properties.location;
  const offRouteKm = (at) => pointToLineDistance(point([at.lng, at.lat]), line, { units: "kilometers" });

  // Where they really board: the place itself when it is on the route,
  // otherwise (with snapKm) the closest stop in the same city.
  let pickupStop = null;
  const pickupDistanceKm = distance(point([pickup.lng, pickup.lat]), originPoint, { units: "kilometers" });
  let boardAt = pickup;
  if (pickupDistanceKm > pickupRadiusKm && offRouteKm(pickup) > corridorKm) {
    const near = snapKm > 0 ? stopsNear(ride, pickup, snapKm, { withEnd: false })[0] : null;
    if (!near) return null;
    boardAt = near.at;
    pickupStop = near.name;
  }
  const pickupAlong = alongOf(boardAt);

  let dropStop = null;
  let dropDistanceKm = offRouteKm(drop);
  let getOffAt = drop;
  if (dropDistanceKm > corridorKm) {
    // The nearest stop in that city that comes after the pickup.
    const near =
      snapKm > 0 ? stopsNear(ride, drop, snapKm, { withEnd: true }).find((s) => alongOf(s.at) > pickupAlong) : null;
    if (!near) return null;
    getOffAt = near.at;
    dropStop = near.name;
    dropDistanceKm = near.km;
  }

  const dropAlong = alongOf(getOffAt);
  if (dropAlong <= pickupAlong) return null;

  // Fare is by distance actually ridden: the share of the route between
  // boarding and getting off.
  const totalKm = length(line, { units: "kilometers" });
  const segmentKm = dropAlong - pickupAlong;
  const fareRatio = totalKm > 0 ? segmentKm / totalKm : 1;
  // Never below the minimum fare, never above the full ride's price.
  const passengerFare = Math.min(
    ride.pricePerSeat,
    Math.max(getPricing().minFare, Math.round(ride.pricePerSeat * fareRatio))
  );

  return { pickupDistanceKm, dropDistanceKm, segmentKm, totalKm, passengerFare, pickupStop, dropStop, boardAt, getOffAt };
}
