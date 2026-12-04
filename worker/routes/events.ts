/** /api/events — deadlines and weekly items, with per-occurrence prep checks. */
import { Hono } from "hono";
import { eventOccurrences } from "../../shared/dates";
import type { Event } from "../../shared/types";
import { getEvent, listEvents } from "../db";
import { EVENT_COLS, eventValues, validateEvent } from "../events";
import type { AppEnv } from "../env";
import { bad, bool, date, idParam, jsonBody } from "../validate";

const MAX_EVENTS = 1000;
const events = new Hono<AppEnv>();

events.get("/", async (c) => c.json(await listEvents(c.env.DB, c.get("userId"))));

events.post("/", async (c) => {
  const userId = c.get("userId");
  const ev = await validateEvent(c.env.DB, userId, await jsonBody(c));
  const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM events WHERE user_id = ?").bind(userId).first<{ n: number }>();
  if (count!.n >= MAX_EVENTS) bad(`You can have at most ${MAX_EVENTS} events`);
  const { id } = (await c.env.DB.prepare(`INSERT INTO events (user_id, ${EVENT_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
    .bind(userId, ...eventValues(ev)).first<{ id: number }>())!;
  return c.json<Event>({ id, ...ev, done_occurrences: [] });
});

events.patch("/:id", async (c) => {
  const userId = c.get("userId");
  const cur = await getEvent(c.env.DB, userId, idParam(c.req.param("id")));
  const ev = await validateEvent(c.env.DB, userId, await jsonBody(c), cur);
  // Prep ticks on dates that are no longer occurrences (e.g. the weekday changed) are dropped.
  const stale = cur.done_occurrences.filter((d) => !eventOccurrences(ev, d, d).length);
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE events SET (${EVENT_COLS}) = (?, ?, ?, ?, ?, ?, ?, ?, ?) WHERE id = ? AND user_id = ?`)
      .bind(...eventValues(ev), cur.id, userId),
    ...stale.map((d) => c.env.DB.prepare("DELETE FROM event_checks WHERE event_id = ? AND occurrence = ?").bind(cur.id, d)),
  ]);
  return c.json<Event>({ id: cur.id, ...ev, done_occurrences: cur.done_occurrences.filter((d) => !stale.includes(d)) });
});

events.delete("/:id", async (c) => {
  const userId = c.get("userId");
  const ev = await getEvent(c.env.DB, userId, idParam(c.req.param("id")));
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM event_checks WHERE event_id = ?").bind(ev.id),
    c.env.DB.prepare("DELETE FROM events WHERE id = ? AND user_id = ?").bind(ev.id, userId),
  ]);
  return c.json({ ok: true });
});

events.put("/:id/check/:occurrence", async (c) => {
  const userId = c.get("userId");
  const ev = await getEvent(c.env.DB, userId, idParam(c.req.param("id")));
  const occurrence = date(c.req.param("occurrence"), "occurrence");
  if (!eventOccurrences(ev, occurrence, occurrence).length) bad(`"${ev.title}" does not occur on ${occurrence}`);
  const done = bool((await jsonBody(c)).done, "done");
  await (done
    ? c.env.DB.prepare("INSERT INTO event_checks (event_id, occurrence, done) VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET done = 1").bind(ev.id, occurrence)
    : c.env.DB.prepare("DELETE FROM event_checks WHERE event_id = ? AND occurrence = ?").bind(ev.id, occurrence)
  ).run();
  return c.json({ ok: true });
});

export default events;
