/** Event input validation (shared by the events routes and import). */
import type { Event, EventInput } from "../shared/types";
import { getSubject } from "./db";
import { date, int, nullable, oneOf, str, time } from "./validate";

/** Validates every field except subject ownership. Fields irrelevant to the kind are nulled. */
export function parseEventFields(v: Record<string, unknown>): EventInput {
  const kind = oneOf(v.kind, "kind", ["deadline", "weekly"] as const);
  return {
    subject_id: nullable(v.subject_id, (x) => int(x, "subject_id", 1, Number.MAX_SAFE_INTEGER)),
    title: str(v.title, "title", 1, 120),
    kind,
    date: kind === "deadline" ? date(v.date, "date") : null,
    weekday: kind === "weekly" ? int(v.weekday, "weekday", 0, 6) : null,
    time: nullable(v.time, (x) => time(x, "time")),
    prep_days: v.prep_days === undefined ? 1 : int(v.prep_days, "prep_days", 0, 30),
    prep_note: v.prep_note === undefined ? "" : str(v.prep_note, "prep_note", 0, 500),
    until_date: kind === "weekly" ? nullable(v.until_date, (x) => date(x, "until_date")) : null,
  };
}

/** Full EventInput validation for the API (body over `base` for PATCH), including subject ownership. */
export async function validateEvent(db: D1Database, userId: number, body: Record<string, unknown>, base?: Event): Promise<EventInput> {
  const ev = parseEventFields({ ...base, ...body });
  if (ev.subject_id !== null && ev.subject_id !== base?.subject_id) await getSubject(db, userId, ev.subject_id);
  return ev;
}

export const EVENT_COLS = "subject_id, title, kind, date, weekday, time, prep_days, prep_note, until_date";
export const eventValues = (e: EventInput) => [e.subject_id, e.title, e.kind, e.date, e.weekday, e.time, e.prep_days, e.prep_note, e.until_date];
