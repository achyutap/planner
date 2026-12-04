/** Topic validation, overlap rule and auto-shift. */
import { addDays, time12, toMinutes, topicDates, topicEndDate, weekday } from "../shared/dates";
import type { Topic, TopicInput } from "../shared/types";
import { TOPIC_SELECT, type TopicRow, getSubject, toTopic } from "./db";
import { HttpError, bad, date, int, isDate, nullable, str, time } from "./validate";

/**
 * Validates a full TopicInput. For PATCH pass the existing topic as `base`; the body's fields override it.
 * Also checks that subject_id belongs to the user.
 */
export async function validateTopicInput(db: D1Database, userId: number, body: Record<string, unknown>, base?: Topic): Promise<TopicInput> {
  // An inherited slot isn't the topic's own time: keep it null unless the body sets a time.
  const own = base?.time_inherited ? { ...base, start_time: null, end_time: null } : base;
  const v = { ...own, ...body };
  if (v.subject_id === undefined) bad("subject_id is required");
  const subject_id = int(v.subject_id, "subject_id", 1, Number.MAX_SAFE_INTEGER);
  if (!base || subject_id !== base.subject_id) await getSubject(db, userId, subject_id);
  const input = parseTopicFields(v);
  return { ...input, subject_id };
}

/** Validates everything except subject ownership (shared with import). */
export function parseTopicFields(v: Record<string, unknown>): Omit<TopicInput, "subject_id"> {
  const skip = v.skip_weekdays ?? [];
  if (!Array.isArray(skip) || !skip.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) bad("skip_weekdays must be a list of weekdays 0-6");
  const skip_weekdays = [...new Set(skip as number[])].sort();
  if (skip_weekdays.length >= 7) bad("At least one weekday must be a study day");
  const start_time = nullable(v.start_time, (x) => time(x, "start_time"));
  const end_time = nullable(v.end_time, (x) => time(x, "end_time"));
  if (end_time && !start_time) bad("Set a start time before setting an end time");
  if (start_time && end_time && end_time <= start_time) bad("end_time must be after start_time");
  return {
    title: str(v.title, "title", 1, 120),
    start_date: date(v.start_date, "start_date"),
    days: int(v.days, "days", 1, 366),
    skip_weekdays,
    start_time,
    end_time,
    default_note: v.default_note === undefined ? "" : str(v.default_note, "default_note", 0, 500),
  };
}

/**
 * Computes end_date and drops extra_skips that no longer matter (before start or after the last study day,
 * or on an already-skipped weekday), so the stored list stays small.
 */
export function finalize<T extends TopicInput>(input: T, extraSkips: string[]): T & Pick<Topic, "extra_skips" | "end_date"> {
  const skip = new Set(input.skip_weekdays);
  let extra = [...new Set(extraSkips)].filter((d) => isDate(d) && d >= input.start_date && !skip.has(weekday(d))).sort();
  const end_date = topicEndDate({ ...input, extra_skips: extra });
  extra = extra.filter((d) => d <= end_date);
  return { ...input, extra_skips: extra, end_date };
}

/** Another topic of the same subject whose [start_date, end_date] intersects the given range. */
async function findConflict(db: D1Database, userId: number, t: { subject_id: number; start_date: string; end_date: string }, excludeId = 0): Promise<Topic | null> {
  const r = await db.prepare(
    `${TOPIC_SELECT} WHERE t.user_id = ? AND t.subject_id = ? AND t.id != ? AND t.start_date <= ? AND t.end_date >= ? ORDER BY t.start_date LIMIT 1`,
  ).bind(userId, t.subject_id, excludeId, t.end_date, t.start_date).first<TopicRow>();
  return r ? toTopic(r) : null;
}

export async function assertNoConflict(db: D1Database, userId: number, t: { subject_id: number; start_date: string; end_date: string }, excludeId = 0): Promise<void> {
  const conflict = await findConflict(db, userId, t, excludeId);
  if (conflict) throw new HttpError(409, `Overlaps with "${conflict.title}"`, { conflict });
}

