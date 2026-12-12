import { Linking } from "react-native";
import { GeoPlace, PickupPoint, Ride } from "../types";

export type LatLng = { latitude: number; longitude: number };

export function toLatLng(place: { loc: { coordinates: [number, number] } }): LatLng {
  return { latitude: place.loc.coordinates[1], longitude: place.loc.coordinates[0] };
}

// Decodes a Google "encoded polyline" (precision 5), as the backend stores
// for a ride's route.
export function decodePolyline(encoded: string): LatLng[] {
  const coords: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    for (const axis of [0, 1]) {
      let result = 0;
      let shift = 0;
      let b: number;
      do {
        b = encoded.charCodeAt(index++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += delta;
      else lng += delta;
    }
    coords.push({ latitude: lat * 1e-5, longitude: lng * 1e-5 });
  }
  return coords;
}

// The line to draw for a route: the stored polyline, or a straight line.
export function routeLine(polyline: string | null | undefined, from: LatLng, to: LatLng): LatLng[] {
  if (polyline) {
    try {
      const line = decodePolyline(polyline);
      if (line.length >= 2) return line;
    } catch {
      // fall through to the straight line
    }
  }
  return [from, to];
}

// Pickup points of a ride. Rides published before pickup points existed get
// their start as the one point, with no id (booked by coordinates).
export function ridePickupPoints(ride: Ride): PickupPoint[] {
  if (ride.pickupPoints?.length) return ride.pickupPoints;
  return [{ _id: "", name: ride.from.name, loc: ride.from.loc, offsetMin: 0, fare: ride.pricePerSeat }];
}

export function pickupTime(departureAt: string | Date, offsetMin: number) {
  return new Date(new Date(departureAt).getTime() + offsetMin * 60_000);
}

export function formatTime(d: Date) {
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

// Whether to offer the live trip screen: from 3 hours before departure (it
// shows a countdown until sharing opens 30 min before) to 12 hours after.
export function liveTripAvailable(departureAt: string, status: string, now = Date.now()) {
  if (!["active", "full", "started"].includes(status)) return false;
  const dep = new Date(departureAt).getTime();
  return now >= dep - 3 * 3_600_000 && now <= dep + 12 * 3_600_000;
}

export function liveTripOpen(departureAt: string, now = Date.now()) {
  return now >= new Date(departureAt).getTime() - 30 * 60_000;
}

export function distanceMeters(a: LatLng, b: LatLng) {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Shortest distance from p to a polyline, in metres (flat-earth projection
// around p: accurate to well under 1% at city scale).
export function distanceToLineMeters(p: LatLng, line: LatLng[]) {
  if (line.length === 0) return Infinity;
  if (line.length === 1) return distanceMeters(p, line[0]);
  const kx = 111320 * Math.cos((p.latitude * Math.PI) / 180);
  const ky = 110540;
  const xy = (q: LatLng) => [(q.longitude - p.longitude) * kx, (q.latitude - p.latitude) * ky];
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = xy(line[i - 1]);
    const [bx, by] = xy(line[i]);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

// How far along the route p lies (to its nearest spot on the line), in metres.
export function distanceAlongRouteMeters(p: LatLng, line: LatLng[]) {
  if (line.length < 2) return 0;
  const kx = 111320 * Math.cos((p.latitude * Math.PI) / 180);
  const ky = 110540;
  const xy = (q: LatLng) => [(q.longitude - p.longitude) * kx, (q.latitude - p.latitude) * ky];
  let walked = 0;
  let best = { off: Infinity, along: 0 };
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = xy(line[i - 1]);
    const [bx, by] = xy(line[i]);
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (len * len)));
    const off = Math.hypot(ax + t * dx, ay + t * dy);
    if (off < best.off) best = { off, along: walked + t * len };
    walked += len;
  }
  return best.along;
}

// When the car should reach p, in minutes after departure: distance along
// the route at the route's average speed (from Google's driving time, when
// known; a city speed otherwise), rounded to 5 minutes. A first guess: the
// publish screen replaces it with Google's time to that stop.
const AVG_CITY_KMH = 25;
export function suggestedPickupOffsetMin(p: LatLng, line: LatLng[], avgKmh = AVG_CITY_KMH) {
  const minutes = (distanceAlongRouteMeters(p, line) / 1000 / avgKmh) * 60;
  return Math.min(720, Math.round(minutes / 5) * 5);
}

// Mirrors the server's rule for a pickup point (rideMatching.matchRide):
// near the start of the route, or close to the route itself. Slightly
// stricter than the server so a point accepted here is never refused there.
const NEAR_START_M = 9500;
const NEAR_ROUTE_M = 2500;
export function pickupOffRouteBy(p: LatLng, route: LatLng[] | undefined): number | null {
  if (!route || route.length < 2) return null;
  if (distanceMeters(p, route[0]) <= NEAR_START_M) return null;
  const d = distanceToLineMeters(p, route);
  return d <= NEAR_ROUTE_M ? null : d;
}

export function formatDistance(m: number) {
  return m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}

// Rough city driving ETA from straight-line distance: roads are ~1.3x longer
// than the crow flies, and traffic averages ~22 km/h.
export function etaMinutes(m: number) {
  return Math.max(1, Math.round(((m * 1.3) / 1000 / 22) * 60));
}

export function timeAgo(at: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 15) return "abhi";
  if (s < 60) return `${s} sec pehle`;
  return `${Math.round(s / 60)} min pehle`;
}

// Turn-by-turn directions to a point in Google Maps (walking, for passengers).
export function openDirections(place: GeoPlace | PickupPoint, mode: "walking" | "driving" = "walking") {
  const { latitude, longitude } = toLatLng(place);
  Linking.openURL(
    `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=${mode}`
  );
}
