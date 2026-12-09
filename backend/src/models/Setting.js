import mongoose from "mongoose";

const { Schema } = mongoose;

// App-wide settings the admin can change without a deploy, one document per
// key (e.g. "pricing").
const settingSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    value: { type: Schema.Types.Mixed, default: {} },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default mongoose.model("Setting", settingSchema);
