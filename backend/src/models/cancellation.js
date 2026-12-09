import mongoose from "mongoose";

const { Schema } = mongoose;

// Who cancelled a ride or booking, and why (see services/cancellation.js).
export const cancellationSchema = new Schema(
  {
    // "driver" also covers bookings closed because the driver cancelled the ride.
    by: { type: String, enum: ["passenger", "driver", "admin", "system"] },
    reasonCode: { type: String },
    reasonLabel: { type: String },
    note: { type: String, maxlength: 300 },
    // Cancelled less than LATE_CANCEL_HOURS before departure, or after it.
    late: { type: Boolean, default: false },
    // True when the booking was closed because the whole ride was cancelled.
    rideCancelled: { type: Boolean, default: false },
    at: { type: Date },
  },
  { _id: false }
);
