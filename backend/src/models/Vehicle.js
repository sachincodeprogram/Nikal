import mongoose from "mongoose";

const { Schema } = mongoose;

const vehicleSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: ["CAR", "BIKE"], required: true },
    make: { type: String, required: true },
    model: { type: String, required: true },
    color: { type: String },
    plateNo: { type: String, required: true, unique: true, uppercase: true, trim: true },
    seats: { type: Number, required: true },
    photo: { type: String },
    // Set only by an admin, after checking the documents below.
    verified: { type: Boolean, default: false },
    rcPhoto: { type: String },
    insurancePhoto: { type: String },
    // A live selfie of the driver with the vehicle, number plate readable,
    // so an admin can tell the vehicle really is theirs.
    plateSelfie: { type: String },
    docsStatus: {
      type: String,
      enum: ["unsubmitted", "pending", "verified", "rejected"],
      default: "unsubmitted",
    },
    rejectionReason: { type: String },
  },
  { timestamps: true }
);

export default mongoose.model("Vehicle", vehicleSchema);
