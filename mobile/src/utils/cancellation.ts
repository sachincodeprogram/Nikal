// Cancel reasons the app offers. Same codes and labels as the backend's
// services/cancellation.js, which refuses any code it doesn't know.

export type CancelKind = "passenger" | "ride" | "driverBooking";
export type CancelReason = { code: string; label: string; afterDeparture?: boolean };

export const LATE_CANCEL_HOURS = 2;
export const NOTE_MAX = 300;
export const OTHER_NOTE_MIN = 5;

export const CANCEL_REASONS: Record<CancelKind, CancelReason[]> = {
  passenger: [
    { code: "plans_changed", label: "Plan badal gaya" },
    { code: "found_other_ride", label: "Doosri ride mil gayi" },
    { code: "pickup_inconvenient", label: "Pickup point suvidhajanak nahi" },
    { code: "driver_unresponsive", label: "Driver se baat nahi ho pa rahi" },
    { code: "driver_late", label: "Driver late hai" },
    { code: "driver_asked", label: "Driver ne cancel karne ko kaha" },
    { code: "booked_by_mistake", label: "Galti se book ho gaya" },
    { code: "other", label: "Koi aur wajah" },
  ],
  ride: [
    { code: "plans_changed", label: "Plan badal gaya, trip nahi ja raha" },
    { code: "vehicle_issue", label: "Gaadi me kharabi" },
    { code: "emergency", label: "Personal emergency" },
    { code: "health", label: "Tabiyat theek nahi" },
    { code: "weather_road", label: "Mausam ya raasta band" },
    { code: "other", label: "Koi aur wajah" },
  ],
  driverBooking: [
    { code: "passenger_no_show", label: "Passenger pickup par nahi aaya", afterDeparture: true },
    { code: "passenger_unreachable", label: "Passenger se sampark nahi ho pa raha" },
    { code: "passenger_asked", label: "Passenger ne cancel karne ko kaha" },
    { code: "route_changed", label: "Route ya pickup badal gaya" },
    { code: "seat_unavailable", label: "Seat available nahi rahi" },
    { code: "safety_concern", label: "Suraksha ki chinta" },
    { code: "other", label: "Koi aur wajah" },
  ],
};

export function isLateCancel(departureAt: string | Date, now = Date.now()) {
  return new Date(departureAt).getTime() - now < LATE_CANCEL_HOURS * 3600_000;
}

// Reasons that make sense right now (a no-show only once the ride has left).
export function reasonsFor(kind: CancelKind, departureAt: string | Date, now = Date.now()) {
  const departed = new Date(departureAt).getTime() <= now;
  return CANCEL_REASONS[kind].filter((r) => !r.afterDeparture || departed);
}
