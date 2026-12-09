import { describe, expect, it } from "@jest/globals";
import { CANCEL_REASONS, isLateCancel, parseCancellation } from "./cancellation.js";

const NOW = new Date("2026-12-10T10:00:00Z");
const hoursFromNow = (h) => new Date(NOW.getTime() + h * 3600_000);

describe("parseCancellation", () => {
  it("accepts a listed reason and stores its label", () => {
    const { cancellation, error } = parseCancellation({ reasonCode: "vehicle_issue" }, "ride", {
      departureAt: hoursFromNow(5),
      now: NOW,
    });
    expect(error).toBeUndefined();
    expect(cancellation).toMatchObject({ reasonCode: "vehicle_issue", reasonLabel: "Gaadi me kharabi", late: false });
    expect(cancellation.note).toBeUndefined();
  });

  it("refuses a missing reason or one from another list", () => {
    const opts = { departureAt: hoursFromNow(5), now: NOW };
    expect(parseCancellation({}, "passenger", opts).error).toBeTruthy();
    expect(parseCancellation({ reasonCode: "vehicle_issue" }, "passenger", opts).error).toBeTruthy();
  });

  it("needs a short note when the reason is 'other'", () => {
    const opts = { departureAt: hoursFromNow(5), now: NOW };
    expect(parseCancellation({ reasonCode: "other" }, "passenger", opts).error).toBeTruthy();
    expect(parseCancellation({ reasonCode: "other", note: "  ok  " }, "passenger", opts).error).toBeTruthy();
    const { cancellation } = parseCancellation({ reasonCode: "other", note: "  Office   ki meeting " }, "passenger", opts);
    expect(cancellation.note).toBe("Office ki meeting");
  });

  it("refuses an over-long note", () => {
    const { error } = parseCancellation({ reasonCode: "plans_changed", note: "x".repeat(301) }, "passenger", {
      departureAt: hoursFromNow(5),
      now: NOW,
    });
    expect(error).toBeTruthy();
  });

  it("allows marking a no-show only after departure", () => {
    const before = parseCancellation({ reasonCode: "passenger_no_show" }, "driverBooking", {
      departureAt: hoursFromNow(1),
      now: NOW,
    });
    expect(before.error).toBeTruthy();
    const after = parseCancellation({ reasonCode: "passenger_no_show" }, "driverBooking", {
      departureAt: hoursFromNow(-0.1),
      now: NOW,
    });
    expect(after.cancellation).toMatchObject({ reasonCode: "passenger_no_show", late: true });
  });

  it("marks cancellations inside the last two hours as late", () => {
    expect(isLateCancel(hoursFromNow(3), NOW)).toBe(false);
    expect(isLateCancel(hoursFromNow(1.5), NOW)).toBe(true);
    expect(isLateCancel(hoursFromNow(-1), NOW)).toBe(true);
  });

  it("offers 'other' in every list", () => {
    for (const list of Object.values(CANCEL_REASONS)) {
      expect(list.some((r) => r.code === "other")).toBe(true);
    }
  });
});
