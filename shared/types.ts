/**
 * SHARED CONTRACT between the Cloudflare Worker (worker/) and the React app (src/).
 * All dates are "YYYY-MM-DD" strings in the user's timezone. All times are "HH:MM" (24h).
 * Weekdays: 0=Sun .. 6=Sat.
 *
 * ───────────────────────── API (all JSON, all under /api, cookie session "sid") ─────────────────────────
 * Errors: non-2xx with { error: string, ...extra }.
 *
 * AUTH
 *   POST /api/auth/register  {username,password}        -> Me          (also sets cookie)
 *   POST /api/auth/login     {username,password}        -> Me          (also sets cookie)
 *   POST /api/auth/logout                               -> {ok:true}
 *   GET  /api/auth/me                                   -> Me          (401 if not logged in)
 *
 * SETTINGS
 *   GET  /api/settings                                  -> Settings
 *   PUT  /api/settings       Partial<Settings>          -> Settings   (deep-merges `notify`)
 *
 * SUBJECTS (calendar columns)
 *   GET    /api/subjects                                -> Subject[]   (ordered by position)
 *   POST   /api/subjects     {name,color?,default_start?,default_end?} -> Subject
 *                                                       (409 {error} if the new default slot makes inheriting topics clash in time)
 *   PATCH  /api/subjects/:id Partial<Subject>           -> Subject
 *   DELETE /api/subjects/:id                            -> {ok:true}   (cascades topics)
 *   POST   /api/subjects/reorder {ids:number[]}         -> Subject[]
 *
 * TOPICS (segments of a subject column)
 *   GET    /api/topics?from&to                          -> Topic[]     (topics intersecting range; no params = all)
 *   POST   /api/topics       TopicInput                 -> Topic       (409 {error, conflict:Topic} if it overlaps another topic of the SAME subject,
 *                                                                       or if its time slot overlaps ANY other topic's slot on a shared day >= today)
 *                             start_time/end_time null -> the topic uses its subject's default slot (time_inherited)
 *   PATCH  /api/topics/:id   Partial<TopicInput>        -> Topic       (same 409 rule)
 *   DELETE /api/topics/:id                              -> {ok:true}
 *   POST   /api/topics/:id/shift {from:date, by?:number}-> Topic[]     AUTO-SHIFT: moves the topic's remaining study days
 *                                                                       (from `from` onward) later by `by` (default 1) study days,
 *                                                                       and pushes later topics of the same subject if they'd collide.
 *                                                                       Returns all changed topics.
 *
 * DAY ENTRIES (one per topic per study day; missing row == default pending entry)
 *   GET  /api/entries?from&to                           -> DayEntry[]
 *   PUT  /api/entries/:topicId/:date  Partial<DayEntryFields> -> DayEntry   (upsert)
 *
 * EVENTS (deadlines + weekly items like labs)
 *   GET    /api/events                                  -> Event[]
 *   POST   /api/events       EventInput                 -> Event
 *   PATCH  /api/events/:id   Partial<EventInput>        -> Event
 *   DELETE /api/events/:id                              -> {ok:true}
 *   PUT    /api/events/:id/check/:occurrence {done:boolean} -> {ok:true}  (ticks the prep task of that occurrence)
 *
 * QUICK TASKS (one-off task on one day with its own time slot; may overlap anything)
 *   GET    /api/quick?from&to                           -> QuickTask[]
 *   POST   /api/quick       QuickTaskInput              -> QuickTask   (400 if date is before the user's today)
 *   PATCH  /api/quick/:id   Partial<QuickTaskInput>     -> QuickTask   (can't be moved to a past day)
 *   DELETE /api/quick/:id                               -> {ok:true}
 *   In Today they appear as TaskItems with quick_id set and topic_id = -quick_id, so
 *   PUT /api/entries/-<quick_id>/<date> updates their status / started / notes / minutes (push actions use this).
 *
 * TODAY
 *   GET  /api/today?date=YYYY-MM-DD (default: user's today)  -> TodayResponse
 *
 * CALENDAR (convenience bundle)
 *   GET  /api/calendar?from&to                          -> CalendarBundle
 *
 * PUSH
 *   GET  /api/push/key                                  -> {publicKey: string}  (base64url VAPID public key)
 *   POST /api/push/subscribe   PushSubscriptionJSON     -> {ok:true}
 *   POST /api/push/unsubscribe {endpoint}               -> {ok:true}
 *   POST /api/push/test                                 -> {sent:number}
 *
 * BACKUP / SHARE
 *   GET  /api/export                                    -> ExportFile
 *   POST /api/import {file:ExportFile, mode:"merge"|"replace"} -> {ok:true, subjects:number, topics:number, events:number}
 */

