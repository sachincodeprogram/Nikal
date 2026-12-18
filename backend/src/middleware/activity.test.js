import { jest } from "@jest/globals";

const updateOne = jest.fn(() => Promise.resolve());
jest.unstable_mockModule("../models/User.js", () => ({ default: { updateOne } }));

const { ACTIVE_EVERY_MS, activityUpdate, deviceChanges, trackActivity } = await import("./activity.js");

const NOW = new Date("2026-12-18T10:00:00Z");
const appHeaders = {
  "x-platform": "android",
  "x-os-version": "14",
  "x-device-model": "Pixel 7",
  "x-app-version": "1.0.0",
  "x-app-build": "10",
};

describe("activity tracking", () => {
  beforeEach(() => updateOne.mockClear());

  test("first request saves last active time and the device", () => {
    const update = activityUpdate({ headers: appHeaders }, { _id: "u1" }, NOW);
    expect(update).toEqual({
      lastActiveAt: NOW,
      "device.platform": "android",
      "device.osVersion": "14",
      "device.model": "Pixel 7",
      "device.appVersion": "1.0.0",
      "device.appBuild": "10",
    });
  });

  test("nothing to save when recently active on the same device", () => {
    const user = {
      lastActiveAt: new Date(NOW.getTime() - 60_000),
      device: { platform: "android", osVersion: "14", model: "Pixel 7", appVersion: "1.0.0", appBuild: "10" },
    };
    expect(activityUpdate({ headers: appHeaders }, user, NOW)).toBeNull();
  });

  test("refreshes last active time once it is old enough", () => {
    const user = { lastActiveAt: new Date(NOW.getTime() - ACTIVE_EVERY_MS) };
    expect(activityUpdate({ headers: {} }, user, NOW)).toEqual({ lastActiveAt: NOW });
  });

  test("an app update is saved right away", () => {
    const user = { lastActiveAt: NOW, device: { appVersion: "1.0.0", appBuild: "9" } };
    expect(activityUpdate({ headers: { "x-app-version": "1.0.0", "x-app-build": "10" } }, user, NOW)).toEqual({
      "device.appBuild": "10",
    });
  });

  test("requests without app headers (admin website) leave the device alone", () => {
    expect(deviceChanges({ headers: {} }, { device: { appVersion: "1.0.0" } })).toEqual({});
  });

  test("long header values are cut short", () => {
    const changes = deviceChanges({ headers: { "x-device-model": "x".repeat(500) } }, {});
    expect(changes["device.model"]).toHaveLength(60);
  });

  test("trackActivity writes in the background and never throws", () => {
    updateOne.mockImplementationOnce(() => Promise.reject(new Error("db down")));
    expect(() => trackActivity({ headers: appHeaders }, { _id: "u1" })).not.toThrow();
    expect(updateOne).toHaveBeenCalledWith({ _id: "u1" }, { $set: expect.objectContaining({ "device.appBuild": "10" }) });
  });
});
