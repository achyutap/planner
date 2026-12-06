/**
 * Notification scheduler, run every minute by the cron trigger.
 *
 * Each notification has a scheduled local minute and a dedupe key. It is due when that minute falls in the
 * last CATCH_UP_MINUTES local minutes (so skipped cron ticks still deliver) and its key is not in sent_log.
 * The key is inserted before sending, so concurrent or repeated runs never double-send.
 */
import { addDays, fromMinutes, nowIn, parse, time12, toMinutes } from "../shared/dates";
import type { AlarmItem, PrepItem, PushPayload, Settings, TaskItem, TodayResponse } from "../shared/types";
import type { Env } from "./env";
import { type StoredSubscription, type VapidKeys, sendPush } from "./push";
import { parseSettings } from "./settings";
import { computeToday } from "./today";

const CATCH_UP_MINUTES = 5;
const SENT_LOG_RETENTION_MS = 3 * 86_400_000;
const DIGEST_BODY_MAX_BYTES = 3400;
const PREP_REMINDER_TIME = "20:00"; // "Tomorrow: ..." is sent at this local time the day before
const APP_URL = "/#today";

export interface PlannedPush { userId: number; key: string; ttl: number; payload: PushPayload }

interface Candidate { when: string; key: string; ttl: number; build: () => PushPayload | null }

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-03" -> "Thu 3 Dec" */
function dayLabel(d: string): string {
  const dt = parse(d);
  return `${WEEKDAYS[dt.getUTCDay()]} ${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]}`;
}

/** "18:00","20:00" -> "6:00–8:00 PM"; "11:00","13:00" -> "11:00 AM–1:00 PM"; no end -> "6:00 PM". */
function timeRange(start: string | null, end: string | null): string {
  if (!start) return "";
  if (!end) return time12(start);
  const [s, e] = [time12(start), time12(end)];
  return s.slice(-2) === e.slice(-2) ? `${s.slice(0, -3)}–${e}` : `${s}–${e}`;
}

/** Local "YYYY-MM-DD HH:MM" for a minute offset on a day (offsets may spill into the previous/next day). */
function slot(date: string, minutes: number): string {
  return `${addDays(date, Math.floor(minutes / 1440))} ${fromMinutes(minutes)}`;
}

const STATUS_ICON = { done: "✓", partial: "◐", skipped: "–", pending: "○" } as const;

function relativeDay(daysUntil: number, occurrence: string): string {
  return daysUntil === 0 ? "today" : daysUntil === 1 ? "tomorrow" : `on ${dayLabel(occurrence)}`;
}

function taskLine(t: TaskItem): string {
  const range = timeRange(t.start_time, t.end_time);
  return `${STATUS_ICON[t.entry.status]} ${t.subject_name} · ${t.topic_title}${range ? ` — ${range}` : ""}${t.text ? ` · ${t.text}` : ""}`;
}

function prepLine(p: PrepItem): string {
  return `${p.done ? "✓" : "○"} ${p.title} ${relativeDay(p.days_until, p.occurrence)}${p.prep_note ? ` — ${p.prep_note}` : ""}`;
}

/** Joins lines, stopping before `maxBytes` (UTF-8) with a "…and N more" line. */
function fitLines(lines: string[], maxBytes: number): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let bytes = 0;
  for (let i = 0; i < lines.length; i++) {
    const len = enc.encode(lines[i]).length + 1;
    if (bytes + len > maxBytes - 32) {
      out.push(`…and ${lines.length - i} more`);
      break;
    }
    out.push(lines[i]);
    bytes += len;
  }
  return out.join("\n");
}

