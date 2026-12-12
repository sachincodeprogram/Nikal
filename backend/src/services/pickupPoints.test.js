import { describe, expect, it } from "@jest/globals";
import { destination, point } from "@turf/turf";
import { buildPickupPoints, choosePickupPoint, withPickupFares } from "./pickupPoints.js";

// A straight 40 km route due east of Bangalore.
const ORIGIN = point([77.5946, 12.9716]);

function along(km, bearingDeg = 90) {
  const [lng, lat] = destination(ORIGIN, km, bearingDeg, { units: "kilometers" }).geometry.coordinates;
  return { lat, lng };
}

const geo = ({ lat, lng }) => ({ type: "Point", coordinates: [lng, lat] });

function buildRide() {
  return {
    pricePerSeat: 400,
    from: { name: "Origin", loc: geo(along(0)) },
    to: { name: "Destination", loc: geo(along(40)) },
    waypoints: [0, 10, 20, 30, 40].map((km) => ({ loc: geo(along(km)) })),
  };
}

describe("buildPickupPoints", () => {
  it("defaults to the start of the route when the app sends none", () => {
    const { points, error } = buildPickupPoints(undefined, buildRide());
    expect(error).toBeUndefined();
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({ name: "Origin", offsetMin: 0 });
  });

  it("accepts points on the route and orders them by time", () => {
    const { points, error } = buildPickupPoints(
      [
        { name: "Second stop", ...along(15), offsetMin: 20 },
        { name: " First stop ", ...along(2), offsetMin: 5 },
      ],
      buildRide()
    );
    expect(error).toBeUndefined();
    expect(points.map((p) => p.name)).toEqual(["First stop", "Second stop"]);
    expect(points[1].loc.coordinates).toEqual([along(15).lng, along(15).lat]);
  });

  it("rejects a point far off the route", () => {
    const { error } = buildPickupPoints([{ name: "Off route", ...along(20, 0) }], buildRide());
    expect(error).toMatch(/route par nahi/);
  });

  it("rejects a missing name, bad coordinates, a bad time and too many points", () => {
    const ride = buildRide();
    expect(buildPickupPoints([{ name: "", ...along(1) }], ride).error).toMatch(/naam/);
    expect(buildPickupPoints([{ name: "A", lat: "x", lng: 1 }], ride).error).toMatch(/location/);
    expect(buildPickupPoints([{ name: "A", ...along(1), offsetMin: -5 }], ride).error).toMatch(/time/);
    const nine = Array.from({ length: 9 }, (_, i) => ({ name: `P${i}`, ...along(i) }));
    expect(buildPickupPoints(nine, ride).error).toMatch(/Zyada se zyada/);
  });
});

describe("withPickupFares", () => {
  it("charges less from a pickup point further along the route", () => {
    const ride = { ...buildRide(), pickupPoints: [
      { name: "Start", loc: geo(along(0)), offsetMin: 0 },
      { name: "Halfway", loc: geo(along(20)), offsetMin: 30 },
    ] };
    const [start, halfway] = withPickupFares(ride).pickupPoints;
    expect(start.fare).toBe(400);
    expect(halfway.fare).toBe(200);
  });
});

describe("choosePickupPoint", () => {
  const ride = { pickupPoints: [
    { _id: { toString: () => "a" }, name: "A", loc: geo(along(0)) },
    { _id: { toString: () => "b" }, name: "B", loc: geo(along(20)) },
  ] };

  it("finds the point by id, and returns null for an unknown id", () => {
    expect(choosePickupPoint(ride, "b").name).toBe("B");
    expect(choosePickupPoint(ride, "zzz")).toBeNull();
  });

  it("falls back to the nearest point when only coordinates are sent", () => {
    expect(choosePickupPoint(ride, undefined, along(18)).name).toBe("B");
  });

  it("returns null for a ride with no pickup points", () => {
    expect(choosePickupPoint({ pickupPoints: [] }, "a", along(0))).toBeNull();
  });
});