export type Status = "pending" | "done" | "partial" | "skipped";
export type CarryState = "open" | "done" | "dismissed";

export interface Me {
  user: { id: number; username: string };
  settings: Settings;
}

export interface NotifyToggles {
  master: boolean;   // all notifications on/off
  digest: boolean;   // full task list at each digestTimes entry
  preTask: boolean;  // leadMinutes before a topic slot starts
  nag: boolean;      // nagAfterMinutes after start if not started/done
  checkin: boolean;  // at slot end, ask Done/Partial/Skip
  events: boolean;   // deadline / weekly-item reminders
}

export interface Settings {
  tz: string;              // IANA, default "Asia/Kolkata"
  digestTimes: string[];   // e.g. ["06:00","17:00"]
  leadMinutes: number;     // default 5
  nagAfterMinutes: number; // default 10
  notify: NotifyToggles;   // all default true
  theme: "dark" | "light" | "system"; // default "dark"
  style: "mono" | "satin";  // visual style, default "satin"
  tourDone: boolean;       // finished or skipped the first-run tutorial
  dragHintDone: boolean;   // dismissed the "drag subjects to reorder" tip (shown once there are 2+ subjects)
}

export interface Subject {
  id: number;
  name: string;
  color: string;      // hex
  position: number;
  archived: boolean;
  default_start: string | null; // default daily slot "HH:MM" for topics that don't set their own time
  default_end: string | null;
}

export interface TopicInput {
  subject_id: number;
  title: string;
  start_date: string;
  days: number;              // number of STUDY days (skipped weekdays don't count)
  skip_weekdays: number[];   // weekdays with no study
  start_time: string | null; // "18:00"
  end_time: string | null;   // "20:00"
  default_note: string;      // reminder text used when a day has no goal
}

export interface Topic extends TopicInput {
  id: number;
  end_date: string;          // last study day (computed by server via shared/dates.ts topicDates)
  extra_skips: string[];     // specific dates excluded from study days (set by auto-shift). Server-managed.
  /**
   * true when the topic has no time of its own and start_time/end_time above are the subject's default slot.
   * When editing such a topic, send start_time/end_time null to keep following the subject default.
   */
  time_inherited: boolean;
}

export interface DayEntryFields {
  status: Status;
  goal: string;      // specific goal for that day ('' = use topic.default_note)
  notes: string;     // what I did
  minutes: number;   // actual minutes studied
  started: boolean;  // tapped "Started"
  carry: CarryState; // for leftover work shown in later days' "extra" section
}

export interface DayEntry extends DayEntryFields {
  topic_id: number;
  date: string;
}

export interface EventInput {
  subject_id: number | null;
  title: string;
  kind: "deadline" | "weekly";
  date: string | null;       // deadline: the due date
  weekday: number | null;    // weekly: day of week
  time: string | null;       // optional time of event
  prep_days: number;         // show prep task this many days before (default 1; 0 = only on the day)
  prep_note: string;         // e.g. "Write lab record"
  until_date: string | null; // weekly: stop after this date (null = forever)
}

export interface Event extends EventInput {
  id: number;
  done_occurrences: string[]; // occurrence dates whose prep task is ticked. Server-managed.
}

export interface QuickTaskInput {
  date: string;
  title: string;
  start_time: string;
  end_time: string;
  note: string;              // optional detail, shown like a topic day's goal
}

export interface QuickTask extends QuickTaskInput {
  id: number;
  status: Status;
  notes: string;
  minutes: number;
  started: boolean;
}

