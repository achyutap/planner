/** The "Today" view, shared by GET /api/today and the notification cron. */
import { addDays, diffDays, eventOccurrences, topicDates } from "../shared/dates";
import type { DayEntry, ExtraItem, PrepItem, Subject, TaskItem, Topic, TodayResponse } from "../shared/types";
import { type EntryRow, TOPIC_SELECT, defaultEntry, listEvents, listSubjects, toEntry, toTopic, type TopicRow } from "./db";
import { listQuick, quickTaskItem } from "./quick";

const EXTRA_LOOKBACK_DAYS = 14;
const MAX_PREP_DAYS = 30; // matches the prep_days validation limit

const byStartTime = (a: TaskItem, b: TaskItem) =>
  (a.start_time ?? "99:99").localeCompare(b.start_time ?? "99:99") || a.subject_name.localeCompare(b.subject_name);

/**
 * Archived subjects are hidden: their topics and events produce no tasks, extras, prep or notifications.
 * `realToday` (the user's actual date): when viewing a future day there is no carried-over work yet:
 * carry-over is only known once a day has passed, so it can't be predicted ahead.
 */
export async function computeToday(db: D1Database, userId: number, date: string, realToday?: string): Promise<TodayResponse> {
  const future = realToday !== undefined && date > realToday;
  const lookbackStart = addDays(date, -EXTRA_LOOKBACK_DAYS);
  const [subjects, topicRes, entryRes, events, checkRes, quick] = await Promise.all([
    listSubjects(db, userId),
    db.prepare(`${TOPIC_SELECT} WHERE t.user_id = ? AND t.start_date <= ? AND t.end_date >= ?`)
      .bind(userId, date, lookbackStart).all<TopicRow>(),
    db.prepare(
      `SELECT e.* FROM day_entries e JOIN topics t ON t.id = e.topic_id
       WHERE t.user_id = ? AND t.start_date <= ? AND t.end_date >= ? AND e.date BETWEEN ? AND ?`,
    ).bind(userId, date, lookbackStart, lookbackStart, date).all<EntryRow>(),
    listEvents(db, userId),
    db.prepare(
      `SELECT c.event_id, c.occurrence FROM event_checks c JOIN events e ON e.id = c.event_id
       WHERE e.user_id = ? AND c.done = 1 AND c.occurrence BETWEEN ? AND ?`,
    ).bind(userId, date, addDays(date, MAX_PREP_DAYS)).all<{ event_id: number; occurrence: string }>(),
    listQuick(db, userId, { from: date, to: date }),
  ]);

  const activeSubjects = new Map<number, Subject>(subjects.filter((s) => !s.archived).map((s) => [s.id, s]));
  const entries = new Map<string, DayEntry>(entryRes.results.map((r) => [`${r.topic_id}|${r.date}`, toEntry(r)]));
  const entryFor = (topicId: number, d: string) => entries.get(`${topicId}|${d}`) ?? defaultEntry(topicId, d);

  const tasks: TaskItem[] = [];
  const extras: ExtraItem[] = [];
  for (const topic of topicRes.results.map(toTopic)) {
    const subject = activeSubjects.get(topic.subject_id);
    if (!subject) continue;
    const dates = topicDates(topic);
    dates.forEach((d, i) => {
      if (d === date) {
        tasks.push(taskItem(topic, subject, d, i, dates.length, entryFor(topic.id, d)));
      } else if (!future && d >= lookbackStart && d < date) {
        const entry = entryFor(topic.id, d);
        if (entry.carry !== "open" || entry.status === "done") return;
        const reason = entry.status === "skipped" ? "skipped" : entry.status === "partial" ? "partial" : "missed";
        extras.push({ ...taskItem(topic, subject, d, i, dates.length, entry), reason });
      }
    });
  }
  tasks.push(...quick.map(quickTaskItem));
  tasks.sort(byStartTime);
  extras.sort((a, b) => b.date.localeCompare(a.date) || byStartTime(a, b));

  const checked = new Set(checkRes.results.map((r) => `${r.event_id}|${r.occurrence}`));
  const prep: PrepItem[] = [];
  for (const e of events) {
    const subject = e.subject_id == null ? null : activeSubjects.get(e.subject_id);
    if (subject === undefined) continue; // belongs to an archived subject
    for (const occurrence of eventOccurrences(e, date, addDays(date, e.prep_days))) {
      prep.push({
        event_id: e.id, title: e.title, kind: e.kind, subject_id: e.subject_id,
        subject_name: subject?.name ?? null, color: subject?.color ?? null,
        occurrence, time: e.time, days_until: diffDays(occurrence, date), prep_note: e.prep_note,
        done: checked.has(`${e.id}|${occurrence}`),
      });
    }
  }
  prep.sort((a, b) => a.occurrence.localeCompare(b.occurrence) || (a.time ?? "99:99").localeCompare(b.time ?? "99:99"));

  return { date, tasks, extras, prep };
}

function taskItem(topic: Topic, subject: Subject, date: string, index: number, count: number, entry: DayEntry): TaskItem {
  return {
    topic_id: topic.id, subject_id: subject.id, subject_name: subject.name, color: subject.color,
    topic_title: topic.title, date, start_time: topic.start_time, end_time: topic.end_time,
    text: entry.goal || topic.default_note, is_default: !entry.goal,
    day_index: index + 1, day_count: count, entry,
  };
}
