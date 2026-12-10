import { User } from "./types";

// Same rule as the server (backend/src/services/verification.js): KYC is
// complete only when both steps are done.
//   Step 1: mobile number verified by OTP (`phone` is only set from one)
//   Step 2: ID verified
// Passengers need complete KYC to book; drivers need it (plus a verified
// licence and vehicle) to publish.
export function kycSteps(u: Pick<User, "phone" | "kyc">) {
  const phone = Boolean(u.phone);
  const identity = u.kyc?.status === "verified";
  return { phone, identity, done: Number(phone) + Number(identity), complete: phone && identity };
}