/** A scheduled topic-day (or a quick task, see quick_id) as shown in lists. */
export interface TaskItem {
  /** Set for a quick task: then topic_id is -quick_id and subject_* describe no real subject. */
  quick_id?: number;
  topic_id: number;
  subject_id: number;
  subject_name: string;
  color: string;
  topic_title: string;
  date: string;              // the study day this task belongs to
  start_time: string | null;
  end_time: string | null;
  text: string;              // goal if set, else default_note
  is_default: boolean;       // true when text came from default_note
  day_index: number;         // 1-based: "Day 3 of 8"
  day_count: number;
  entry: DayEntry;           // effective entry (defaults filled if no row)
}

/** Leftover work from an earlier day (skipped / partial / never marked). Does NOT extend the topic. */
export interface ExtraItem extends TaskItem {
  reason: "skipped" | "partial" | "missed";
}

/** Prep task for an upcoming event occurrence; counts as a task for today. */
export interface PrepItem {
  event_id: number;
  title: string;
  kind: "deadline" | "weekly";
  subject_id: number | null;
  subject_name: string | null;
  color: string | null;
  occurrence: string;        // the event's date
  time: string | null;
  days_until: number;        // 0 = today, 1 = tomorrow ...
  prep_note: string;
  done: boolean;
}

export interface TodayResponse {
  date: string;
  tasks: TaskItem[];         // today's scheduled topic-days, sorted by start_time (nulls last)
  extras: ExtraItem[];       // leftover work from the previous 14 days with carry='open', newest first
  prep: PrepItem[];          // event occurrences within their prep window (incl. today), sorted by occurrence
}

export interface CalendarBundle {
  subjects: Subject[];
  topics: Topic[];
  entries: DayEntry[];
  events: Event[];
}

export interface ExportFile {
  app: "planner" | "study-planner"; // "study-planner": backups made before the rename
  version: 1;
  exported_at: string;
  settings: Settings;
  subjects: Subject[];
  topics: Topic[];      // subject_id refers to subjects[].id in this file
  entries: DayEntry[];  // topic_id refers to topics[].id in this file
  events: Event[];
  quick?: QuickTask[];  // missing in backups made before quick tasks existed
}

/**
 * PUSH PAYLOAD (JSON string inside each web push message). The service worker (public/sw.js) shows it.
 *   { title, body, tag, url?, actions?: {action, title}[], data?: { topic_id?, date?, event_id?, occurrence? } }
 * Action ids the service worker understands:
 *   "done" | "partial" | "skip" | "start"  -> PUT /api/entries/:topic_id/:date
 *       done -> {status:"done"}, partial -> {status:"partial"}, skip -> {status:"skipped"}, start -> {started:true}
 *   "prep-done" -> PUT /api/events/:event_id/check/:occurrence {done:true}
 */
export interface PushPayload {
  title: string;
  body: string;
  tag: string;
  url?: string;
  actions?: { action: string; title: string }[];
  data?: { topic_id?: number; date?: string; event_id?: number; occurrence?: string };
}

/** A reminder at an exact instant, for the Android app to ring as an alarm (GET /api/alarms). */
export interface AlarmItem extends PushPayload {
  key: string;   // stable id, same as the web-push dedupe key
  at: number;    // epoch ms
  kind: "digest" | "pre" | "nag" | "checkin" | "event" | "prep";
}

export const DEFAULT_SETTINGS: Settings = {
  tz: "Asia/Kolkata",
  digestTimes: ["06:00"],
  leadMinutes: 5,
  nagAfterMinutes: 10,
  notify: { master: true, digest: true, preTask: true, nag: true, checkin: true, events: true },
  theme: "dark",
  style: "satin",
  tourDone: false,
  dragHintDone: false,
};

/** Refined, slightly desaturated palette that reads well on dark and light surfaces. */
export const SUBJECT_COLORS = [
  "#8b9cf4", // periwinkle
  "#e98aa6", // rose
  "#4fc1a6", // teal
  "#e6b25c", // amber
  "#b391f2", // violet
  "#ef8b6e", // coral
  "#79c27e", // green
  "#62b3e8", // sky
  "#d5a27a", // tan
  "#9aa3b5", // slate
];
