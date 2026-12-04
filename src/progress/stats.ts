/** Client-side progress math shared by the Subjects and Progress tabs. */
import type { DayEntry, Status, Topic } from "../../shared/types";
import { topicDates } from "../../shared/dates";
import { defaultEntry, entryKey, slotMinutes } from "../today/format";

export type EntryMap = Map<string, DayEntry>;

export const entryMap = (entries: DayEntry[]): EntryMap => new Map(entries.map((e) => [entryKey(e.topic_id, e.date), e]));
export const getEntry = (m: EntryMap, topic_id: number, date: string) => m.get(entryKey(topic_id, date)) ?? defaultEntry(topic_id, date);

/** done = 1, partial = ½, everything else 0. */
export const SCORE: Record<Status, number> = { done: 1, partial: 0.5, skipped: 0, pending: 0 };

/** A study day "counts" once it's in the past, or it's today and has been marked. */
export const isElapsed = (date: string, status: Status, today: string) => date < today || (date === today && status !== "pending");

export type Phase = "past" | "current" | "upcoming";

export interface TopicStat {
  topic: Topic;
  dates: string[];
  phase: Phase;
  done: number;
  partial: number;
  skipped: number;
  missed: number;        // elapsed days left pending
  elapsed: number;       // study days that count so far
  score: number;         // sum of SCORE over elapsed days
  remaining: number;     // study days from today on that aren't done yet
  minutes: number;       // logged minutes
  plannedMinutes: number;// slot length × elapsed days
}

export function topicStat(topic: Topic, m: EntryMap, today: string): TopicStat {
  const dates = topicDates(topic);
  const slot = slotMinutes(topic.start_time, topic.end_time);
  const s: TopicStat = {
    topic, dates, done: 0, partial: 0, skipped: 0, missed: 0, elapsed: 0, score: 0, remaining: 0, minutes: 0, plannedMinutes: 0,
    phase: !dates.length || dates[dates.length - 1] < today ? "past" : dates[0] > today ? "upcoming" : "current",
  };
  for (const d of dates) {
    const e = getEntry(m, topic.id, d);
    if (e.status === "done") s.done++;
    if (e.status === "partial") s.partial++;
    s.minutes += e.minutes || 0;
    if (isElapsed(d, e.status, today)) {
      s.elapsed++;
      s.score += SCORE[e.status];
      s.plannedMinutes += slot;
      if (e.status === "skipped") s.skipped++;
      if (e.status === "pending") s.missed++;
    }
    if (d >= today && e.status !== "done") s.remaining++;
  }
  return s;
}

export const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