/** Column values for INSERT/UPDATE, in TOPIC_COLS order. Inherited (subject default) times are stored as null. */
export const TOPIC_COLS = "subject_id, title, start_date, days, skip_weekdays, start_time, end_time, default_note, extra_skips, end_date";
type StoredTopic = Omit<Topic, "id" | "time_inherited"> & { time_inherited?: boolean };
export const topicValues = (t: StoredTopic) => [
  t.subject_id, t.title, t.start_date, t.days, t.skip_weekdays.join(","),
  t.time_inherited ? null : t.start_time, t.time_inherited ? null : t.end_time,
  t.default_note, t.extra_skips.join(","), t.end_date,
];

// ───────────────────────────── time clashes (across subjects) ─────────────────────────────

/** A topic as it would be scheduled: effective time slot (own or subject default) + study-day fields. */
export type Scheduled = Pick<Topic, "subject_id" | "title" | "start_date" | "end_date" | "days" | "skip_weekdays" | "extra_skips" | "start_time" | "end_time"> & { id?: number };

/** [start, end) in minutes. A slot without an end counts as one hour. */
function slot(start: string, end: string | null): [number, number] {
  const a = toMinutes(start);
  return [a, end ? toMinutes(end) : a + 60];
}

/** Fills in the subject's default slot when the topic has no time of its own. */
export async function withEffectiveTime<T extends { subject_id: number; start_time: string | null; end_time: string | null }>(
  db: D1Database, userId: number, t: T,
): Promise<T> {
  if (t.start_time) return t;
  const s = await db.prepare("SELECT default_start, default_end FROM subjects WHERE id = ? AND user_id = ?")
    .bind(t.subject_id, userId).first<{ default_start: string | null; default_end: string | null }>();
  return s?.default_start ? { ...t, start_time: s.default_start, end_time: s.default_end } : t;
}

