import mongoose from "mongoose";

const { Schema } = mongoose;

const userSchema = new Schema(
  {
    // A user has a phone (Phone-OTP login), an email (Google login), or both —
    // sparse indexes so two Google-only users (no phone) or two phone-only
    // users (no email) don't collide on the missing field.
    phone: { type: String, unique: true, sparse: true, trim: true },
    email: { type: String, unique: true, sparse: true, trim: true, lowercase: true },
    name: { type: String, required: true, trim: true },
    photo: { type: String },
    bio: { type: String },
    gender: { type: String, enum: ["male", "female", "other"] },
    isVerified: { type: Boolean, default: false },
    banned: { type: Boolean, default: false },
    // Why and when an admin blocked this account, and which admin did it.
    banReason: { type: String },
    bannedAt: { type: Date },
    bannedBy: { type: Schema.Types.ObjectId, ref: "User" },
    avgRating: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
    fcmToken: { type: String },
    role: { type: String, enum: ["passenger", "driver"], default: "passenger" },
    isAdmin: { type: Boolean, default: false },
    blocked: [{ type: Schema.Types.ObjectId, ref: "User" }],
    // KYC identity check — `isVerified` above now only flips to true once
    // either DigiLocker confirms the user's identity automatically, or an
    // admin approves a manually-submitted document.
    kyc: {
      docType: { type: String, enum: ["aadhaar", "driving_license", "passport", "voter_id"] },
      docNumber: { type: String, trim: true },
      docPhoto: { type: String },
      docPhotoBack: { type: String },
      status: {
        type: String,
        enum: ["unsubmitted", "pending", "verified", "rejected"],
        default: "unsubmitted",
      },
      rejectionReason: { type: String },
      submittedAt: { type: Date },
      // Set while a DigiLocker consent flow is in progress, so the
      // server-side confirmation step knows which Setu request to check.
      digilockerRequestId: { type: String },
      // Instant Driving Licence check (Cashfree): the live selfie matched
      // against the licence photo, the name on the government record, and
      // how many paid attempts the user has used.
      selfie: { type: String },
      // When the KYC was approved or rejected (by an admin or automatically).
      reviewedAt: { type: Date },
      verifiedVia: { type: String, enum: ["manual", "digilocker", "cashfree_dl"] },
      verifiedName: { type: String },
      autoAttempts: { type: Number, default: 0 },
    },
    // A driver's licence, reviewed by an admin. Not needed when the KYC
    // itself was done with a driving licence (see hasVerifiedDrivingLicence).
    drivingLicence: {
      number: { type: String, trim: true, uppercase: true },
      photo: { type: String },
      photoBack: { type: String },
      status: {
        type: String,
        enum: ["unsubmitted", "pending", "verified", "rejected"],
        default: "unsubmitted",
      },
      rejectionReason: { type: String },
      submittedAt: { type: Date },
      reviewedAt: { type: Date },
    },
    // Seen by admins only: when the user last signed in and last used the
    // app, and the phone/app they used (see middleware/activity.js).
    lastLoginAt: { type: Date },
    lastActiveAt: { type: Date },
    device: {
      platform: { type: String },
      osVersion: { type: String },
      model: { type: String },
      appVersion: { type: String },
      appBuild: { type: String },
    },
  },
  { timestamps: true }
);

export function hasVerifiedDrivingLicence(user) {
  return (
    user.drivingLicence?.status === "verified" ||
    (user.kyc?.status === "verified" && user.kyc?.docType === "driving_license")
  );
}

export default mongoose.model("User", userSchema);
