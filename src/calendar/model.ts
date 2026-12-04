import type { DayEntry, Event, Subject, Topic } from "../../shared/types";
import { eventOccurrences, topicDates } from "../../shared/dates";

/** Row height of one date (px). Fixed so the grid can be virtualized and positioned by index. */
export const ROW_H = 52;
/** Sticky subject header height (px). */
export const HEAD_H = 44;

export interface TopicLayout {
  topic: Topic;
  /** Study dates (honors skip_weekdays and extra_skips). */
  dates: string[];
  /** date -> 1-based day number */
  dayIndex: Map<string, number>;
  /** Visual span: start_date .. last study day */
  first: string;
  last: string;
}

export interface EventMarker {
  event: Event;
  color: string;
  date: string;
}

export const entryKey = (topicId: number, date: string) => `${topicId}|${date}`;

export function buildLayouts(topics: Topic[]): Map<number, TopicLayout[]> {
  const bySubject = new Map<number, TopicLayout[]>();
  for (const topic of topics) {
    const dates = topicDates(topic);
    if (!dates.length) continue;
    const dayIndex = new Map<string, number>();
    dates.forEach((d, i) => dayIndex.set(d, i + 1));
    const l: TopicLayout = {
      topic, dates, dayIndex,
      first: topic.start_date < dates[0] ? topic.start_date : dates[0],
      last: dates[dates.length - 1],
    };
    const arr = bySubject.get(topic.subject_id);
    if (arr) arr.push(l); else bySubject.set(topic.subject_id, [l]);
  }
  for (const arr of bySubject.values()) arr.sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : 0));
  return bySubject;
}

export function buildEntryMap(entries: DayEntry[]): Map<string, DayEntry> {
  const m = new Map<string, DayEntry>();
  for (const e of entries) m.set(entryKey(e.topic_id, e.date), e);
  return m;
}

export function buildEventMap(events: Event[], subjects: Subject[], from: string, to: string): Map<string, EventMarker[]> {
  const colors = new Map(subjects.map((s) => [s.id, s.color]));
  const m = new Map<string, EventMarker[]>();
  for (const event of events) {
    const color = (event.subject_id != null && colors.get(event.subject_id)) || "#64748b";
    for (const date of eventOccurrences(event, from, to)) {
      const arr = m.get(date);
      const mk = { event, color, date };
      if (arr) arr.push(mk); else m.set(date, [mk]);
    }
  }
  for (const arr of m.values()) arr.sort((a, b) => (a.event.time ?? "99").localeCompare(b.event.time ?? "99"));
  return m;
}

/** Weekend / weekday helpers. */
export const isWeekend = (wd: number) => wd === 0 || wd === 6;

/** extra_skips the server keeps for a topic starting at `start` (same rule as worker finalize()). */
export function keptExtras(extra: string[] | undefined, start: string, skip: number[]): string[] {
  const s = new Set(skip);
  return (extra ?? []).filter((d) => d >= start && !s.has(weekdayOf(d)));
}

function weekdayOf(d: string) {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day)).getUTCDay();
}

/** Number of study days in [start, end] inclusive, excluding skipped weekdays and specific extra dates. */
export function countStudyDays(start: string, end: string, skip: number[], extra: string[] = []): number {
  if (end < start) return 0;
  const s = new Set(skip), x = new Set(extra);
  if (s.size >= 7) return 0;
  let n = 0;
  const a = new Date(`${start}T00:00:00Z`), b = new Date(`${end}T00:00:00Z`);
  for (const d = a; d <= b; d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    if (!s.has(d.getUTCDay()) && !x.has(iso)) n++;
  }
  return n;
}

/** First study date on/after `d` (null if every weekday is skipped). */
export function nextStudyDay(d: string, skip: number[], extra: string[] = []): string | null {
  const s = new Set(skip), x = new Set(extra);
  if (s.size >= 7) return null;
  const dt = new Date(`${d}T00:00:00Z`);
  for (let i = 0; i < 400; i++) {
    const iso = dt.toISOString().slice(0, 10);
    if (!s.has(dt.getUTCDay()) && !x.has(iso)) return iso;
    dt.setUTCDate(dt.getUTCDate() + 1);
  }
  return null;
}
