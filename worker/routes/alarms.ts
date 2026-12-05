/** GET /api/alarms?hours=48 — the user's upcoming reminders as exact instants, for the Android app's alarms. */
import { Hono } from "hono";
import { upcomingAlarms } from "../cron";
import type { AppEnv } from "../env";
import { getSettings } from "../settings";

const alarms = new Hono<AppEnv>();

alarms.get("/", async (c) => {
  const userId = c.get("userId");
  const hours = Math.min(72, Math.max(1, Number(c.req.query("hours")) || 48));
  const s = await getSettings(c.env.DB, userId);
  const now = new Date();
  return c.json({ now: now.getTime(), items: await upcomingAlarms(c.env.DB, userId, s, now, hours) });
});

export default alarms;
