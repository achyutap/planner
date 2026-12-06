/** /api/export and /api/import — whole-account backup / sharing. */
import { Hono } from "hono";
import { eventOccurrences, topicDates } from "../../shared/dates";
import { DEFAULT_SETTINGS, SUBJECT_COLORS, type DayEntry, type Event, type ExportFile, type QuickTask, type Settings, type Subject, type Topic } from "../../shared/types";
import { listEntries, listEvents, listSubjects, listTopics } from "../db";
import type { AppEnv } from "../env";
import { EVENT_COLS, eventValues, parseEventFields } from "../events";
import { QUICK_COLS, listQuick, parseQuick, parseQuickEntry, quickValues } from "../quick";
import { applySettingsPatch, getSettings, saveSettings } from "../settings";
import { TOPIC_COLS, finalize, parseTopicFields, topicValues } from "../topics";
import { HttpError, bad, bool, color, date, int, isObject, jsonBody, oneOf, str, defaultSlot } from "../validate";

const LIMITS = { subjects: 100, topics: 5000, entries: 50_000, events: 1000, quick: 5000 };
const BATCH = 200; // statements per D1 batch

const backup = new Hono<AppEnv>();

backup.get("/export", async (c) => {
  const userId = c.get("userId");
  const db = c.env.DB;
  const [settings, subjects, topics, entries, events, quick] = await Promise.all([
    getSettings(db, userId), listSubjects(db, userId), listTopics(db, userId), listEntries(db, userId), listEvents(db, userId),
    listQuick(db, userId),
  ]);
  // Export each topic's own time: inherited slots come from the subject's default on import.
  const own = topics.map((t) => (t.time_inherited ? { ...t, start_time: null, end_time: null } : t));
  const file: ExportFile = { app: "planner", version: 1, exported_at: new Date().toISOString(), settings, subjects, topics: own, entries, events, quick };
  return c.json(file);
});

/** Runs `fn` and prefixes any validation error with where it happened, e.g. "topics[2]: title is required". */
function at<T>(where: string, fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof HttpError) bad(`${where}: ${e.message}`);
    throw e;
  }
}

function list(file: Record<string, unknown>, key: keyof typeof LIMITS): Record<string, unknown>[] {
  const v = file[key] ?? [];
  if (!Array.isArray(v) || !v.every(isObject)) bad(`file.${key} must be a list of objects`);
  if (v.length > LIMITS[key]) bad(`file.${key} has more than ${LIMITS[key]} items`);
  return v as Record<string, unknown>[];
}

const fileId = (v: unknown) => int(v, "id", 1, Number.MAX_SAFE_INTEGER);

/** Validates the whole file up front so nothing is written for a bad file. Ids stay file-local here. */
function parseFile(raw: unknown) {
  if (!isObject(raw)) bad("file must be an export object");
  const file = raw as Record<string, unknown>;
  if ((file.app !== "planner" && file.app !== "study-planner") || file.version !== 1) bad("This is not a Planner backup (version 1)");

  const settings: Settings = at("settings", () => applySettingsPatch(
    { ...DEFAULT_SETTINGS, notify: { ...DEFAULT_SETTINGS.notify } }, isObject(file.settings) ? file.settings : {}));

  const subjectIds = new Set<number>();
  const subjects: Subject[] = list(file, "subjects").map((s, i) => at(`subjects[${i}]`, () => {
    const id = fileId(s.id);
    if (subjectIds.has(id)) bad("duplicate id");
    subjectIds.add(id);
    return {
      id, name: str(s.name, "name", 1, 60),
      color: s.color === undefined ? SUBJECT_COLORS[i % SUBJECT_COLORS.length] : color(s.color, "color"),
      position: s.position === undefined ? i : int(s.position, "position", 0, 10_000),
      archived: s.archived === undefined ? false : bool(s.archived, "archived"),
      ...defaultSlot(s.default_start ?? null, s.default_end ?? null),
    };
  }));

  const topicsById = new Map<number, Topic>();
  const topics: Topic[] = list(file, "topics").map((t, i) => at(`topics[${i}]`, () => {
    const id = fileId(t.id);
    if (topicsById.has(id)) bad("duplicate id");
    const subject_id = int(t.subject_id, "subject_id", 1, Number.MAX_SAFE_INTEGER);
    if (!subjectIds.has(subject_id)) bad("subject_id does not match any subject in the file");
    const extra = t.extra_skips ?? [];
    if (!Array.isArray(extra) || extra.length > 366) bad("extra_skips must be a list of dates");
    const topic: Topic = { id, time_inherited: false, ...finalize({ ...parseTopicFields(t), subject_id }, (extra as unknown[]).map((d) => date(d, "extra_skips[]"))) };
    topicsById.set(id, topic);
    return topic;
  }));
  // Same overlap rule as the API: topics of one subject may not share dates.
  const sorted = [...topics].sort((a, b) => a.subject_id - b.subject_id || a.start_date.localeCompare(b.start_date));
  for (let i = 1; i < sorted.length; i++) {
    const [prev, t] = [sorted[i - 1], sorted[i]];
    if (t.subject_id === prev.subject_id && t.start_date <= prev.end_date) bad(`Topic "${t.title}" overlaps "${prev.title}"`);
  }

  const seen = new Set<string>();
  const entries: DayEntry[] = list(file, "entries").map((e, i) => at(`entries[${i}]`, () => {
    const topic = topicsById.get(int(e.topic_id, "topic_id", 1, Number.MAX_SAFE_INTEGER));
    if (!topic) bad("topic_id does not match any topic in the file");
    const d = date(e.date, "date");
    if (!topicDates(topic).includes(d)) bad(`${d} is not a study day of "${topic.title}"`);
    if (seen.has(`${topic.id}|${d}`)) bad("duplicate entry");
    seen.add(`${topic.id}|${d}`);
    return {
      topic_id: topic.id, date: d,
      status: oneOf(e.status ?? "pending", "status", ["pending", "done", "partial", "skipped"] as const),
      goal: str(e.goal ?? "", "goal", 0, 500),
      notes: str(e.notes ?? "", "notes", 0, 5000),
      minutes: int(e.minutes ?? 0, "minutes", 0, 1440),
      started: bool(e.started ?? false, "started"),
      carry: oneOf(e.carry ?? "open", "carry", ["open", "done", "dismissed"] as const),
    };
  }));

  const events: Event[] = list(file, "events").map((e, i) => at(`events[${i}]`, () => {
    const ev = parseEventFields(e);
    if (ev.subject_id !== null && !subjectIds.has(ev.subject_id)) bad("subject_id does not match any subject in the file");
    const done = e.done_occurrences ?? [];
    if (!Array.isArray(done) || done.length > 1000) bad("done_occurrences must be a list of dates");
    const done_occurrences = [...new Set((done as unknown[]).map((d) => date(d, "done_occurrences[]")))];
    if (!done_occurrences.every((d) => eventOccurrences(ev, d, d).length)) bad("done_occurrences contains a date the event does not occur on");
    return { id: 0, ...ev, done_occurrences };
  }));

  // Quick tasks: older backups have none. Past days are fine here (it restores what was there).
  const quick: QuickTask[] = list(file, "quick").map((q, i) => at(`quick[${i}]`, () => {
    const base = { id: 0, ...parseQuick(q), status: "pending" as const, notes: "", minutes: 0, started: false };
    return { ...base, ...parseQuickEntry(q, base) };
  }));

  return { settings, subjects, topics, entries, events, quick };
}

