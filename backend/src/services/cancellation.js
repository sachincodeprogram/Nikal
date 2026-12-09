// Cancelling with a reason: who may pick which reason, and what gets stored.
//
// The mobile app keeps the same codes and labels in src/utils/cancellation.ts:
// a code added here must be added there too (an unknown code is refused).

// Cancelling this close to departure (or later) counts as a late cancellation.
export const LATE_CANCEL_HOURS = 2;
export const NOTE_MAX = 300;
const OTHER_NOTE_MIN = 5;

export const CANCEL_REASONS = {
  // Passenger cancels their own booking.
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
  // Driver cancels the whole ride (every booking on it is cancelled too).
  ride: [
    { code: "plans_changed", label: "Plan badal gaya, trip nahi ja raha" },
    { code: "vehicle_issue", label: "Gaadi me kharabi" },
    { code: "emergency", label: "Personal emergency" },
    { code: "health", label: "Tabiyat theek nahi" },
    { code: "weather_road", label: "Mausam ya raasta band" },
    { code: "other", label: "Koi aur wajah" },
  ],
  // Driver removes one passenger's booking from the ride.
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

export function reasonLabel(kind, code) {
  return CANCEL_REASONS[kind]?.find((r) => r.code === code)?.label ?? "Koi aur wajah";
}

export function isLateCancel(departureAt, now = new Date()) {
  return new Date(departureAt).getTime() - now.getTime() < LATE_CANCEL_HOURS * 3600_000;
}

// Checks the reason the app sent. Returns { cancellation } ready to store
// (without `by`), or { error } with a message for the user.
export function parseCancellation(body, kind, { departureAt, now = new Date() }) {
  const reasonCode = typeof body?.reasonCode === "string" ? body.reasonCode : "";
  const reason = CANCEL_REASONS[kind]?.find((r) => r.code === reasonCode);
  if (!reason) return { error: "Cancel karne ki wajah chuno" };

  const note = typeof body?.note === "string" ? body.note.trim().replace(/\s+/g, " ") : "";
  if (note.length > NOTE_MAX) return { error: `Note ${NOTE_MAX} characters se chhota rakho` };
  if (reasonCode === "other" && note.length < OTHER_NOTE_MIN) {
    return { error: "\"Koi aur wajah\" chuni hai to thoda likh kar batao" };
  }
  if (reason.afterDeparture && now < new Date(departureAt)) {
    return { error: "No-show departure time ke baad hi mark kar sakte ho" };
  }

  return {
    cancellation: {
      reasonCode,
      reasonLabel: reason.label,
      note: note || undefined,
      late: isLateCancel(departureAt, now),
      at: now,
    },
  };
}
