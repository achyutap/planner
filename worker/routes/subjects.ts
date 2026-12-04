/** /api/subjects — calendar columns. */
import { Hono } from "hono";
import { SUBJECT_COLORS } from "../../shared/types";
import { nowIn } from "../../shared/dates";
import { getSubject, listSubjects, listTopics } from "../db";
import type { AppEnv } from "../env";
import { getSettings } from "../settings";
import { assertNoTimeClash } from "../topics";
import { bad, bool, color, defaultSlot, idParam, int, jsonBody, str } from "../validate";

const subjects = new Hono<AppEnv>();

subjects.get("/", async (c) => c.json(await listSubjects(c.env.DB, c.get("userId"))));

subjects.post("/", async (c) => {
  const userId = c.get("userId");
  const body = await jsonBody(c);
  const name = str(body.name, "name", 1, 60);
  const stats = await c.env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(MAX(position), -1) AS maxPos FROM subjects WHERE user_id = ?")
    .bind(userId).first<{ n: number; maxPos: number }>();
  if (stats!.n >= 100) bad("You can have at most 100 subjects");
  const col = body.color === undefined ? SUBJECT_COLORS[stats!.n % SUBJECT_COLORS.length] : color(body.color, "color");
  const slot = defaultSlot(body.default_start ?? null, body.default_end ?? null);
  const { id } = (await c.env.DB.prepare("INSERT INTO subjects (user_id, name, color, position, default_start, default_end) VALUES (?, ?, ?, ?, ?, ?) RETURNING id")
    .bind(userId, name, col, stats!.maxPos + 1, slot.default_start, slot.default_end).first<{ id: number }>())!;
  return c.json(await getSubject(c.env.DB, userId, id));
});

subjects.post("/reorder", async (c) => {
  const userId = c.get("userId");
  const { ids } = await jsonBody(c);
  if (!Array.isArray(ids) || !ids.every((x) => Number.isInteger(x))) bad("ids must be a list of subject ids");
  const current = await listSubjects(c.env.DB, userId);
  const owned = new Set(current.map((s) => s.id));
  const list = ids as number[];
  if (new Set(list).size !== list.length || !list.every((id) => owned.has(id))) bad("ids must be distinct ids of your subjects");
  // Listed subjects first in the given order; any omitted ones keep their relative order after them.
  const order = [...list, ...current.map((s) => s.id).filter((id) => !list.includes(id))];
  await c.env.DB.batch(order.map((id, position) =>
    c.env.DB.prepare("UPDATE subjects SET position = ? WHERE id = ? AND user_id = ?").bind(position, id, userId)));
  return c.json(await listSubjects(c.env.DB, userId));
});

subjects.patch("/:id", async (c) => {
  const userId = c.get("userId");
  const s = await getSubject(c.env.DB, userId, idParam(c.req.param("id")));
  const body = await jsonBody(c);
  const next = {
    name: body.name === undefined ? s.name : str(body.name, "name", 1, 60),
    color: body.color === undefined ? s.color : color(body.color, "color"),
    position: body.position === undefined ? s.position : int(body.position, "position", 0, 10_000),
    archived: body.archived === undefined ? s.archived : bool(body.archived, "archived"),
    ...("default_start" in body || "default_end" in body
      ? defaultSlot(body.default_start ?? null, body.default_end ?? null)
      : { default_start: s.default_start, default_end: s.default_end }),
  };
  if (next.default_start !== s.default_start || next.default_end !== s.default_end) {
    // Topics that follow the subject default move to the new slot: make sure that doesn't clash with other subjects.
    const today = nowIn((await getSettings(c.env.DB, userId)).tz).date;
    const inheriting = (await listTopics(c.env.DB, userId, { from: today, to: "9999-12-31" }))
      .filter((t) => t.subject_id === s.id && (t.time_inherited || !t.start_time))
      .map((t) => ({ ...t, start_time: next.default_start, end_time: next.default_end }));
    await assertNoTimeClash(c.env.DB, userId, inheriting, today);
  }
  await c.env.DB.prepare("UPDATE subjects SET name = ?, color = ?, position = ?, archived = ?, default_start = ?, default_end = ? WHERE id = ? AND user_id = ?")
    .bind(next.name, next.color, next.position, next.archived ? 1 : 0, next.default_start, next.default_end, s.id, userId).run();
  return c.json({ ...s, ...next });
});

subjects.delete("/:id", async (c) => {
  const userId = c.get("userId");
  const s = await getSubject(c.env.DB, userId, idParam(c.req.param("id")));
  // Explicit cascade (not relying on the foreign_keys pragma). Events of the subject are kept, unlinked.
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM day_entries WHERE topic_id IN (SELECT id FROM topics WHERE subject_id = ? AND user_id = ?)").bind(s.id, userId),
    c.env.DB.prepare("DELETE FROM topics WHERE subject_id = ? AND user_id = ?").bind(s.id, userId),
    c.env.DB.prepare("UPDATE events SET subject_id = NULL WHERE subject_id = ? AND user_id = ?").bind(s.id, userId),
    c.env.DB.prepare("DELETE FROM subjects WHERE id = ? AND user_id = ?").bind(s.id, userId),
  ]);
  return c.json({ ok: true });
});

export default subjects;
