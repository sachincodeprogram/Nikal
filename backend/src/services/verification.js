// KYC on Nikal has two steps, and is complete only when both are done:
//   1. "phone":    mobile number verified by OTP. `user.phone` is only ever
//                  written from a Firebase phone-auth token (phone login, or
//                  POST /users/me/phone), so having one means it was verified.
//   2. "identity": ID verified (DigiLocker, instant DL check, or an admin).
//
// Passengers need complete KYC to search and book; drivers need complete KYC (plus a
// verified driving licence and vehicle, checked separately) to publish.
// The API and the app use the same rule, so nobody is told they can go
// ahead and then refused.

export function hasVerifiedPhone(user) {
  return Boolean(user?.phone);
}

export function hasVerifiedIdentity(user) {
  return user?.kyc?.status === "verified";
}

export function missingKycSteps(user) {
  const missing = [];
  if (!hasVerifiedPhone(user)) missing.push("phone");
  if (!hasVerifiedIdentity(user)) missing.push("identity");
  return missing;
}

export function isKycComplete(user) {
  return missingKycSteps(user).length === 0;
}

const LABELS = { phone: "mobile number OTP verification", identity: "ID verification" };

export function kycMessage(missing, action) {
  const list = missing.map((m) => LABELS[m]).join(" and ");
  return `For everyone's safety, please complete your KYC (${list}) before you ${action}.`;
}

// The 403 body the app recognises (code + missing) to show its KYC prompt.
export function kycRequired(res, missing, action) {
  return res.status(403).json({ code: "KYC_REQUIRED", missing, message: kycMessage(missing, action) });
}
