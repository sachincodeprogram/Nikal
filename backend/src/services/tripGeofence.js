import { haversineMeters } from "../utils/geo.js";

// Hands-free trip events worked out from live positions, so the driver never
// has to touch the phone while driving:
//  - the driver nears a pickup point  -> its passengers are told to come out;
//  - the driver reaches a pickup point -> its passengers are told, with the
//    car's number plate;
//  - a passenger reaches their point   -> the driver's screen shows it.
// Only points that have passengers count, and each event fires once a trip.

export const APPROACH_M = 1500; // roughly 4-5 minutes away in city traffic
export const ARRIVE_M = 120;
export const PASSENGER_AT_POINT_M = 80;
export const DRIVING_SPEED_MS = 3; // ~11 km/h: below this the car is stopped or crawling
const DRIVING_FRESH_MS = 60_000;

// plan.points: [{ lat, lng, name, passengerIds: [] }]
// fired: Set of keys already sent for this trip; updated in place.
// Returns the new events, arrival before approach.
export function driverEvents(plan, driverPos, fired) {
  const events = [];
  plan.points.forEach((point, i) => {
    if (point.passengerIds.length === 0) return;
    const d = haversineMeters(driverPos, point);
    if (d <= ARRIVE_M && !fired.has(`arrive:${i}`)) {
      fired.add(`arrive:${i}`);
      fired.add(`approach:${i}`); // no "coming" after "here"
      events.push({ type: "arrive", pointIndex: i, distanceM: Math.round(d) });
    } else if (d <= APPROACH_M && d > ARRIVE_M && !fired.has(`approach:${i}`)) {
      fired.add(`approach:${i}`);
      events.push({ type: "approach", pointIndex: i, distanceM: Math.round(d) });
    }
  });
  return events.sort((a, b) => (a.type === b.type ? 0 : a.type === "arrive" ? -1 : 1));
}

export function passengerAtPoint(point, pos) {
  return !!point && haversineMeters(pos, point) <= PASSENGER_AT_POINT_M;
}

// Speed in m/s: the phone's own reading when it has one, otherwise worked
// out from the previous fix.
export function speedOf(prev, next) {
  if (typeof next.speed === "number" && Number.isFinite(next.speed) && next.speed >= 0) return next.speed;
  if (!prev || next.at <= prev.at) return null;
  return haversineMeters(prev, next) / ((next.at - prev.at) / 1000);
}

// Whether the driver is moving right now, judged from a fresh position.
export function isDriving(driver, now = Date.now()) {
  return !!driver && now - driver.at <= DRIVING_FRESH_MS && (driver.speed ?? 0) >= DRIVING_SPEED_MS;
}
