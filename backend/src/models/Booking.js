import mongoose from "mongoose";
import { cancellationSchema } from "./cancellation.js";

const { Schema } = mongoose;

const stopSchema = new Schema(
  {
    name: { type: String },
    loc: {
      type: { type: String, enum: ["Point"], default: "Point" },
      coordinates: { type: [Number] },
    },
  },
  { _id: false }
);

const bookingSchema = new Schema(
  {
    rideId: { type: Schema.Types.ObjectId, ref: "Ride", required: true },
    passengerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    driverId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    seats: { type: Number, required: true, default: 1 },
    pickup: stopSchema,
    // The ride's pickup point the passenger chose (Ride.pickupPoints[]._id).
    pickupPointId: { type: Schema.Types.ObjectId },
    drop: stopSchema,
    // Set when the passenger gets off at one of the ride's pins; unset for
    // the end of the route or a searched place.
    dropPointId: { type: Schema.Types.ObjectId },
    amount: { type: Number, required: true },
    serviceFee: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["pending", "confirmed", "rejected", "cancelled", "completed"],
      default: "pending",
    },
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment" },
    // When the booking was confirmed or rejected (right away for
    // auto-approved rides, otherwise when the driver decided).
    respondedAt: { type: Date },
    // Set when status becomes "cancelled": who cancelled and why.
    cancellation: cancellationSchema,
  },
  { timestamps: true }
);

bookingSchema.index({ rideId: 1 });
bookingSchema.index({ passengerId: 1 });

export default mongoose.model("Booking", bookingSchema);