const fmtDay = (d: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`)).replace(",", "");
const fmtSlot = (a: string, b: string | null) => (b ? `${time12(a)}–${time12(b)}` : time12(a));

/**
 * RULE: two topics (of any subjects) may not have overlapping time slots on a shared study day.
 * Only days from `fromDate` (the user's today) on are checked, so old history never blocks an edit.
 * Topics of archived subjects and topics without a time are ignored. `candidates` are excluded from "others".
 * Throws 409 describing the first clash found.
 */
export async function assertNoTimeClash(db: D1Database, userId: number, candidates: Scheduled[], fromDate: string): Promise<void> {
  const exclude = candidates.map((c) => c.id ?? 0);
  for (const c of candidates) {
    if (!c.start_time || c.end_date < fromDate) continue;
    const [a0, a1] = slot(c.start_time, c.end_time);
    const { results } = await db.prepare(
      `${TOPIC_SELECT} WHERE t.user_id = ? AND s.archived = 0 AND t.start_date <= ? AND t.end_date >= ?
         AND t.id NOT IN (${exclude.map(() => "?").join(",")}) ORDER BY t.start_date`,
    ).bind(userId, c.end_date, c.start_date > fromDate ? c.start_date : fromDate, ...exclude).all<TopicRow>();
    let mine: Set<string> | null = null;
    for (const row of results) {
      const o = toTopic(row);
      if (!o.start_time) continue;
      const [b0, b1] = slot(o.start_time, o.end_time);
      if (!(a0 < b1 && b0 < a1)) continue;
      mine ??= new Set(topicDates(c).filter((d) => d >= fromDate));
      const day = topicDates(o).find((d) => d >= fromDate && mine!.has(d));
      if (!day) continue;
      throw new HttpError(409,
        `Time clash with "${o.title}" (${row.s_name}, ${fmtSlot(o.start_time, o.end_time)}) on ${fmtDay(day)}. Pick a different time.`,
        { conflict: o, date: day });
    }
  }
}

// ───────────────────────────── auto-shift ─────────────────────────────

/** Dates >= `from` that could be study days of `t` (not a skipped weekday, not an extra skip), in order. */
function* eligibleDates(t: Topic, from: string): Generator<string> {
  const skip = new Set(t.skip_weekdays);
  const extra = new Set(t.extra_skips);
  for (let d = from, guard = 0; guard < 5000; d = addDays(d, 1), guard++) {
    if (!skip.has(weekday(d)) && !extra.has(d)) yield d;
  }
}

function take(gen: Generator<string>, n: number): string[] {
  const out: string[] = [];
  for (const d of gen) {
    if (out.length >= n) break;
    out.push(d);
  }
  return out;
}

interface ShiftResult { topic: Topic; moves: [from: string, to: string][] }

/**
 * Moves the study days of `t` from the first study day >= `from` onward `by` study days later, keeping `days`.
 * If that is the first study day, start_date moves; otherwise the dates left behind become extra_skips.
 * `moves` maps each old study day to its new date (same day index), for relocating day entries.
 */
function shiftTopic(t: Topic, from: string, by: number): ShiftResult | null {
  const old = topicDates(t);
  const idx = old.findIndex((d) => d >= from);
  if (idx < 0) return null;
  // The `by` eligible dates starting at old[idx] are vacated; study resumes at the next eligible date.
  const vacated = take(eligibleDates(t, old[idx]), by + 1);
  const shifted: Topic = idx === 0
    ? { ...t, start_date: vacated[by] }
    : { ...t, extra_skips: [...t.extra_skips, ...vacated.slice(0, by)] };
  const topic = { ...finalize(shifted, shifted.extra_skips), id: t.id };
  const now = topicDates(topic);
  const moves: [string, string][] = [];
  for (let i = idx; i < old.length; i++) moves.push([old[i], now[i]]);
  return { topic, moves };
}

/** How many study days `t` must move so that it starts after `afterDate`. */
function stepsToClear(t: Topic, afterDate: string): number {
  let n = 0;
  for (const d of eligibleDates(t, t.start_date)) {
    if (d > afterDate) break;
    n++;
  }
  return n;
}

/**
 * AUTO-SHIFT: shifts `t` and pushes later topics of the same subject that would now collide.
 * Day entries move with their study day (only into dates with no entry); a moved "skipped" entry
 * becomes pending again since the work was rescheduled rather than dropped.
 * Returns every changed topic.
 */
export async function autoShift(db: D1Database, userId: number, t: Topic, from: string, by: number, today: string): Promise<Topic[]> {
  const first = shiftTopic(t, from, by);
  if (!first) bad("There are no study days of this topic on or after that date");
  const results: ShiftResult[] = [first];

  const { results: laterRows } = await db.prepare(
    `${TOPIC_SELECT} WHERE t.user_id = ? AND t.subject_id = ? AND t.id != ? AND t.start_date >= ? ORDER BY t.start_date, t.id`,
  ).bind(userId, t.subject_id, t.id, t.start_date).all<TopicRow>();
  let prevEnd = first.topic.end_date;
  for (const later of laterRows.map(toTopic)) {
    if (later.start_date > prevEnd) break; // topics are disjoint and sorted, so nothing after this collides
    const r = shiftTopic(later, later.start_date, stepsToClear(later, prevEnd))!;
    results.push(r);
    prevEnd = r.topic.end_date;
  }

  await assertNoTimeClash(db, userId, results.map((r) => r.topic), today);

  const stmts: D1PreparedStatement[] = [];
  for (const { topic, moves } of results) {
    stmts.push(db.prepare(`UPDATE topics SET (${TOPIC_COLS}) = (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) WHERE id = ? AND user_id = ?`)
      .bind(...topicValues(topic), topic.id, userId));
    // Latest first, so each target date has already been vacated by the entry that used to sit there.
    for (const [oldDate, newDate] of [...moves].reverse()) {
      stmts.push(db.prepare(
        `UPDATE day_entries SET date = ?2,
           status = CASE WHEN status = 'skipped' THEN 'pending' ELSE status END,
           started = CASE WHEN status = 'skipped' THEN 0 ELSE started END
         WHERE topic_id = ?1 AND date = ?3
           AND NOT EXISTS (SELECT 1 FROM day_entries WHERE topic_id = ?1 AND date = ?2)`,
      ).bind(topic.id, newDate, oldDate));
    }
  }
  await db.batch(stmts);
  return results.map((r) => r.topic);
}
