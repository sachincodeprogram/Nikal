import { describe, expect, it } from "@jest/globals";
import { maxPriceFor, PRICING_DEFAULTS, priceVerdict, suggestPricePerSeat, validatePricing } from "./pricing.js";

const P = { ratePerKm: 4, rangePct: 18, minFare: 50, maxRatePerKm: 0 };

describe("suggestPricePerSeat", () => {
  it("₹/km with a ± band, rounded to ₹5", () => {
    expect(suggestPricePerSeat(100, P)).toEqual({ distanceKm: 100, recommended: 400, min: 330, max: 470, cap: null });
  });
  it("never recommends below the minimum fare", () => {
    expect(suggestPricePerSeat(5, P).recommended).toBe(50);
  });
  it("follows the admin's rate", () => {
    expect(suggestPricePerSeat(100, { ...P, ratePerKm: 3 }).recommended).toBe(300);
  });
});

describe("maxPriceFor", () => {
  it("no limit when 0", () => expect(maxPriceFor(100, P)).toBeNull());
  it("limit per km", () => expect(maxPriceFor(100, { ...P, maxRatePerKm: 6 })).toBe(600));
  it("not below the minimum fare", () => expect(maxPriceFor(2, { ...P, maxRatePerKm: 6 })).toBe(50));
});

describe("priceVerdict", () => {
  it("good / high / low", () => {
    expect(priceVerdict(400, 100, P)).toMatchObject({ state: "good", perKm: 4 });
    expect(priceVerdict(600, 100, P).state).toBe("high");
    expect(priceVerdict(200, 100, P).state).toBe("low");
  });
  it("over the admin limit", () => {
    expect(priceVerdict(650, 100, { ...P, maxRatePerKm: 6 }).state).toBe("over_cap");
  });
});

describe("validatePricing", () => {
  it("keeps what isn't sent", () => {
    expect(validatePricing({ ratePerKm: "3.5" }, P).value).toEqual({ ...P, ratePerKm: 3.5 });
  });
  it("rejects out of range and non-numbers", () => {
    expect(validatePricing({ ratePerKm: 0 }, P).error).toBeTruthy();
    expect(validatePricing({ minFare: "abc" }, P).error).toBeTruthy();
    expect(validatePricing({ rangePct: 10.5 }, P).error).toBeTruthy();
  });
  it("limit can't be under the recommended rate", () => {
    expect(validatePricing({ maxRatePerKm: 3 }, P).error).toMatch(/kam nahi/);
    expect(validatePricing({ maxRatePerKm: 0 }, P).value.maxRatePerKm).toBe(0);
  });
  it("defaults are valid", () => {
    expect(validatePricing(PRICING_DEFAULTS, PRICING_DEFAULTS).error).toBeUndefined();
  });
});

describe("fair band and the limit", () => {
  it("the band's top never passes the limit", () => {
    const s = suggestPricePerSeat(10, { ...P, maxRatePerKm: 5 });
    expect(s.cap).toBe(50);
    expect(s.max).toBe(50);
  });
});
