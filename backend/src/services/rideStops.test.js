import { describe, expect, it } from "@jest/globals";
import { destination, point } from "@turf/turf";
import { chooseDrop, rideStops } from "./pickupPoints.js";

// A straight 40 km route due east, ₹400 a seat end to end.
const ORIGIN = point([77.5946, 12.9716]);
function along(km) {
  const [lng, lat] = destination(ORIGIN, km, 90, { units: "kilometers" }).geometry.coordinates;
  return { lat, lng };
}
const geo = ({ lat, lng }) => ({ type: "Point", coordinates: [lng, lat] });
const pin = (id, name, km, offsetMin) => ({ _id: id, name, offsetMin, loc: geo(along(km)) });

function buildRide(pickupPoints = [pin("p1", "Gate", 0, 0), pin("p2", "Chowk", 10, 15), pin("p3", "Mall", 30, 40)]) {
  return {
    pricePerSeat: 400,
    from: { name: "Origin", loc: geo(along(0)) },
    to: { name: "Destination", loc: geo(along(40)) },
    waypoints: [0, 10, 20, 30, 40].map((km) => ({ loc: geo(along(km)) })),
    pickupPoints,
  };
}

describe("rideStops", () => {
  it("prices every pickup → later drop by distance ridden", () => {
    const { pickups, drops, fares } = rideStops(buildRide());
    expect(pickups.map((p) => p.key)).toEqual(["p1", "p2", "p3"]);
    expect(drops.map((d) => d.key)).toEqual(["p2", "p3", "end"]); // route order; nobody can get off at the first pin
    expect(fares.p1).toEqual({ p2: 100, p3: 300, end: 400 });
    expect(fares.p2).toEqual({ p3: 200, end: 300 });
    expect(fares.p3).toEqual({ end: 100 });
  });

  it("never lets anyone get off before they get on", () => {
    const { fares } = rideStops(buildRide());
    expect(fares.p2.p1).toBeUndefined();
    expect(fares.p3.p2).toBeUndefined();
    expect(fares.p2.p2).toBeUndefined();
  });

  it("offers the searched place when it is on the route", () => {
    const { drops, fares } = rideStops(buildRide(), { ...along(20), name: "Sector 62" });
    expect(drops.map((d) => d.key)).toEqual(["p2", "search", "p3", "end"]);
    expect(drops.find((d) => d.key === "search").name).toBe("Sector 62");
    expect(fares.p1.search).toBe(200);
    expect(fares.p3.search).toBeUndefined();
  });

  it("drops a searched place that is off the route or already a stop", () => {
    const off = { lat: along(20).lat + 0.2, lng: along(20).lng };
    expect(rideStops(buildRide(), off).drops.some((d) => d.key === "search")).toBe(false);
    expect(rideStops(buildRide(), along(40)).drops.some((d) => d.key === "search")).toBe(false);
    expect(rideStops(buildRide(), along(10)).drops.some((d) => d.key === "search")).toBe(false);
  });

  it("rides from before pickup points board at the start", () => {
    const { pickups, fares } = rideStops(buildRide([]));
    expect(pickups).toEqual([expect.objectContaining({ key: "start", name: "Origin" })]);
    expect(fares.start).toEqual({ end: 400 });
  });

  it("has a minimum fare for short hops", () => {
    const ride = buildRide([pin("a", "A", 0, 0), pin("b", "B", 2, 5)]);
    expect(rideStops(ride).fares.a.b).toBe(50);
  });
});

describe("chooseDrop", () => {
  const ride = buildRide();
  it("uses the pin the app chose, by id", () => {
    const { drop, dropPointId } = chooseDrop(ride, "p3");
    expect(drop.name).toBe("Mall");
    expect(drop.lat).toBeCloseTo(along(30).lat, 6);
    expect(dropPointId).toBe("p3");
  });
  it('"end" is the destination', () => {
    expect(chooseDrop(ride, "end").drop.name).toBe("Destination");
  });
  it("rejects a pin from another ride", () => {
    expect(chooseDrop(ride, "nope").error).toMatch(/drop point/);
  });
  it("older builds: coordinates as sent", () => {
    expect(chooseDrop(ride, undefined, { name: "X", lat: 1, lng: 2 }).drop).toEqual({ name: "X", lat: 1, lng: 2 });
  });
});

describe("rideStops distances", () => {
  it("gives route positions and the total, for showing km ridden", () => {
    const { pickups, drops, totalKm } = rideStops(buildRide());
    expect(totalKm).toBeCloseTo(40, 0);
    expect(pickups.map((p) => Math.round(p.alongKm))).toEqual([0, 10, 30]);
    expect(drops.find((d) => d.key === "end").alongKm).toBeCloseTo(40, 0);
  });
});

describe("rideStops searchKey", () => {
  it("a search at one of the pins points to that pin", () => {
    const { searchKey, drops } = rideStops(buildRide(), { ...along(30), name: "Mall area" });
    expect(searchKey).toBe("p3");
    expect(drops.some((d) => d.key === "search")).toBe(false);
  });
  it("a search at the destination points to the end", () => {
    expect(rideStops(buildRide(), { ...along(40), name: "Dest" }).searchKey).toBe("end");
  });
  it("a search elsewhere on the route is its own stop", () => {
    const { searchKey, drops } = rideStops(buildRide(), { ...along(20), name: "Midway" });
    expect(searchKey).toBe("search");
    expect(drops.find((d) => d.key === "search").name).toBe("Midway");
  });
  it("no search, no key", () => {
    expect(rideStops(buildRide()).searchKey).toBeNull();
  });
});

describe("rideStops searching a town off the road", () => {
  it("a search 8 km from a pin (beyond the route corridor) points to that pin", () => {
    const [lng, lat] = destination(point([along(30).lng, along(30).lat]), 8, 0, { units: "kilometers" }).geometry.coordinates;
    const { searchKey, drops } = rideStops(buildRide(), { lat, lng, name: "Town" });
    expect(searchKey).toBe("p3");
    expect(drops.some((d) => d.key === "search")).toBe(false);
  });
});

describe("rideStops road km", () => {
  it("gives distances in the published road km, not the sampled line's", () => {
    const ride = { ...buildRide(), distanceKm: 44 }; // road is 10% longer than the 40 km line
    const { pickups, totalKm } = rideStops(ride);
    expect(totalKm).toBeCloseTo(44, 0);
    expect(pickups.map((p) => Math.round(p.alongKm))).toEqual([0, 11, 33]);
  });
});
