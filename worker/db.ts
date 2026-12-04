/** Row types, row -> JSON mappers and user-scoped loaders shared by routes, today.ts and cron.ts. */
import type { DayEntry, Event, Subject, Topic } from "../shared/types";
import { notFound } from "./validate";

export interface SubjectRow {
  id: number; user_id: number; name: string; color: string; position: number; archived: number;
  default_start: string | null; default_end: string | null;
}
export interface TopicRow {
  id: number; user_id: number; subject_id: number; title: string; start_date: string; days: number;
  skip_weekdays: string; start_time: string | null; end_time: string | null; default_note: string;
  extra_skips: string; end_date: string;
  /** From the subject join in TOPIC_SELECT. */
  s_start: string | null; s_end: string | null; s_name: string; s_archived: number;
}
export interface EntryRow {
  topic_id: number; date: string; status: DayEntry["status"]; goal: string; notes: string;
  minutes: number; started: number; carry: DayEntry["carry"];
}
export interface EventRow {
  id: number; user_id: number; subject_id: number | null; title: string; kind: Event["kind"]; date: string | null;
  weekday: number | null; time: string | null; prep_days: number; prep_note: string; until_date: string | null;
  done_occurrences: string | null; // GROUP_CONCAT of ticked event_checks (see EVENT_SELECT)
}

const splitList = (s: string) => (s ? s.split(",") : []);

export const toSubject = (r: SubjectRow): Subject => ({
  id: r.id, name: r.name, color: r.color, position: r.position, archived: !!r.archived,
  default_start: r.default_start ?? null, default_end: r.default_end ?? null,
});

/**
 * Topics joined with their subject's default slot. Always select topics through this (columns of `topics` are `t.*`),
 * so start_time/end_time come out effective: the topic's own time, else the subject default (time_inherited).
 */
export const TOPIC_SELECT = `SELECT t.*, s.default_start AS s_start, s.default_end AS s_end, s.name AS s_name, s.archived AS s_archived
  FROM topics t JOIN subjects s ON s.id = t.subject_id`;

export const toTopic = (r: TopicRow): Topic => {
  const inherited = !r.start_time && !!r.s_start;
  return {
    id: r.id, subject_id: r.subject_id, title: r.title, start_date: r.start_date, days: r.days,
    skip_weekdays: splitList(r.skip_weekdays).map(Number),
    start_time: inherited ? r.s_start : r.start_time, end_time: inherited ? r.s_end : r.end_time,
    time_inherited: inherited,
    default_note: r.default_note, end_date: r.end_date, extra_skips: splitList(r.extra_skips),
  };
};

export const toEntry = (r: EntryRow): DayEntry => ({
  topic_id: r.topic_id, date: r.date, status: r.status, goal: r.goal, notes: r.notes,
  minutes: r.minutes, started: !!r.started, carry: r.carry,
});

export const toEvent = (r: EventRow): Event => ({
  id: r.id, subject_id: r.subject_id, title: r.title, kind: r.kind, date: r.date, weekday: r.weekday,
  time: r.time, prep_days: r.prep_days, prep_note: r.prep_note, until_date: r.until_date,
  done_occurrences: r.done_occurrences ? r.done_occurrences.split(",").sort() : [],
});

/** Events with their ticked prep occurrences folded in as a comma list. */
const EVENT_SELECT = `SELECT e.*, (SELECT GROUP_CONCAT(c.occurrence) FROM event_checks c WHERE c.event_id = e.id AND c.done = 1) AS done_occurrences
  FROM events e`;

/** A missing day_entries row means a default pending entry. */
export const defaultEntry = (topic_id: number, date: string): DayEntry => ({
  topic_id, date, status: "pending", goal: "", notes: "", minutes: 0, started: false, carry: "open",
});

export async function listSubjects(db: D1Database, userId: number): Promise<Subject[]> {
  const { results } = await db.prepare("SELECT * FROM subjects WHERE user_id = ? ORDER BY position, id").bind(userId).all<SubjectRow>();
  return results.map(toSubject);
}

/** Topics of the user, optionally only those whose [start_date, end_date] intersects [from, to]. */
export async function listTopics(db: D1Database, userId: number, range?: { from: string; to: string } | null): Promise<Topic[]> {
  const stmt = range
    ? db.prepare(`${TOPIC_SELECT} WHERE t.user_id = ? AND t.start_date <= ? AND t.end_date >= ? ORDER BY t.start_date, t.id`).bind(userId, range.to, range.from)
    : db.prepare(`${TOPIC_SELECT} WHERE t.user_id = ? ORDER BY t.start_date, t.id`).bind(userId);
  return (await stmt.all<TopicRow>()).results.map(toTopic);
}

/** Entries of the user's topics, optionally limited to a date range. */
export async function listEntries(db: D1Database, userId: number, range?: { from: string; to: string } | null): Promise<DayEntry[]> {
  const base = "SELECT e.* FROM day_entries e JOIN topics t ON t.id = e.topic_id WHERE t.user_id = ?";
  const stmt = range
    ? db.prepare(`${base} AND e.date BETWEEN ? AND ? ORDER BY e.date, e.topic_id`).bind(userId, range.from, range.to)
    : db.prepare(`${base} ORDER BY e.date, e.topic_id`).bind(userId);
  return (await stmt.all<EntryRow>()).results.map(toEntry);
}

export async function listEvents(db: D1Database, userId: number): Promise<Event[]> {
  const { results } = await db.prepare(`${EVENT_SELECT} WHERE e.user_id = ? ORDER BY e.id`).bind(userId).all<EventRow>();
  return results.map(toEvent);
}

/** Ownership-checked loaders: 404 unless the row belongs to the user. */
export async function getSubject(db: D1Database, userId: number, id: number): Promise<Subject> {
  const r = await db.prepare("SELECT * FROM subjects WHERE id = ? AND user_id = ?").bind(id, userId).first<SubjectRow>();
  return r ? toSubject(r) : notFound("Subject");
}

export async function getTopic(db: D1Database, userId: number, id: number): Promise<Topic> {
  const r = await db.prepare(`${TOPIC_SELECT} WHERE t.id = ? AND t.user_id = ?`).bind(id, userId).first<TopicRow>();
  return r ? toTopic(r) : notFound("Topic");
}

export async function getEvent(db: D1Database, userId: number, id: number): Promise<Event> {
  const r = await db.prepare(`${EVENT_SELECT} WHERE e.id = ? AND e.user_id = ?`).bind(id, userId).first<EventRow>();
  return r ? toEvent(r) : notFound("Event");
}
