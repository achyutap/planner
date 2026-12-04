/**
 * Dev-only helpers (mounted only when env.DEV === "1").
 *   POST /api/dev/cron?now=ISO[&record=1]
 *     Runs the scheduler for instant `now` and returns what it WOULD send. Nothing is sent.
 *     record=1 also writes the dedupe keys to sent_log, to test that a second run skips them.
 */
import { Hono } from "hono";
import { runCron } from "../cron";
import type { AppEnv } from "../env";
import { bad } from "../validate";

const dev = new Hono<AppEnv>();

dev.post("/cron", async (c) => {
  const now = c.req.query("now");
  const at = now ? new Date(now) : new Date();
  if (Number.isNaN(at.getTime())) bad("now must be an ISO timestamp");
  const planned = await runCron(c.env, at, { record: c.req.query("record") === "1", send: false });
  return c.json({ at: at.toISOString(), planned: planned.map(({ userId, key, payload }) => ({ userId, key, payload })) });
});

export default dev;
