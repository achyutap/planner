/** /api/topics — segments of a subject column, plus auto-shift. */
import { Hono } from "hono";
import { nowIn } from "../../shared/dates";
import { getTopic, listTopics } from "../db";
import { getSettings } from "../settings";
import type { AppEnv } from "../env";
import { TOPIC_COLS, assertNoConflict, assertNoTimeClash, autoShift, finalize, topicValues, validateTopicInput, withEffectiveTime } from "../topics";
import { bad, date, idParam, int, jsonBody, rangeQuery } from "../validate";

const MAX_TOPICS = 5000;
const topics = new Hono<AppEnv>();

/** The user's current date in their timezone. New study days can't be scheduled before it. */
async function userToday(db: D1Database, userId: number): Promise<string> {
  return nowIn((await getSettings(db, userId)).tz).date;
}

topics.get("/", async (c) => c.json(await listTopics(c.env.DB, c.get("userId"), rangeQuery(c))));

topics.post("/", async (c) => {
  const userId = c.get("userId");
  const t = finalize(await validateTopicInput(c.env.DB, userId, await jsonBody(c)), []);
  const today = await userToday(c.env.DB, userId);
  if (t.start_date < today) bad("Topics can't start in the past");
  const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM topics WHERE user_id = ?").bind(userId).first<{ n: number }>();
  if (count!.n >= MAX_TOPICS) bad(`You can have at most ${MAX_TOPICS} topics`);
  await assertNoConflict(c.env.DB, userId, t);
  await assertNoTimeClash(c.env.DB, userId, [await withEffectiveTime(c.env.DB, userId, t)], today);
  const { id } = (await c.env.DB.prepare(`INSERT INTO topics (user_id, ${TOPIC_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
    .bind(userId, ...topicValues(t)).first<{ id: number }>())!;
  return c.json(await getTopic(c.env.DB, userId, id));
});

topics.patch("/:id", async (c) => {
  const userId = c.get("userId");
  const current = await getTopic(c.env.DB, userId, idParam(c.req.param("id")));
  const t = finalize(await validateTopicInput(c.env.DB, userId, await jsonBody(c), current), current.extra_skips);
  // Moving the start earlier may not add study days in the past (shortening/keeping past days is fine).
  const today = await userToday(c.env.DB, userId);
  if (t.start_date < current.start_date && t.start_date < today) {
    bad("A topic's start can't be moved into the past");
  }
  await assertNoConflict(c.env.DB, userId, t, current.id);
  await assertNoTimeClash(c.env.DB, userId, [{ ...(await withEffectiveTime(c.env.DB, userId, t)), id: current.id }], today);
  await c.env.DB.prepare(`UPDATE topics SET (${TOPIC_COLS}) = (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) WHERE id = ? AND user_id = ?`)
    .bind(...topicValues(t), current.id, userId).run();
  return c.json(await getTopic(c.env.DB, userId, current.id));
});

topics.delete("/:id", async (c) => {
  const userId = c.get("userId");
  const t = await getTopic(c.env.DB, userId, idParam(c.req.param("id")));
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM day_entries WHERE topic_id = ?").bind(t.id),
    c.env.DB.prepare("DELETE FROM topics WHERE id = ? AND user_id = ?").bind(t.id, userId),
  ]);
  return c.json({ ok: true });
});

topics.post("/:id/shift", async (c) => {
  const userId = c.get("userId");
  const t = await getTopic(c.env.DB, userId, idParam(c.req.param("id")));
  const body = await jsonBody(c);
  const from = date(body.from, "from");
  const by = body.by === undefined ? 1 : int(body.by, "by", 1, 60);
  return c.json(await autoShift(c.env.DB, userId, t, from, by, await userToday(c.env.DB, userId)));
});

export default topics;