/** The task list digest; null when there is nothing to report. Later digests of the day show progress. */
function digestPayload(today: TodayResponse, time: string, isFirstOfDay: boolean): PushPayload | null {
  const { tasks, extras, prep } = today;
  if (!tasks.length && !extras.length && !prep.length) return null;
  const lines = tasks.map(taskLine);
  if (extras.length) lines.push("Extra from earlier:", ...extras.map((x) => `${STATUS_ICON[x.entry.status]} ${x.subject_name} · ${x.topic_title} (${dayLabel(x.date)}, ${x.reason})`));
  if (prep.length) lines.push("Prep:", ...prep.map(prepLine));
  const total = tasks.length + prep.length;
  const done = tasks.filter((t) => t.entry.status === "done").length + prep.filter((p) => p.done).length;
  const progress = !isFirstOfDay && total ? ` · ${done}/${total} done` : "";
  return {
    title: `Today's plan · ${dayLabel(today.date)}${progress}`,
    body: fitLines(lines, DIGEST_BODY_MAX_BYTES),
    tag: `digest-${today.date}-${time}`,
    url: APP_URL,
  };
}

/** Every notification that could be scheduled for local day `date`, given current state. */
function candidatesForDay(userId: number, s: Settings, today: TodayResponse, includeDigest: boolean): Candidate[] {
  const n = s.notify;
  const date = today.date;
  const out: Candidate[] = [];

  if (n.digest && includeDigest) {
    s.digestTimes.forEach((t, i) => out.push({
      when: slot(date, toMinutes(t)), key: `digest:${userId}:${date}:${t}`, ttl: 3600,
      build: () => digestPayload(today, t, i === 0),
    }));
  }

  for (const t of today.tasks) {
    if (!t.start_time) continue;
    const start = toMinutes(t.start_time);
    const range = timeRange(t.start_time, t.end_time);
    const data = { topic_id: t.topic_id, date };
    const id = `${userId}:${t.topic_id}:${date}`;
    const status = t.entry.status;
    // quick tasks have no subject: they're named by their own title
    const name = t.quick_id ? t.topic_title : t.subject_name;
    const detail = `${t.quick_id ? "" : `${t.topic_title} · `}${range}${t.text ? `\n${t.text}` : ""}`;
    if (n.preTask) {
      const when = slot(date, start - s.leadMinutes);
      out.push({
        when, key: `pre:${id}:${when}`, ttl: 900,
        build: () => status === "done" || status === "skipped" ? null : {
          title: s.leadMinutes ? `${name} starts in ${s.leadMinutes} min` : `${name} starts now`,
          body: detail,
          tag: `pre-${t.topic_id}-${date}`, url: APP_URL, data,
          actions: [{ action: "start", title: "Started" }, { action: "skip", title: "Skip" }],
        },
      });
    }
    if (n.nag) {
      const when = slot(date, start + s.nagAfterMinutes);
      out.push({
        when, key: `nag:${id}:${when}`, ttl: 900,
        build: () => status !== "pending" || t.entry.started ? null : {
          title: `Have you started ${name}?`,
          body: detail,
          tag: `nag-${t.topic_id}-${date}`, url: APP_URL, data,
          actions: [{ action: "start", title: "Started" }, { action: "skip", title: "Skip" }],
        },
      });
    }
    if (n.checkin && t.end_time) {
      const when = slot(date, toMinutes(t.end_time));
      out.push({
        when, key: `checkin:${id}:${when}`, ttl: 900,
        build: () => status !== "pending" ? null : {
          title: `How did ${name} go?`,
          body: detail,
          tag: `checkin-${t.topic_id}-${date}`, url: APP_URL, data,
          actions: [{ action: "done", title: "Done" }, { action: "partial", title: "Partial" }],
        },
      });
    }
  }

  if (n.events) {
    for (const p of today.prep) {
      const data = { event_id: p.event_id, occurrence: p.occurrence };
      const id = `${userId}:${p.event_id}:${p.occurrence}`;
      if (p.days_until === 0 && p.time) {
        const when = slot(date, toMinutes(p.time) - s.leadMinutes);
        out.push({
          when, key: `event:${id}:${when}`, ttl: 900,
          build: () => ({
            title: `${p.title} ${s.leadMinutes ? `in ${s.leadMinutes} min` : "now"}`,
            body: `${time12(p.time)}${p.subject_name ? ` · ${p.subject_name}` : ""}${p.prep_note && !p.done ? `\nPrep: ${p.prep_note}` : ""}`,
            tag: `event-${p.event_id}-${p.occurrence}`, url: APP_URL, data,
          }),
        });
      }
      if (p.days_until === 1) {
        const when = slot(date, toMinutes(PREP_REMINDER_TIME));
        out.push({
          when, key: `prep:${id}`, ttl: 3600,
          build: () => p.done ? null : {
            title: `Tomorrow: ${p.title}${p.prep_note ? ` — ${p.prep_note}` : ""}`,
            body: `${p.kind === "deadline" ? "Due" : "On"} ${dayLabel(p.occurrence)}${p.time ? ` at ${time12(p.time)}` : ""}. Tap "Prep done" once you're ready.`,
            tag: `prep-${p.event_id}-${p.occurrence}`, url: APP_URL, data,
            actions: [{ action: "prep-done", title: "Prep done" }],
          },
        });
      }
    }
  }
  return out;
}

