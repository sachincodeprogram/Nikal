import mongoose from "mongoose";
import { cancellationSchema } from "./cancellation.js";

const { Schema } = mongoose;

const pointSchema = new Schema(
  {
    type: { type: String, enum: ["Point"], default: "Point" },
    coordinates: { type: [Number], required: true },
  },
  { _id: false }
);

const placeSchema = new Schema(
  {
    name: { type: String, required: true },
    loc: { type: pointSchema, required: true },
  },
  { _id: false }
);

const waypointSchema = new Schema(
  {
    name: { type: String },
    loc: { type: pointSchema },
  },
  { _id: false }
);

// A meeting point the driver commits to on the map when publishing, so a
// passenger picks one up front instead of calling the driver on the road to
// ask where to meet. offsetMin is minutes after departureAt, so the same
// points work for every date a ride is published on.
// The pins are stops: a passenger can get on or off at any of them. The
// route is fetched through them, so a long trip (Delhi → Rishikesh via
// Shamli, Muzaffarnagar, Roorkee) can have a stop in every city.
export const MAX_PICKUP_POINTS = 8;
export const MAX_PICKUP_OFFSET_MIN = 12 * 60;
export const WAIT_MIN_CHOICES = [2, 3, 5, 10];

const pickupPointSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  note: { type: String, trim: true, maxlength: 120 },
  loc: { type: pointSchema, required: true },
  offsetMin: { type: Number, default: 0, min: 0, max: MAX_PICKUP_OFFSET_MIN },
});

const rideSchema = new Schema(
  {
    driverId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    vehicleId: { type: Schema.Types.ObjectId, ref: "Vehicle", required: true },
    from: { type: placeSchema, required: true },
    to: { type: placeSchema, required: true },
    routePolyline: { type: String },
    distanceKm: { type: Number }, // route length when published
    waypoints: [waypointSchema],
    pickupPoints: [pickupPointSchema],
    // How long the driver waits at a pickup point. Shown to passengers up
    // front, so nobody has to call to ask "ruk jao".
    waitMin: { type: Number, enum: WAIT_MIN_CHOICES, default: 3 },
    departureAt: { type: Date, required: true },
    seatsTotal: { type: Number, required: true },
    seatsLeft: { type: Number, required: true },
    pricePerSeat: { type: Number, required: true },
    // Price changes made by the Nikal team (admin panel), newest last.
    priceEdits: [
      {
        _id: false,
        from: Number,
        to: Number,
        note: String,
        by: { type: Schema.Types.ObjectId, ref: "User" },
        at: { type: Date, default: Date.now },
      },
    ],
    approval: { type: String, enum: ["auto", "manual"], default: "auto" },
    prefs: {
      smoking: { type: Boolean, default: false },
      pets: { type: Boolean, default: false },
      music: { type: Boolean, default: false },
      womenOnly: { type: Boolean, default: false },
    },
    status: {
      type: String,
      enum: ["active", "full", "started", "completed", "cancelled", "expired"],
      default: "active",
    },
    // Closed by the expiry sweep (services/rideExpiry.js), not by the driver.
    closedAutomatically: { type: Boolean, default: false },
    // Set when the driver cancels the ride.
    cancellation: cancellationSchema,
  },
  { timestamps: true }
);

rideSchema.index({ "from.loc": "2dsphere" });
rideSchema.index({ "to.loc": "2dsphere" });
rideSchema.index({ departureAt: 1 });

export default mongoose.model("Ride", rideSchema);
