/** Date helpers on "YYYY-MM-DD" strings (timezone-free calendar math, UTC-based internally). */

export function parse(d: string): Date {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

export function fmt(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

export function addDays(d: string, n: number): string {
  const dt = parse(d);
  dt.setUTCDate(dt.getUTCDate() + n);
  return fmt(dt);
}

export function weekday(d: string): number {
  return parse(d).getUTCDay();
}

export function diffDays(a: string, b: string): number {
  return Math.round((parse(a).getTime() - parse(b).getTime()) / 86400000);
}

/** Every date from a to b inclusive. */
export function range(a: string, b: string): string[] {
  const out: string[] = [];
  for (let d = a; d <= b; d = addDays(d, 1)) out.push(d);
  return out;
}

type TopicSpan = { start_date: string; days: number; skip_weekdays: number[]; extra_skips?: string[] };

/** The study days of a topic: `days` dates from start_date, skipping skip_weekdays and extra_skips (auto-shifted dates). */
export function topicDates(t: TopicSpan): string[] {
  const out: string[] = [];
  const skip = new Set(t.skip_weekdays);
  const extra = new Set(t.extra_skips ?? []);
  if (skip.size >= 7 || t.days < 1) return out;
  let d = t.start_date;
  while (out.length < t.days) {
    if (!skip.has(weekday(d)) && !extra.has(d)) out.push(d);
    d = addDays(d, 1);
  }
  return out;
}

export function topicEndDate(t: TopicSpan): string {
  const ds = topicDates(t);
  return ds.length ? ds[ds.length - 1] : t.start_date;
}

/** Today's date and current "HH:MM" in an IANA timezone. */
export function nowIn(tz: string, at: Date = new Date()): { date: string; time: string; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(at);
  const g = (t: string) => parts.find((p) => p.type === t)!.value;
  const time = `${g("hour")}:${g("minute")}`;
  return { date: `${g("year")}-${g("month")}-${g("day")}`, time, minutes: toMinutes(time) };
}

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function fromMinutes(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** "18:00" -> "6:00 PM" */
export function time12(hhmm: string | null): string {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Event occurrences between a and b inclusive. */
export function eventOccurrences(
  e: { kind: "deadline" | "weekly"; date: string | null; weekday: number | null; until_date: string | null },
  a: string, b: string,
): string[] {
  if (e.kind === "deadline") return e.date && e.date >= a && e.date <= b ? [e.date] : [];
  if (e.weekday == null) return [];
  const out: string[] = [];
  let d = addDays(a, (e.weekday - weekday(a) + 7) % 7);
  for (; d <= b; d = addDays(d, 7)) {
    if (e.until_date && d > e.until_date) break;
    out.push(d);
  }
  return out;
}

/** Compact slot label: "7–8 AM", "6:30–8 PM", "11 AM–1 PM". */
export function slotShort(a: string | null, b: string | null): string {
  if (!a) return "";
  const part = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    return { txt: `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, "0")}` : ""}`, ap: h < 12 ? "AM" : "PM" };
  };
  const x = part(a);
  if (!b) return `${x.txt} ${x.ap}`;
  const y = part(b);
  return x.ap === y.ap ? `${x.txt}–${y.txt} ${y.ap}` : `${x.txt} ${x.ap}–${y.txt} ${y.ap}`;
}
