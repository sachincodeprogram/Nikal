import Booking from "../models/Booking.js";
import Ride from "../models/Ride.js";
import {
  getPricing,
  getPricingMeta,
  PRICING_DEFAULTS,
  PRICING_LIMITS,
  priceVerdict,
  savePricing,
  suggestPricePerSeat,
} from "../services/pricing.js";
import { notifyUser } from "../services/push.js";
import { istDateTime } from "../services/tripNotifications.js";
import { routeKm } from "../services/rideMatching.js";
import { asyncHandler } from "../utils/asyncHandler.js";

// Rides whose price can still matter: open for booking.
const OPEN = ["active", "full"];
const EXAMPLE_KM = [10, 25, 50, 100, 200, 300];
const PRICE_CEILING = 100_000; // sanity limit for a hand-typed price

async function openRidesWithVerdict() {
  const rides = await Ride.find({ status: { $in: OPEN } })
    .sort({ departureAt: 1 })
    .select("from to departureAt status pricePerSeat seatsTotal seatsLeft distanceKm waypoints driverId priceEdits")
    .populate("driverId", "name phone")
    .lean();
  return rides.map((r) => {
    const km = routeKm(r);
    const { waypoints, ...rest } = r;
    return { ...rest, distanceKm: km, verdict: priceVerdict(r.pricePerSeat, km) };
  });
}

function summary(rides) {
  const withKm = rides.filter((r) => r.verdict.perKm != null);
  const avgPerKm = withKm.length
    ? Math.round((withKm.reduce((s, r) => s + r.verdict.perKm, 0) / withKm.length) * 100) / 100
    : null;
  const count = (state) => rides.filter((r) => r.verdict.state === state).length;
  return { openRides: rides.length, avgPerKm, good: count("good"), high: count("high"), low: count("low"), overCap: count("over_cap") };
}

function pricingPayload(rides) {
  const p = getPricing();
  return {
    settings: p,
    defaults: PRICING_DEFAULTS,
    limits: PRICING_LIMITS,
    ...getPricingMeta(),
    examples: EXAMPLE_KM.map((km) => suggestPricePerSeat(km, p)),
    summary: summary(rides),
  };
}

// The current pricing rules, examples, and how open rides compare.
export const getPricingSettings = asyncHandler(async (req, res) => {
  res.json(pricingPayload(await openRidesWithVerdict()));
});

// New rules apply to new rides and to fares worked out from now on (search,
// new bookings). Existing bookings keep what they were charged.
export const updatePricingSettings = asyncHandler(async (req, res) => {
  const saved = await savePricing(req.body, req.user._id);
  if (saved.error) return res.status(400).json({ message: saved.error });
  res.json(pricingPayload(await openRidesWithVerdict()));
});

// Open rides with their price per km and how it compares, filterable by
// state (good / high / low / over_cap).
export const listRidePrices = asyncHandler(async (req, res) => {
  const state = String(req.query.state ?? "");
  const all = await openRidesWithVerdict();
  const items = state ? all.filter((r) => r.verdict.state === state) : all;
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const pages = Math.max(1, Math.ceil(items.length / limit));
  const page = Math.min(pages, Math.max(1, Number(req.query.page) || 1));
  res.json({ items: items.slice((page - 1) * limit, page * limit), total: items.length, page, limit, pages });
});

// The Nikal team sets a ride's price per seat. Seats already booked keep
// their price; the driver is told.
export const updateRidePrice = asyncHandler(async (req, res) => {
  const price = Number(req.body.pricePerSeat);
  if (!Number.isInteger(price) || price < 1 || price > PRICE_CEILING) {
    return res.status(400).json({ message: "Price ₹1 se ₹1,00,000 ke beech poora number hona chahiye" });
  }
  const note = typeof req.body.note === "string" ? req.body.note.trim().slice(0, 200) : "";

  const ride = await Ride.findById(req.params.id);
  if (!ride) return res.status(404).json({ message: "Ride not found" });
  if (!OPEN.includes(ride.status)) {
    return res.status(400).json({ message: `Ride ${ride.status} hai, iska price ab nahi badal sakte` });
  }
  if (ride.pricePerSeat === price) return res.status(400).json({ message: "Price pehle se yahi hai" });

  const previous = ride.pricePerSeat;
  ride.pricePerSeat = price;
  ride.priceEdits.push({ from: previous, to: price, note: note || undefined, by: req.user._id });
  await ride.save();

  const booked = await Booking.countDocuments({ rideId: ride._id, status: { $in: ["pending", "confirmed"] } });
  notifyUser(ride.driverId, {
    title: "Aapki ride ka price badla gaya",
    body:
      `${ride.from.name} → ${ride.to.name}, ${istDateTime(ride.departureAt)}: ₹${previous} se ₹${price} per seat.` +
      (note ? ` Wajah: ${note}.` : "") +
      (booked ? " Pehle se booked seats ka price wahi rahega." : ""),
    data: { screen: "DriverRides", rideId: String(ride._id) },
  });

  const km = routeKm(ride);
  res.json({ _id: ride._id, pricePerSeat: price, distanceKm: km, verdict: priceVerdict(price, km), bookedUnchanged: booked });
});
