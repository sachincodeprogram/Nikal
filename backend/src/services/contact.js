// When the passenger and the driver of a booking may reach each other.
//
// Chat and phone calls open only once the booking is confirmed (the seat is
// actually booked), and close again when the trip is over or the booking is
// cancelled or rejected. Mobile numbers are never shared before or after
// that: a pending request, or a past trip, keeps both numbers private.
// Chat history stays readable afterwards; only sending is closed.

export const CONTACT_STATUSES = ["confirmed"];

export function canContact(booking) {
  return CONTACT_STATUSES.includes(booking?.status);
}

// Why contact is closed, in words the app can show as-is. `role` is who is
// reading it ("passenger" or "driver").
export function contactClosedReason(status, role = "passenger") {
  switch (status) {
    case "pending":
      return role === "driver"
        ? "Chat and calling open once you approve this request."
        : "Chat and calling open once the driver confirms this booking.";
    case "completed":
      return "This trip is complete, so chat and calling are closed. You can still read your messages.";
    case "cancelled":
    case "rejected":
      return "This booking is no longer active, so chat and calling are closed.";
    default:
      return "Chat and calling are not available for this booking.";
  }
}
