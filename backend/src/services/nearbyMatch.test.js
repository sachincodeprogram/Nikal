import { describe, expect, it } from "@jest/globals";
import { matchRide, CITY_RADIUS_KM } from "./rideMatching.js";
import { nearbyMatch } from "./pickupPoints.js";
import { haversineMeters } from "../utils/geo.js";

const geo = (lat, lng) => ({ type: "Point", coordinates: [lng, lat] });
const SURAJPUR = { lat: 28.5167, lng: 77.4925 };
const PARI_CHOWK = { lat: 28.4651, lng: 77.5036 };
const SIKANDRABAD = { lat: 28.4517, lng: 77.6957 };
const BULANDSHAHR = { lat: 28.4069, lng: 77.8498 };
const NOIDA = { lat: 28.5708, lng: 77.3261 }; // Sector 18
const KHURJA = { lat: 28.251, lng: 77.854 };

// Surajpur → Bulandshahr, through Pari Chowk and Sikandrabad.
const ride = {
  from: { name: "Surajpur", loc: geo(SURAJPUR.lat, SURAJPUR.lng) },
  to: { name: "Bulandshahr", loc: geo(BULANDSHAHR.lat, BULANDSHAHR.lng) },
  waypoints: [SURAJPUR, PARI_CHOWK, SIKANDRABAD, BULANDSHAHR].map((p) => ({ loc: geo(p.lat, p.lng) })),
  pickupPoints: [
    { _id: "p1", name: "Surajpur", offsetMin: 0, loc: geo(SURAJPUR.lat, SURAJPUR.lng) },
    { _id: "p2", name: "Pari Chowk", offsetMin: 15, loc: geo(PARI_CHOWK.lat, PARI_CHOWK.lng) },
  ],
  pricePerSeat: 200,
  distanceKm: 55,
};
const direct = (a, b) => haversineMeters(a, b) / 1000;

describe("nearbyMatch (Aas-paas ki rides)", () => {
  it("Noida → Khurja is not a real match for Surajpur → Bulandshahr", () => {
    expect(matchRide(ride, NOIDA, KHURJA, { snapKm: CITY_RADIUS_KM })).toBeNull();
  });

  it("but it is a nearby ride, with the pickup and drop distances", () => {
    const m = nearbyMatch(ride, NOIDA, KHURJA, direct(NOIDA, KHURJA));
    expect(m).not.toBeNull();
    expect(m.nearby.pickupName).toBe("Surajpur");
    expect(m.nearby.pickupKm).toBeGreaterThan(10);
    expect(m.nearby.pickupKm).toBeLessThan(25);
    expect(m.nearby.dropName).toBe("Bulandshahr");
    expect(m.nearby.dropKm).toBeGreaterThan(10);
    expect(m.nearby.dropKm).toBeLessThan(25);
    expect(m.passengerFare).toBeGreaterThan(0);
  });

  it("never in the opposite direction", () => {
    expect(nearbyMatch(ride, KHURJA, NOIDA, direct(KHURJA, NOIDA))).toBeNull();
  });

  it("not when the places are far from the ride", () => {
    const AGRA = { lat: 27.1767, lng: 78.0081 };
    const DELHI = { lat: 28.6139, lng: 77.209 };
    expect(nearbyMatch(ride, DELHI, AGRA, direct(DELHI, AGRA))).toBeNull();
  });

  it("not for a short trip where getting to the car is most of the journey", () => {
    // Noida → Greater Noida West: the ride is nowhere on the way.
    const GREATER_NOIDA_WEST = { lat: 28.6091, lng: 77.4404 };
    expect(nearbyMatch(ride, NOIDA, GREATER_NOIDA_WEST, direct(NOIDA, GREATER_NOIDA_WEST))).toBeNull();
  });
});
