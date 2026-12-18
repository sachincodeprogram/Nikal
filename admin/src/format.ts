const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-IN");
const dateTime = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});
const date = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const time = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export const formatInr = (n: number) => inr.format(n);
export const formatNum = (n: number) => num.format(n);
export const formatDateTime = (iso?: string) => (iso ? dateTime.format(new Date(iso)) : "—");
export const formatDate = (iso?: string) => (iso ? date.format(new Date(iso)) : "—");
export const formatTime = (iso?: string) => (iso ? time.format(new Date(iso)) : "");
// "18 Dec 2026, 3:15 pm": the full moment, year included.
export const formatFull = (iso?: string | null) => (iso ? `${date.format(new Date(iso))}, ${time.format(new Date(iso))}` : "—");

// How recently a user used the app, for the "last active" columns.
export function lastSeen(iso?: string | null) {
  if (!iso) return { label: "—", tone: "none" as const };
  const mins = (Date.now() - new Date(iso).getTime()) / 60000;
  if (mins < 15) return { label: "Abhi online", tone: "live" as const };
  if (mins < 24 * 60) return { label: timeAgo(iso), tone: "recent" as const };
  return { label: timeAgo(iso), tone: mins < 7 * 24 * 60 ? ("recent" as const) : ("old" as const) };
}

// "Android 14 · Pixel 7 · v1.0.0 (10)" from what the app reported.
export function deviceLabel(d?: { platform?: string; osVersion?: string; model?: string; appVersion?: string; appBuild?: string }) {
  if (!d) return "";
  const os = d.platform ? `${d.platform === "ios" ? "iOS" : d.platform === "android" ? "Android" : d.platform}${d.osVersion ? " " + androidName(d) : ""}` : "";
  const app = d.appVersion ? `v${d.appVersion}${d.appBuild ? ` (${d.appBuild})` : ""}` : "";
  return [os, d.model, app].filter(Boolean).join(" · ");
}

// Android reports its API level (34); people know the version (14).
const ANDROID_API: Record<string, string> = { "36": "16", "35": "15", "34": "14", "33": "13", "32": "12L", "31": "12", "30": "11", "29": "10", "28": "9", "27": "8.1", "26": "8", "25": "7.1", "24": "7" };
function androidName(d: { platform?: string; osVersion?: string }) {
  return d.platform === "android" ? ANDROID_API[d.osVersion ?? ""] ?? `API ${d.osVersion}` : d.osVersion ?? "";
}

export function timeAgo(iso?: string) {
  if (!iso) return "—";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "abhi";
  if (mins < 60) return `${mins} min pehle`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} ghante pehle`;
  return `${Math.round(hours / 24)} din pehle`;
}

export const contact = (p?: { phone?: string; email?: string } | null) => p?.phone ?? p?.email ?? "";

export const DOC_LABELS: Record<string, string> = {
  aadhaar: "Aadhaar",
  driving_license: "Driving Licence",
  passport: "Passport",
  voter_id: "Voter ID",
};
