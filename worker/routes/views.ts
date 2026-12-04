/** Read-only bundles: /api/today and /api/calendar. */
import { Hono } from "hono";
import { nowIn } from "../../shared/dates";
import type { CalendarBundle } from "../../shared/types";
import { listEntries, listEvents, listSubjects, listTopics } from "../db";
import type { AppEnv } from "../env";
import { getSettings } from "../settings";
import { computeToday } from "../today";
import { date, rangeQuery } from "../validate";

const views = new Hono<AppEnv>();

views.get("/today", async (c) => {
  const userId = c.get("userId");
  const q = c.req.query("date");
  const realToday = nowIn((await getSettings(c.env.DB, userId)).tz).date;
  const day = q ? date(q, "date") : realToday;
  return c.json(await computeToday(c.env.DB, userId, day, realToday));
});

views.get("/calendar", async (c) => {
  const userId = c.get("userId");
  const range = rangeQuery(c);
  const [subjects, topics, entries, events] = await Promise.all([
    listSubjects(c.env.DB, userId), listTopics(c.env.DB, userId, range),
    listEntries(c.env.DB, userId, range), listEvents(c.env.DB, userId),
  ]);
  return c.json<CalendarBundle>({ subjects, topics, entries, events });
});

export default views;
