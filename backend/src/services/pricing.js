// Seat prices. Nikal is cost sharing: the recommended price per seat covers
// the driver's running cost, roughly the average of petrol (~Rs 100/L at
// ~15 km/L, ~Rs 6.7/km) and CNG (~Rs 75/kg at ~25 km/kg, ~Rs 3/km) for the
// whole car, split across a typical ~3 paying seats: about Rs 4 per seat-km.
//
// The admin can change these from the admin panel (Setting "pricing"); the
// values are cached here so fare maths stays synchronous.
import Setting from "../models/Setting.js";

const ROUND_TO = 5;

export const PRICING_DEFAULTS = Object.freeze({
  ratePerKm: Number(process.env.PRICE_PER_KM) || 4, // ₹ per seat per km, the recommended price
  rangePct: 18, // the "theek price" band: recommended ± this %
  minFare: 50, // least a passenger pays, however short the ride
  maxRatePerKm: 0, // highest ₹ per seat per km a driver may ask; 0 = no limit
});

// [min, max, whole numbers only?]
export const PRICING_LIMITS = Object.freeze({
  ratePerKm: [0.5, 50, false],
  rangePct: [0, 60, true],
  minFare: [0, 2000, true],
  maxRatePerKm: [0, 100, false],
});

let current = { ...PRICING_DEFAULTS };
let meta = { updatedAt: null, updatedBy: null };

export function getPricing() {
  return current;
}

export function getPricingMeta() {
  return meta;
}

// Checks admin input. Returns { value } (a full settings object) or { error }.
export function validatePricing(input, base = current) {
  const value = { ...base };
  for (const [key, [min, max, whole]] of Object.entries(PRICING_LIMITS)) {
    if (input?.[key] === undefined) continue;
    const n = Number(input[key]);
    if (!Number.isFinite(n)) return { error: `${key} ek number hona chahiye` };
    if (n < min || n > max) return { error: `${key} ${min} se ${max} ke beech hona chahiye` };
    if (whole && !Number.isInteger(n)) return { error: `${key} poora number hona chahiye` };
    value[key] = whole ? n : Math.round(n * 100) / 100;
  }
  if (value.maxRatePerKm > 0 && value.maxRatePerKm < value.ratePerKm) {
    return { error: "Maximum ₹/km recommended ₹/km se kam nahi ho sakta" };
  }
  return { value };
}

export async function loadPricing() {
  const doc = await Setting.findOne({ key: "pricing" }).populate("updatedBy", "name").lean();
  if (doc) {
    const { value } = validatePricing(doc.value ?? {}, PRICING_DEFAULTS);
    current = value ?? { ...PRICING_DEFAULTS };
    meta = { updatedAt: doc.updatedAt, updatedBy: doc.updatedBy?.name ?? null };
  }
  return current;
}

export async function savePricing(input, adminId) {
  const checked = validatePricing(input);
  if (checked.error) return checked;
  await Setting.findOneAndUpdate(
    { key: "pricing" },
    { value: checked.value, updatedBy: adminId },
    { upsert: true, new: true }
  );
  await loadPricing();
  return { value: current };
}

function roundTo(value, step) {
  return Math.max(step, Math.round(value / step) * step);
}

// Highest price per seat allowed for a route, or null when there's no limit.
export function maxPriceFor(distanceKm, p = current) {
  if (!p.maxRatePerKm) return null;
  return Math.max(p.minFare, roundTo(distanceKm * p.maxRatePerKm, ROUND_TO));
}

export function suggestPricePerSeat(distanceKm, p = current) {
  const recommended = Math.max(p.minFare, roundTo(distanceKm * p.ratePerKm, ROUND_TO));
  const min = roundTo(recommended * (1 - p.rangePct / 100), ROUND_TO);
  const cap = maxPriceFor(distanceKm, p);
  // The fair band never reaches past the admin's limit.
  const band = roundTo(recommended * (1 + p.rangePct / 100), ROUND_TO);
  const max = cap != null ? Math.min(band, cap) : band;
  return { distanceKm: Math.round(distanceKm * 10) / 10, recommended, min, max, cap };
}

// How a ride's price compares: low / good / high, or over_cap (above the
// admin's limit).
export function priceVerdict(pricePerSeat, distanceKm, p = current) {
  const s = suggestPricePerSeat(distanceKm, p);
  const perKm = distanceKm > 0 ? Math.round((pricePerSeat / distanceKm) * 100) / 100 : null;
  let state = "good";
  if (s.cap != null && pricePerSeat > s.cap) state = "over_cap";
  else if (pricePerSeat > s.max) state = "high";
  else if (pricePerSeat < s.min) state = "low";
  return { ...s, perKm, state };
}