/** Runs statements in chunks; returns each statement's first result row (for RETURNING id). */
async function runBatched(db: D1Database, stmts: D1PreparedStatement[]): Promise<({ id: number } | undefined)[]> {
  const out: ({ id: number } | undefined)[] = [];
  for (let i = 0; i < stmts.length; i += BATCH) {
    const res = await db.batch<{ id: number }>(stmts.slice(i, i + BATCH));
    out.push(...res.map((r) => r.results[0]));
  }
  return out;
}

backup.post("/import", async (c) => {
  const userId = c.get("userId");
  const db = c.env.DB;
  const body = await jsonBody(c);
  const mode = oneOf(body.mode, "mode", ["merge", "replace"] as const);
  const data = parseFile(body.file);

  let positionOffset = 0;
  if (mode === "replace") {
    await db.batch([
      db.prepare("DELETE FROM day_entries WHERE topic_id IN (SELECT id FROM topics WHERE user_id = ?)").bind(userId),
      db.prepare("DELETE FROM topics WHERE user_id = ?").bind(userId),
      db.prepare("DELETE FROM event_checks WHERE event_id IN (SELECT id FROM events WHERE user_id = ?)").bind(userId),
      db.prepare("DELETE FROM events WHERE user_id = ?").bind(userId),
      db.prepare("DELETE FROM subjects WHERE user_id = ?").bind(userId),
      db.prepare("DELETE FROM quick_tasks WHERE user_id = ?").bind(userId),
    ]);
    await saveSettings(db, userId, data.settings);
  } else {
    const cur = await db.prepare("SELECT COUNT(*) AS n, COALESCE(MAX(position), -1) + 1 AS next FROM subjects WHERE user_id = ?")
      .bind(userId).first<{ n: number; next: number }>();
    if (cur!.n + data.subjects.length > LIMITS.subjects) bad(`Importing would exceed ${LIMITS.subjects} subjects`);
    positionOffset = cur!.next;
  }

  // Insert parents first and remap file-local ids to the new row ids.
  const subjectRows = await runBatched(db, data.subjects.map((s) =>
    db.prepare("INSERT INTO subjects (user_id, name, color, position, archived, default_start, default_end) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id")
      .bind(userId, s.name, s.color, s.position + positionOffset, s.archived ? 1 : 0, s.default_start, s.default_end)));
  const subjectMap = new Map(data.subjects.map((s, i) => [s.id, subjectRows[i]!.id]));

  const topicRows = await runBatched(db, data.topics.map((t) =>
    db.prepare(`INSERT INTO topics (user_id, ${TOPIC_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
      .bind(userId, ...topicValues({ ...t, subject_id: subjectMap.get(t.subject_id)! }))));
  const topicMap = new Map(data.topics.map((t, i) => [t.id, topicRows[i]!.id]));

  const eventRows = await runBatched(db, data.events.map((e) =>
    db.prepare(`INSERT INTO events (user_id, ${EVENT_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
      .bind(userId, ...eventValues({ ...e, subject_id: e.subject_id === null ? null : subjectMap.get(e.subject_id)! }))));

  await runBatched(db, [
    ...data.entries.map((e) =>
      db.prepare("INSERT INTO day_entries (topic_id, date, status, goal, notes, minutes, started, carry) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(topicMap.get(e.topic_id)!, e.date, e.status, e.goal, e.notes, e.minutes, e.started ? 1 : 0, e.carry)),
    ...data.events.flatMap((e, i) => e.done_occurrences.map((d) =>
      db.prepare("INSERT INTO event_checks (event_id, occurrence, done) VALUES (?, ?, 1)").bind(eventRows[i]!.id, d))),
    ...data.quick.map((q) =>
      db.prepare(`INSERT INTO quick_tasks (user_id, ${QUICK_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(userId, ...quickValues(q))),
  ]);

  return c.json({ ok: true, subjects: data.subjects.length, topics: data.topics.length, events: data.events.length });
});

export default backup;
