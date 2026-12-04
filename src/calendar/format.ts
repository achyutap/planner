/** Display helpers for "YYYY-MM-DD" dates (always formatted in UTC so the calendar date never shifts). */
import { parse, time12 } from "../../shared/dates";

const cache = new Map<string, Intl.DateTimeFormat>();
function f(opts: Intl.DateTimeFormatOptions) {
  const k = JSON.stringify(opts);
  let x = cache.get(k);
  if (!x) cache.set(k, (x = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...opts })));
  return x;
}

/** "Fri, 19 Dec" */
export const fmtShort = (d: string) => f({ weekday: "short", day: "numeric", month: "short" }).format(parse(d));
/** "Fri, 19 Dec 2026" */
export const fmtLong = (d: string) => f({ weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(parse(d));
/** "December 2026" */
export const fmtMonth = (d: string) => f({ month: "long", year: "numeric" }).format(parse(d));
/** "Dec" */
export const fmtMonthShort = (d: string) => f({ month: "short" }).format(parse(d));

export const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const WEEKDAY_LETTER = ["S", "M", "T", "W", "T", "F", "S"];

/** "6:00 PM – 8:00 PM", "from 6:00 PM", or "" */
export function slotLabel(start: string | null, end: string | null): string {
  if (start && end) return `${time12(start)} – ${time12(end)}`;
  if (start) return `from ${time12(start)}`;
  if (end) return `until ${time12(end)}`;
  return "";
}

/** Compact slot for tight cells: "6–8 PM", "6:30–8 PM", "11 AM–1 PM". */
export function slotCompact(start: string | null, end: string | null): string {
  const part = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    return { s: `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, "0")}` : ""}`, ap: h < 12 ? "AM" : "PM" };
  };
  if (start && end) {
    const a = part(start), b = part(end);
    return a.ap === b.ap ? `${a.s}–${b.s} ${b.ap}` : `${a.s} ${a.ap}–${b.s} ${b.ap}`;
  }
  if (start) { const a = part(start); return `${a.s} ${a.ap}`; }
  return "";
}

/** Hex color with alpha, e.g. alpha("#6366f1", 0.15). */
export function alpha(hex: string, a: number): string {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** "Mon 8 Dec" (no comma — used in compact summaries). */
export const fmtDay = (d: string) => f({ weekday: "short", day: "numeric", month: "short" }).format(parse(d)).replace(",", "");

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Sun", "Sat & Sun", "Mon, Wed & Fri" for a list of weekdays. */
export function weekdayList(ws: number[]): string {
  const names = [...ws].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((w) => WEEKDAY_SHORT[w]);
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
}

/** Mix a color into transparent (tint) — uses CSS color-mix so it follows the theme. */
export const tint = (c: string, pct: number) => `color-mix(in srgb, ${c} ${pct}%, transparent)`;
