/** /api/quick — one-off tasks on a day with their own time slot (overlaps allowed, no past days). */
import { Hono } from "hono";
import type { QuickTask } from "../../shared/types";
import type { AppEnv } from "../env";
import { QUICK_COLS, getQuick, listQuick, parseQuick, quickValues, userToday } from "../quick";
import { bad, idParam, jsonBody, rangeQuery } from "../validate";

const MAX_QUICK = 5000;
const quick = new Hono<AppEnv>();

quick.get("/", async (c) => c.json(await listQuick(c.env.DB, c.get("userId"), rangeQuery(c))));

quick.post("/", async (c) => {
  const userId = c.get("userId");
  const q = parseQuick(await jsonBody(c));
  if (q.date < await userToday(c.env.DB, userId)) bad("Quick tasks can't be added to a past day");
  const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM quick_tasks WHERE user_id = ?").bind(userId).first<{ n: number }>();
  if (count!.n >= MAX_QUICK) bad(`You can have at most ${MAX_QUICK} quick tasks`);
  const { id } = (await c.env.DB.prepare(`INSERT INTO quick_tasks (user_id, ${QUICK_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
    .bind(userId, ...quickValues(q)).first<{ id: number }>())!;
  return c.json<QuickTask>({ id, ...q, status: "pending", notes: "", minutes: 0, started: false });
});

quick.patch("/:id", async (c) => {
  const userId = c.get("userId");
  const cur = await getQuick(c.env.DB, userId, idParam(c.req.param("id")));
  const q = parseQuick(await jsonBody(c), cur);
  if (q.date !== cur.date && q.date < await userToday(c.env.DB, userId)) bad("Quick tasks can't be moved to a past day");
  const next = { ...cur, ...q };
  await c.env.DB.prepare(`UPDATE quick_tasks SET (${QUICK_COLS}) = (?, ?, ?, ?, ?, ?, ?, ?, ?) WHERE id = ? AND user_id = ?`)
    .bind(...quickValues(next), cur.id, userId).run();
  return c.json<QuickTask>(next);
});

quick.delete("/:id", async (c) => {
  const userId = c.get("userId");
  const q = await getQuick(c.env.DB, userId, idParam(c.req.param("id")));
  await c.env.DB.prepare("DELETE FROM quick_tasks WHERE id = ? AND user_id = ?").bind(q.id, userId).run();
  return c.json({ ok: true });
});

export default quick;
