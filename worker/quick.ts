/** Quick tasks: one-off tasks on a single day with their own time slot. Overlaps are allowed. */
import { nowIn } from "../shared/dates";
import type { DayEntry, QuickTask, QuickTaskInput, TaskItem } from "../shared/types";
import { getSettings } from "./settings";
import { bad, bool, date, int, notFound, oneOf, str, time } from "./validate";

export interface QuickRow {
  id: number; user_id: number; date: string; title: string; start_time: string; end_time: string; note: string;
  status: QuickTask["status"]; notes: string; minutes: number; started: number;
}

/** Shown as the "subject" of a quick task. */
export const QUICK_LABEL = "Quick task";
export const QUICK_COLOR = "#9aa3b5";

export const toQuick = (r: QuickRow): QuickTask => ({
  id: r.id, date: r.date, title: r.title, start_time: r.start_time, end_time: r.end_time, note: r.note,
  status: r.status, notes: r.notes, minutes: r.minutes, started: !!r.started,
});

export async function listQuick(db: D1Database, userId: number, range?: { from: string; to: string } | null): Promise<QuickTask[]> {
  const stmt = range
    ? db.prepare("SELECT * FROM quick_tasks WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date, start_time, id").bind(userId, range.from, range.to)
    : db.prepare("SELECT * FROM quick_tasks WHERE user_id = ? ORDER BY date, start_time, id").bind(userId);
  return (await stmt.all<QuickRow>()).results.map(toQuick);
}

export async function getQuick(db: D1Database, userId: number, id: number): Promise<QuickTask> {
  const r = await db.prepare("SELECT * FROM quick_tasks WHERE id = ? AND user_id = ?").bind(id, userId).first<QuickRow>();
  return r ? toQuick(r) : notFound("Quick task");
}

export const userToday = async (db: D1Database, userId: number) => nowIn((await getSettings(db, userId)).tz).date;

/** Checks the fields of a quick task; with `cur`, fields missing from the body keep their value. */
export function parseQuick(body: Record<string, unknown>, cur?: QuickTaskInput): QuickTaskInput {
  const pick = <K extends keyof QuickTaskInput>(k: K, fn: (v: unknown) => QuickTaskInput[K]) =>
    body[k] === undefined && cur ? cur[k] : fn(body[k]);
  const q: QuickTaskInput = {
    date: pick("date", (v) => date(v, "date")),
    title: pick("title", (v) => str(v, "title", 1, 200)),
    start_time: pick("start_time", (v) => time(v, "start_time")),
    end_time: pick("end_time", (v) => time(v, "end_time")),
    note: pick("note", (v) => (v === undefined || v === null ? "" : str(v, "note", 0, 500))),
  };
  if (q.end_time === q.start_time) bad("The end time must be different from the start time");
  return q;
}

/** status / started / notes / minutes, as sent to PUT /api/entries/-<id>/<date>. */
export function parseQuickEntry(body: Record<string, unknown>, cur: QuickTask): Pick<QuickTask, "status" | "notes" | "minutes" | "started"> {
  return {
    status: body.status === undefined ? cur.status : oneOf(body.status, "status", ["pending", "done", "partial", "skipped"] as const),
    notes: body.notes === undefined ? cur.notes : str(body.notes, "notes", 0, 5000),
    minutes: body.minutes === undefined ? cur.minutes : int(body.minutes, "minutes", 0, 1440),
    started: body.started === undefined ? cur.started : bool(body.started, "started"),
  };
}

export const QUICK_COLS = "date, title, start_time, end_time, note, status, notes, minutes, started";
export const quickValues = (q: QuickTaskInput & Partial<QuickTask>) =>
  [q.date, q.title, q.start_time, q.end_time, q.note, q.status ?? "pending", q.notes ?? "", q.minutes ?? 0, q.started ? 1 : 0];

/** The entry-shaped view of a quick task (topic_id = -id). */
export const quickEntry = (q: QuickTask): DayEntry => ({
  topic_id: -q.id, date: q.date, status: q.status, goal: q.note, notes: q.notes, minutes: q.minutes, started: q.started, carry: "open",
});

/** A quick task as a Today list item. */
export const quickTaskItem = (q: QuickTask): TaskItem => ({
  quick_id: q.id, topic_id: -q.id, subject_id: 0, subject_name: QUICK_LABEL, color: QUICK_COLOR,
  topic_title: q.title, date: q.date, start_time: q.start_time, end_time: q.end_time,
  text: q.note, is_default: false, day_index: 1, day_count: 1, entry: quickEntry(q),
});
