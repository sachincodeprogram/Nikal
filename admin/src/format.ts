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

export const formatInr = (n: number) => inr.format(n);
export const formatNum = (n: number) => num.format(n);
export const formatDateTime = (iso?: string) => (iso ? dateTime.format(new Date(iso)) : "—");
export const formatDate = (iso?: string) => (iso ? date.format(new Date(iso)) : "—");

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
