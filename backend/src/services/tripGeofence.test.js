import { describe, expect, it } from "@jest/globals";
import { destination, point } from "@turf/turf";
import { driverEvents, isDriving, passengerAtPoint, speedOf } from "./tripGeofence.js";
import { nearestPickupPoint } from "./pickupPoints.js";

const ORIGIN = point([77.209, 28.6139]); // central Delhi

function along(meters, bearing = 90) {
  const [lng, lat] = destination(ORIGIN, meters / 1000, bearing, { units: "kilometers" }).geometry.coordinates;
  return { lat, lng };
}

const plan = () => ({
  points: [
    { name: "Gate 1", ...along(0), passengerIds: ["p1"] },
    { name: "Gate 2", ...along(5000), passengerIds: [] }, // nobody boards here
    { name: "Gate 3", ...along(10000), passengerIds: ["p2", "p3"] },
  ],
});

describe("driverEvents", () => {
  it("fires approach then arrive once per point, only where passengers board", () => {
    const fired = new Set();
    const p = plan();
    expect(driverEvents(p, along(-1000), fired)).toEqual([{ type: "approach", pointIndex: 0, distanceM: 1000 }]);
    expect(driverEvents(p, along(-900), fired)).toEqual([]); // no repeat
    expect(driverEvents(p, along(-50), fired)).toMatchObject([{ type: "arrive", pointIndex: 0 }]);
    expect(driverEvents(p, along(5000), fired)).toEqual([]); // Gate 2 has no passengers
    expect(driverEvents(p, along(9990), fired)).toMatchObject([{ type: "arrive", pointIndex: 2 }]); // no approach after arrive
    expect(driverEvents(p, along(9000), fired)).toEqual([]);
  });

  it("goes straight to arrive when the first fix is already at the point", () => {
    const fired = new Set();
    expect(driverEvents(plan(), along(30), fired)).toMatchObject([{ type: "arrive", pointIndex: 0 }]);
    expect(fired.has("approach:0")).toBe(true);
  });
});

describe("passengerAtPoint", () => {
  it("is true within 80 m", () => {
    const pt = plan().points[0];
    expect(passengerAtPoint(pt, along(60))).toBe(true);
    expect(passengerAtPoint(pt, along(150))).toBe(false);
    expect(passengerAtPoint(undefined, along(0))).toBe(false);
  });
});

describe("speed and driving", () => {
  it("uses the phone's speed, else works it out from the last fix", () => {
    expect(speedOf(null, { ...along(0), at: 1000, speed: 7 })).toBe(7);
    const s = speedOf({ ...along(0), at: 0 }, { ...along(100), at: 10_000, speed: null });
    expect(s).toBeCloseTo(10, 0);
    expect(speedOf(null, { ...along(0), at: 0 })).toBeNull();
  });

  it("counts as driving only when moving and recent", () => {
    const now = 100_000;
    expect(isDriving({ speed: 8, at: now - 5000 }, now)).toBe(true);
    expect(isDriving({ speed: 1, at: now - 5000 }, now)).toBe(false);
    expect(isDriving({ speed: 8, at: now - 120_000 }, now)).toBe(false);
    expect(isDriving(null, now)).toBe(false);
  });
});

describe("nearestPickupPoint", () => {
  const geo = ({ lat, lng }) => ({ type: "Point", coordinates: [lng, lat] });
  const ride = {
    pricePerSeat: 300,
    from: { name: "Start", loc: geo(along(0)) },
    to: { name: "End", loc: geo(along(30000)) },
    waypoints: [0, 10000, 20000, 30000].map((m) => ({ loc: geo(along(m)) })),
    pickupPoints: [
      { _id: "a", name: "Start gate", loc: geo(along(0)), offsetMin: 0 },
      { _id: "b", name: "Metro", loc: geo(along(15000)), offsetMin: 25 },
    ],
  };

  it("picks the point closest to the searcher, with the fare from there", () => {
    const r = nearestPickupPoint(ride, along(14000), along(30000));
    expect(r).toMatchObject({ _id: "b", name: "Metro", offsetMin: 25, distanceM: 1000 });
    expect(r.fare).toBe(150);
  });

  it("uses the start for rides without pickup points", () => {
    const r = nearestPickupPoint({ ...ride, pickupPoints: [] }, along(500), along(30000));
    expect(r).toMatchObject({ _id: null, name: "Start", distanceM: 500, fare: 300 });
  });
});
