import { describe, expect, it } from "@jest/globals";
import { isLive, liveWindow, LIVE_LEAD_MIN, snapshotFor, STATUS_CODES } from "./liveTrip.js";

const DEP = new Date("2026-12-10T08:00:00+05:30");
const ride = (status = "active") => ({ status, departureAt: DEP });
const min = (m) => DEP.getTime() + m * 60_000;

describe("live window", () => {
  it("opens 30 minutes before departure", () => {
    expect(liveWindow(ride()).startsAt.getTime()).toBe(min(-LIVE_LEAD_MIN));
    expect(isLive(ride(), min(-31))).toBe(false);
    expect(isLive(ride(), min(-30))).toBe(true);
    expect(isLive(ride("started"), min(90))).toBe(true);
  });

  it("is closed once the ride is completed or cancelled, or long after departure", () => {
    expect(isLive(ride("completed"), min(10))).toBe(false);
    expect(isLive(ride("cancelled"), min(10))).toBe(false);
    expect(isLive(ride("started"), min(13 * 60))).toBe(false);
  });
});

describe("snapshotFor", () => {
  it("is empty for a trip nobody has shared on yet", () => {
    expect(snapshotFor("nope", "passenger", "u1")).toEqual({ driver: null, passengers: [], statuses: [] });
  });
});

describe("status codes", () => {
  it("keeps driver and passenger codes apart", () => {
    expect(STATUS_CODES.driver).toContain("arrived");
    expect(STATUS_CODES.passenger).toContain("at_pickup");
    expect(STATUS_CODES.driver).not.toContain("at_pickup");
  });
});
