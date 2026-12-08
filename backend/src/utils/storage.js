// Document photos must be the app's own Firebase Storage uploads. The
// server downloads some of them (the KYC selfie, for face match), so it
// must never accept an arbitrary address a client sends.
export const STORAGE_URL_PREFIX = "https://firebasestorage.googleapis.com/";

export const isStorageUrl = (v) => typeof v === "string" && v.startsWith(STORAGE_URL_PREFIX);
