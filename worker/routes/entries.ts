/** /api/entries — per-topic-day status, goal and notes. */
import { Hono } from "hono";
import { topicDates } from "../../shared/dates";
import type { DayEntry } from "../../shared/types";
import { type EntryRow, defaultEntry, getTopic, listEntries, toEntry } from "../db";
import type { AppEnv } from "../env";
import { getQuick, parseQuickEntry, quickEntry } from "../quick";
import { bad, bool, date, idParam, int, jsonBody, oneOf, rangeQuery, str } from "../validate";

const entries = new Hono<AppEnv>();

entries.get("/", async (c) => c.json(await listEntries(c.env.DB, c.get("userId"), rangeQuery(c))));

/** Upsert: fields not in the body keep their current (or default) values. */
entries.put("/:topicId/:date", async (c) => {
  const userId = c.get("userId");
  // A negative id is a quick task (see TaskItem.quick_id): same fields, stored on the quick task itself.
  const raw = c.req.param("topicId");
  if (raw.startsWith("-")) {
    const q = await getQuick(c.env.DB, userId, idParam(raw.slice(1), "quick task id"));
    if (date(c.req.param("date"), "date") !== q.date) bad(`"${q.title}" is not on ${c.req.param("date")}`);
    const f = parseQuickEntry(await jsonBody(c), q);
    await c.env.DB.prepare("UPDATE quick_tasks SET status = ?, notes = ?, minutes = ?, started = ? WHERE id = ? AND user_id = ?")
      .bind(f.status, f.notes, f.minutes, f.started ? 1 : 0, q.id, userId).run();
    return c.json(quickEntry({ ...q, ...f }));
  }
  const topic = await getTopic(c.env.DB, userId, idParam(c.req.param("topicId"), "topic id"));
  const day = date(c.req.param("date"), "date");
  if (!topicDates(topic).includes(day)) bad(`${day} is not a study day of "${topic.title}"`);
  const body = await jsonBody(c);

  const row = await c.env.DB.prepare("SELECT * FROM day_entries WHERE topic_id = ? AND date = ?").bind(topic.id, day).first<EntryRow>();
  const cur = row ? toEntry(row) : defaultEntry(topic.id, day);
  const next: DayEntry = {
    ...cur,
    status: body.status === undefined ? cur.status : oneOf(body.status, "status", ["pending", "done", "partial", "skipped"] as const),
    goal: body.goal === undefined ? cur.goal : str(body.goal, "goal", 0, 500),
    notes: body.notes === undefined ? cur.notes : str(body.notes, "notes", 0, 5000),
    minutes: body.minutes === undefined ? cur.minutes : int(body.minutes, "minutes", 0, 1440),
    started: body.started === undefined ? cur.started : bool(body.started, "started"),
    carry: body.carry === undefined ? cur.carry : oneOf(body.carry, "carry", ["open", "done", "dismissed"] as const),
  };
  await c.env.DB.prepare(
    `INSERT INTO day_entries (topic_id, date, status, goal, notes, minutes, started, carry) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (topic_id, date) DO UPDATE SET status = excluded.status, goal = excluded.goal, notes = excluded.notes,
       minutes = excluded.minutes, started = excluded.started, carry = excluded.carry`,
  ).bind(topic.id, day, next.status, next.goal, next.notes, next.minutes, next.started ? 1 : 0, next.carry).run();
  return c.json(next);
});

export default entries;