/** Notifications due for one user at instant `at` (before dedupe against sent_log). */
async function dueForUser(db: D1Database, userId: number, s: Settings, at: Date): Promise<PlannedPush[]> {
  if (!s.notify.master) return [];
  const slots = new Set<string>();
  for (let k = 0; k < CATCH_UP_MINUTES; k++) {
    const local = nowIn(s.tz, new Date(at.getTime() - k * 60_000));
    slots.add(`${local.date} ${local.time}`);
  }
  // Digests belong to the window's own days; per-task times can spill one day back (lead time before
  // an early slot), so the next day is scanned for everything else too.
  const windowDates = [...new Set([...slots].map((x) => x.slice(0, 10)))].sort();
  const days = [...windowDates, addDays(windowDates[windowDates.length - 1], 1)];

  const out: PlannedPush[] = [];
  for (const day of days) {
    const today = await computeToday(db, userId, day);
    for (const c of candidatesForDay(userId, s, today, windowDates.includes(day))) {
      if (!slots.has(c.when)) continue;
      const payload = c.build();
      if (payload) out.push({ userId, key: c.key, ttl: c.ttl, payload });
    }
  }
  return out;
}

/** Local wall-clock "YYYY-MM-DD HH:MM" in time zone `tz` -> epoch milliseconds. */
export function localToEpoch(local: string, tz: string): number {
  const [d, t] = local.split(" ");
  const wall = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), +t.slice(0, 2), +t.slice(3, 5));
  let ts = wall;
  for (let i = 0; i < 3; i++) { // converge on the zone's offset at that instant (handles DST edges)
    const n = nowIn(tz, new Date(ts));
    const shown = Date.UTC(+n.date.slice(0, 4), +n.date.slice(5, 7) - 1, +n.date.slice(8, 10), +n.time.slice(0, 2), +n.time.slice(3, 5));
    ts += wall - shown;
  }
  return ts;
}

/**
 * Every reminder for one user from a few minutes before `at` to `hours` ahead, as exact instants, for the
 * Android app to schedule as alarms. Same candidates and texts as the web-push cron, so both agree; a
 * reminder whose condition no longer holds (task done, already started...) is left out.
 */
