// Preset reasons shown in the reject / block dialogs. The user sees the one
// picked, in the app and in a push notification.

export const KYC_REASONS = [
  // The app asks for a masked Aadhaar (last 4 digits only) and promises to
  // keep only the last 4 — a photo with the full number breaks that promise.
  "Masked Aadhaar lagao — photo me poora Aadhaar number dikh raha hai",
  "Photo saaf nahi hai",
  "Selfie document ki photo se match nahi hui",
  "Document par naam profile ke naam se alag hai",
  "Document fake ya invalid hai",
];

export const VEHICLE_REASONS = [
  "RC ya insurance ki photo saaf nahi hai",
  "Insurance expire ho chuka hai",
  "RC par number plate gaadi se match nahi karta",
  "Document fake ya invalid hai",
];

export const LICENCE_REASONS = [
  "Licence ki photo saaf nahi hai",
  "Licence expire ho chuka hai",
  "Licence par naam profile ke naam se alag hai",
  "Document fake ya invalid hai",
];

export const BLOCK_REASONS = [
  "Fake ya galat documents",
  "Riders ke saath bura bartaav (reports)",
  "Fraud ya payment se judi gadbad",
  "Spam ya fake account",
];

export const VERIFIED_VIA: Record<string, string> = {
  manual: "Admin ne verify kiya",
  digilocker: "DigiLocker se",
  cashfree_dl: "DL + selfie se auto-verified",
};
