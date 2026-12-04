/** Small formatting helpers shared by the Today / Subjects / Deadlines / Progress / Settings tabs. */
import type { DayEntry, Status } from "../../shared/types";
import { diffDays, parse, time12, toMinutes } from "../../shared/dates";

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const f = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...opts });
const fLong = f({ weekday: "long", day: "numeric", month: "long" });
const fDayMonthLong = f({ day: "numeric", month: "long" });
const fShort = f({ weekday: "short", day: "numeric", month: "short" });
const fDayMonth = f({ day: "numeric", month: "short" });
const fFull = f({ weekday: "short", day: "numeric", month: "short", year: "numeric" });
const fMonth = f({ month: "short" });

export const isDate = (s: string | undefined | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** "Wednesday, 3 December" */
export const longDate = (d: string) => fLong.format(parse(d)).replace(/^(\w+) /, "$1, ");
/** "3 December" */
export const dayMonthLong = (d: string) => fDayMonthLong.format(parse(d));
/** "Wed 3 Dec" */
export const shortDate = (d: string) => fShort.format(parse(d)).replace(",", "");
/** "3 Dec" */
export const dayMonth = (d: string) => fDayMonth.format(parse(d));
/** "Wed 3 Dec 2026" */
export const fullDate = (d: string) => fFull.format(parse(d)).replace(",", "");
/** "Dec" */
export const monthShort = (d: string) => fMonth.format(parse(d));

/** "3 Dec – 10 Dec" (same day collapses). */
export const dateSpan = (a: string, b: string) => (a === b ? dayMonth(a) : `${dayMonth(a)} – ${dayMonth(b)}`);

/** Relative day label: today / tomorrow / yesterday / in 3 days / 3 days ago. */
export function relDay(d: string, today: string): string {
  const n = diffDays(d, today);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}
/** Capitalised relDay: Today / Tomorrow / In 3 days … */
export const relDayCap = (d: string, today: string) => { const r = relDay(d, today); return r.charAt(0).toUpperCase() + r.slice(1); };

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "6:00 – 8:00 PM" (drops a repeated AM/PM). */
export function timeRange(start: string | null, end: string | null): string {
  if (!start) return "";
  const s = time12(start);
  if (!end) return s;
  const e = time12(end);
  return s.slice(-2) === e.slice(-2) ? `${s.slice(0, -3)} – ${e}` : `${s} – ${e}`;
}

/** Slot length in minutes ("18:00"–"20:00" → 120). 0 when no slot. */
export function slotMinutes(start: string | null, end: string | null): number {
  if (!start || !end) return 0;
  const m = toMinutes(end) - toMinutes(start);
  return m > 0 ? m : m + 1440;
}

export function fmtMinutes(m: number): string {
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
}

export const STATUS_META: Record<Status, { label: string; tone: "success" | "accent" | "neutral" }> = {
  done: { label: "Done", tone: "success" },
  partial: { label: "Partial", tone: "accent" },
  skipped: { label: "Skipped", tone: "neutral" },
  pending: { label: "Pending", tone: "neutral" },
};

export function defaultEntry(topic_id: number, date: string): DayEntry {
  return { topic_id, date, status: "pending", goal: "", notes: "", minutes: 0, started: false, carry: "open" };
}

export const entryKey = (topic_id: number, date: string) => `${topic_id}|${date}`;
