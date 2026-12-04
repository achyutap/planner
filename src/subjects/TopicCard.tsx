import { useState } from "react";
import { ChevronRight, Clock, NotebookPen, Pencil } from "lucide-react";
import type { DayEntry, Subject } from "../../shared/types";
import { parse } from "../../shared/dates";
import { Badge, IconButton, cx } from "../ui";
import { EntryMap, TopicStat, getEntry } from "../progress/stats";
import { WEEKDAYS_SHORT, dateSpan, dayMonth, fmtMinutes, plural, shortDate, timeRange } from "../today/format";
import { StatusIcon, dayState, dayStateLabel } from "../today/status";

const PHASE = {
  current: { label: "In progress", tone: "accent" as const },
  upcoming: { label: "Upcoming", tone: "neutral" as const },
  past: { label: "Finished", tone: "success" as const },
};

/** One topic on a subject's timeline, with its day-by-day journal. */
export function TopicCard({ stat, subject, entries, today, onEdit, onOpenDay, last }: {
  stat: TopicStat; subject: Subject; entries: EntryMap; today: string; last: boolean;
  onEdit: () => void; onOpenDay: (date: string, entry: DayEntry) => void;
}) {
  const { topic, dates, phase } = stat;
  const [open, setOpen] = useState(phase === "current");
  const [showFuture, setShowFuture] = useState(false);
  const pastDays = dates.filter((d) => d <= today);
  const futureDays = dates.filter((d) => d > today);
  const total = dates.length;
  const doneFrac = total ? (stat.done + stat.partial * 0.5) / total : 0;
  const elapsedFrac = total ? stat.elapsed / total : 0;

  return (
    <div className="relative pl-7">
      {/* timeline rail */}
      {!last && <span aria-hidden className="absolute -bottom-3 left-[7px] top-7 w-px bg-line-strong" />}
      <span aria-hidden className={cx("absolute left-[2px] top-[17px] h-[11px] w-[11px] rounded-full border-2", phase === "current" && "ring-4")}
        style={{
          borderColor: subject.color,
          background: phase === "past" ? subject.color : phase === "current" ? `color-mix(in srgb, ${subject.color} 45%, var(--app))` : "var(--app)",
          ["--tw-ring-color" as string]: `color-mix(in srgb, ${subject.color} 18%, transparent)`,
        }} />

      <div className={cx("rounded-xl border bg-surface shadow-[0_1px_2px_rgb(0_0_0/.04)]", phase === "current" ? "border-line-strong" : "border-line")}>
        <div className="px-4 pb-3.5 pt-3">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[14px] font-semibold tracking-tight">{topic.title}</span>
                <Badge tone={PHASE[phase].tone}>{PHASE[phase].label}</Badge>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[12px] text-subtle">
                <span>{total ? dateSpan(dates[0], dates[total - 1]) : "No study days"}</span>
                {topic.start_time && <><span className="text-line-strong">·</span><span className="tabular-nums">{timeRange(topic.start_time, topic.end_time)}</span></>}
                {topic.skip_weekdays.length > 0 && (
                  <><span className="text-line-strong">·</span><span>No {topic.skip_weekdays.slice().sort().map((w) => WEEKDAYS_SHORT[w]).join(", ")}</span></>
                )}
              </div>
            </div>
            <IconButton label="Edit topic" onClick={onEdit} className="-mr-1.5 -mt-0.5"><Pencil size={14} strokeWidth={1.75} /></IconButton>
          </div>

          {/* progress */}
          <div className="mt-3">
            <div className="relative h-1 overflow-hidden rounded-full bg-active">
              <div className="absolute inset-y-0 left-0 rounded-full bg-line-strong" style={{ width: `${elapsedFrac * 100}%` }} />
              <div className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500" style={{ width: `${doneFrac * 100}%`, background: subject.color }} />
            </div>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-subtle tabular-nums">
              <span className="font-medium text-muted">{stat.done}/{total} days done</span>
              {stat.partial > 0 && <span>{stat.partial} partial</span>}
              {stat.skipped > 0 && <span>{stat.skipped} skipped</span>}
              {stat.missed > 0 && <span className="text-warning">{stat.missed} missed</span>}
              {phase !== "past" && <span>{plural(stat.remaining, "day")} left</span>}
              {stat.minutes > 0 && <span className="inline-flex items-center gap-1"><Clock size={12} strokeWidth={1.75} />{fmtMinutes(stat.minutes)}</span>}
            </div>
          </div>

          {topic.default_note && (
            <p className="mt-3 rounded-lg bg-sunken px-3 py-2 text-[12.5px] leading-relaxed text-muted"><span className="mr-1.5 text-[10.5px] font-medium uppercase tracking-[.05em] text-subtle">Default</span>{topic.default_note}</p>
          )}
        </div>

        {/* journal */}
        {total > 0 && (
          <div className="border-t border-line">
            <button onClick={() => setOpen((v) => !v)} aria-expanded={open}
              className={cx("flex w-full items-center gap-1.5 px-4 py-2.5 text-left text-[12.5px] font-medium text-muted transition hover:bg-hover hover:text-fg", !open && "rounded-b-xl")}>
              <ChevronRight size={14} strokeWidth={1.75} className={cx("text-subtle transition", open && "rotate-90")} />
              Journal
              <span className="font-normal text-subtle">{pastDays.length ? `· ${plural(pastDays.length, "day")} so far` : `· starts ${shortDate(dates[0])}`}</span>
            </button>
            {open && (
              <div className="divide-y divide-line border-t border-line">
                {pastDays.map((d) => (
                  <JournalRow key={d} date={d} index={dates.indexOf(d) + 1} entry={getEntry(entries, topic.id, d)}
                    defaultNote={topic.default_note} today={today} onOpen={onOpenDay} />
                ))}
                {futureDays.length > 0 && (showFuture ? futureDays.map((d) => (
                  <JournalRow key={d} date={d} index={dates.indexOf(d) + 1} entry={getEntry(entries, topic.id, d)}
                    defaultNote={topic.default_note} today={today} onOpen={onOpenDay} />
                )) : (
                  <button onClick={() => setShowFuture(true)}
                    className="block w-full rounded-b-xl px-4 py-2.5 text-left text-[12.5px] text-subtle transition hover:bg-hover hover:text-fg">
                    Show {plural(futureDays.length, "upcoming day")} to set goals ahead
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function JournalRow({ date, index, entry, defaultNote, today, onOpen }: {
  date: string; index: number; entry: DayEntry; defaultNote: string; today: string; onOpen: (date: string, entry: DayEntry) => void;
}) {
  const state = dayState(entry.status, date, today);
  const isToday = date === today;
  const text = entry.goal || defaultNote;
  return (
    <button onClick={() => onOpen(date, entry)}
      className="grid w-full grid-cols-[64px_16px_1fr] gap-x-3 px-4 py-2.5 text-left transition last:rounded-b-xl hover:bg-hover">
      <div className="pt-px">
        <div className={cx("text-[12.5px] font-medium tabular-nums", isToday ? "text-accent" : "text-fg")}>{isToday ? "Today" : dayMonth(date)}</div>
        <div className="text-[11px] text-subtle">{WEEKDAYS_SHORT[parse(date).getUTCDay()]} · Day {index}</div>
      </div>
      <div className="pt-[3px]" title={dayStateLabel(state)}><StatusIcon state={state} /></div>
      <div className="min-w-0">
        <div className="flex items-start justify-between gap-3">
          <span className={cx("text-[13px] leading-relaxed", entry.goal ? "text-fg" : "text-subtle", state === "skipped" && "line-through decoration-line-strong")}>
            {text || <span className="text-subtle">No goal set</span>}
          </span>
          {entry.minutes > 0 && (
            <span className="mt-[3px] inline-flex shrink-0 items-center gap-1 text-[11.5px] text-subtle tabular-nums">
              <Clock size={11} strokeWidth={1.75} />{fmtMinutes(entry.minutes)}
            </span>
          )}
        </div>
        {entry.notes && (
          <div className="mt-1 flex gap-1.5 text-[12.5px] leading-relaxed text-muted">
            <NotebookPen size={12} strokeWidth={1.75} className="mt-[3px] shrink-0 text-subtle" />
            <span className="whitespace-pre-wrap">{entry.notes}</span>
          </div>
        )}
      </div>
    </button>
  );
}
