import mongoose from "mongoose";

const { Schema } = mongoose;

const messageSchema = new Schema(
  {
    bookingId: { type: Schema.Types.ObjectId, ref: "Booking", required: true },
    from: { type: Schema.Types.ObjectId, ref: "User", required: true },
    to: { type: Schema.Types.ObjectId, ref: "User", required: true },
    text: { type: String, required: true, maxlength: 2000 },
    // Set when the recipient opens the chat. Unset = unread (red dot).
    readAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

messageSchema.index({ bookingId: 1, createdAt: 1 });
messageSchema.index({ to: 1, readAt: 1 });

export default mongoose.model("Message", messageSchema);