export async function upcomingAlarms(db: D1Database, userId: number, s: Settings, at: Date, hours: number): Promise<AlarmItem[]> {
  if (!s.notify.master) return [];
  const from = at.getTime() - CATCH_UP_MINUTES * 60_000, to = at.getTime() + hours * 3_600_000;
  const first = nowIn(s.tz, at).date;
  const out = new Map<string, AlarmItem>();
  for (let k = 0; k <= Math.ceil(hours / 24) + 1; k++) {
    const today = await computeToday(db, userId, addDays(first, k));
    for (const c of candidatesForDay(userId, s, today, true)) {
      const when = localToEpoch(c.when, s.tz);
      if (when < from || when > to || out.has(c.key)) continue;
      const payload = c.build();
      if (payload) out.set(c.key, { key: c.key, at: when, kind: c.key.slice(0, c.key.indexOf(":")) as AlarmItem["kind"], ...payload });
    }
  }
  return [...out.values()].sort((a, b) => a.at - b.at);
}

/** All pushes due at `at` for users with at least one subscription, excluding already-sent keys. */
export async function planNotifications(db: D1Database, at: Date): Promise<PlannedPush[]> {
  const { results: users } = await db.prepare(
    "SELECT id, settings FROM users u WHERE EXISTS (SELECT 1 FROM push_subs p WHERE p.user_id = u.id)",
  ).all<{ id: number; settings: string }>();
  const planned: PlannedPush[] = [];
  for (const u of users) {
    try {
      planned.push(...(await dueForUser(db, u.id, parseSettings(u.settings), at)));
    } catch (err) {
      console.error(`cron: planning failed for user ${u.id}`, err);
    }
  }
  if (!planned.length) return planned;
  const sent = new Set<string>();
  // Chunked to stay under D1's bound-parameter limit.
  for (let i = 0; i < planned.length; i += 90) {
    const keys = planned.slice(i, i + 90).map((p) => p.key);
    const { results } = await db.prepare(`SELECT key FROM sent_log WHERE key IN (${keys.map(() => "?").join(",")})`)
      .bind(...keys).all<{ key: string }>();
    results.forEach((r) => sent.add(r.key));
  }
  return planned.filter((p) => !sent.has(p.key));
}

const vapidFromEnv = (env: Env): VapidKeys => ({
  publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT,
});

/** Sends one payload to all of a user's devices; drops subscriptions the push service says are gone. */
export async function sendToUser(env: Env, userId: number, payload: PushPayload, ttl: number): Promise<number> {
  const { results: subs } = await env.DB.prepare("SELECT endpoint, p256dh, auth FROM push_subs WHERE user_id = ?")
    .bind(userId).all<StoredSubscription>();
  const vapid = vapidFromEnv(env);
  const statuses = await Promise.all(subs.map(async (sub) => {
    try {
      const status = await sendPush(sub, payload, vapid, ttl);
      if (status === 404 || status === 410) {
        await env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(sub.endpoint).run();
      } else if (status >= 400) {
        console.error(`push: ${status} from ${new URL(sub.endpoint).host}`);
      }
      return status;
    } catch (err) {
      console.error("push: send failed", err);
      return 0;
    }
  }));
  return statuses.filter((s) => s >= 200 && s < 300).length;
}

/**
 * One scheduler tick. With `record` false nothing is written or sent (dev dry run).
 * With `record` true but `send` false, keys are logged without sending (dev dedupe testing).
 */
export async function runCron(env: Env, at: Date, opts = { record: true, send: true }): Promise<PlannedPush[]> {
  if (opts.record) await env.DB.prepare("DELETE FROM sent_log WHERE at < ?").bind(at.getTime() - SENT_LOG_RETENTION_MS).run();
  const planned = await planNotifications(env.DB, at);
  if (!opts.record) return planned;
  const claimed: PlannedPush[] = [];
  for (const p of planned) {
    // Claim the key first; a concurrent run that loses the race sees changes === 0 and skips.
    const r = await env.DB.prepare("INSERT OR IGNORE INTO sent_log (key, at) VALUES (?, ?)").bind(p.key, at.getTime()).run();
    if (r.meta.changes === 1) claimed.push(p);
  }
  if (opts.send) await Promise.all(claimed.map((p) => sendToUser(env, p.userId, p.payload, p.ttl)));
  return claimed;
}
