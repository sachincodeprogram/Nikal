// Calendar-day helpers that work in the phone's local time zone. Never use
// toISOString() for a day key: it is UTC, and in India (UTC+5:30) local
// midnight falls on the previous UTC day.

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "YYYY-MM-DD" for the local calendar day of d.
export function toDateKey(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayKey() {
  return toDateKey(new Date());
}

// Local Date for a day key at hour:minute.
export function departureFor(dateKey: string, hour: number, minute: number) {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(y, m - 1, d, hour, minute, 0, 0);
}

export type DateChoice = { key: string; label: string; sub: string };

// The next `count` days, starting today: "Today", "Tomorrow", "Fri 12"…
export function dateChoices(count: number): DateChoice[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(today);
    d.setDate(d.getDate() + i);
    const label = i === 0 ? "Today" : i === 1 ? "Tomorrow" : `${DAY_LABELS[d.getDay()]} ${d.getDate()}`;
    return { key: toDateKey(d), label, sub: `${d.getDate()} ${MONTH_LABELS[d.getMonth()]}` };
  });
}
