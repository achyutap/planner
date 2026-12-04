import { useMemo, useState } from "react";
import { AlertTriangle, ChartNoAxesColumn, ChevronRight, Info } from "lucide-react";
import type { CalendarBundle, Subject } from "../../shared/types";
import { addDays, nowIn } from "../../shared/dates";
import { useApi } from "../api";
import { go, useMe } from "../App";
import { Button, Card, Empty, PageHeader, Popover, SectionLabel, Spinner, cx } from "../ui";
import { DayAgg, Heatmap } from "../progress/Heatmap";
import { SCORE, TopicStat, entryMap, getEntry, pct, topicStat } from "../progress/stats";
import { fmtMinutes, plural, shortDate } from "../today/format";

const STREAK_HELP =
  "A day counts when it had study planned and every task was marked done or partial. " +
  "Days with nothing planned don't break a streak. Today only breaks it once it's over.";

export default function Progress() {
  const { me } = useMe();
  const today = nowIn(me.settings.tz).date;
  const from = addDays(today, -365);
  const to = addDays(today, 60);
  const { data, error } = useApi<CalendarBundle>(`/calendar?from=${from}&to=${to}`);

  const model = useMemo(() => {
    if (!data) return null;
    const em = entryMap(data.entries);
    const stats = data.topics.map((t) => topicStat(t, em, today));

    // per-day aggregation of topic-days (only within the fetched window)
    const days = new Map<string, DayAgg>();
    for (const s of stats) {
      for (const d of s.dates) {
        if (d < from || d > today) continue;
        const e = getEntry(em, s.topic.id, d);
        const a = days.get(d) ?? { total: 0, done: 0, partial: 0, skipped: 0, score: 0 };
        a.total++;
        a.score += SCORE[e.status];
        if (e.status === "done") a.done++;
        if (e.status === "partial") a.partial++;
        if (e.status === "skipped") a.skipped++;
        days.set(d, a);
      }
    }

    let elapsed = 0, score = 0, minutes = 0, planned = 0;
    for (const s of stats) { elapsed += s.elapsed; score += s.score; minutes += s.minutes; planned += s.plannedMinutes; }

    // streaks
    const qualifies = (a: DayAgg) => a.done + a.partial === a.total;
    const sorted = [...days.keys()].sort();
    let best = 0, run = 0;
    for (const d of sorted) {
      const a = days.get(d)!;
      if (qualifies(a)) best = Math.max(best, ++run);
      else if (d !== today) run = 0;
    }
    let current = 0;
    for (let i = sorted.length - 1; i >= 0; i--) {
      const d = sorted[i], a = days.get(d)!;
      if (qualifies(a)) current++;
      else if (d === today) continue;
      else break;
    }

    // last 7 days
    let wkTotal = 0, wkScore = 0;
    for (let i = 0; i < 7; i++) {
      const d = addDays(today, -i);
      const a = days.get(d);
      if (!a || (d === today && a.score === 0)) continue; // today counts once something is ticked
      wkTotal += a.total; wkScore += a.score;
    }

    const bySubject = new Map<number, TopicStat[]>();
    for (const s of stats) {
      const arr = bySubject.get(s.topic.subject_id) ?? [];
      arr.push(s);
      bySubject.set(s.topic.subject_id, arr);
    }
    for (const arr of bySubject.values()) arr.sort((a, b) => a.topic.start_date.localeCompare(b.topic.start_date));

    const active = stats.filter((s) => s.phase === "current").sort((a, b) => a.topic.end_date.localeCompare(b.topic.end_date));
    return { stats, days, elapsed, score, minutes, planned, best, current, wkTotal, wkScore, bySubject, active };
  }, [data, today, from]);

  const subjects = useMemo(() => new Map((data?.subjects ?? []).map((s) => [s.id, s])), [data]);

  return (
    <div className="mx-auto max-w-[760px] px-5 py-8 md:px-10 md:py-12">
      <PageHeader title="Progress" description="How your planned study days are going. Done counts as 1, partial as ½." />

      {error && <Empty icon={<AlertTriangle size={20} strokeWidth={1.6} />} title="Couldn't load progress">{error.message}</Empty>}
      {!data && !error && <div className="grid h-40 place-items-center"><Spinner /></div>}

      {model && model.stats.length === 0 && (
        <Card className="p-0">
          <Empty icon={<ChartNoAxesColumn size={20} strokeWidth={1.6} />} title="Nothing to measure yet"
            action={<Button variant="secondary" onClick={() => go("calendar")}>Open calendar</Button>}>
            Plan a few topics on the calendar and your progress shows up here.
          </Empty>
        </Card>
      )}

      {model && model.stats.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
            <Stat delay={0} label="Completion" value={model.elapsed ? `${pct(model.score, model.elapsed)}%` : "—"}
              sub={model.elapsed ? `${fmtNum(model.score)} of ${plural(model.elapsed, "study day")}` : "No past study days yet"} />
            <Stat delay={30} label="Last 7 days" value={model.wkTotal ? `${pct(model.wkScore, model.wkTotal)}%` : "—"}
              sub={model.wkTotal ? `${fmtNum(model.wkScore)} of ${plural(model.wkTotal, "task")}` : "Nothing planned"} />
            <Stat delay={60} label="Streak" value={plural(model.current, "day")} sub={`Best ${plural(model.best, "day")}`} help={STREAK_HELP} />
            <Stat delay={90} label="Time logged" value={model.minutes ? fmtMinutes(model.minutes) : "0m"}
              sub={model.planned ? `of ${fmtMinutes(model.planned)} planned` : "Log minutes in day notes"} />
          </div>

          <SectionLabel>Activity</SectionLabel>
          <Card className="p-5 md:p-6"><Heatmap days={model.days} today={today} /></Card>

          {model.active.length > 0 && (
            <>
              <SectionLabel count={model.active.length}>Active topics</SectionLabel>
              <Card className="divide-y divide-line overflow-hidden p-0">
                {model.active.map((s) => {
                  const subj = subjects.get(s.topic.subject_id);
                  const frac = s.dates.length ? (s.done + s.partial / 2) / s.dates.length : 0;
                  return (
                    <button key={s.topic.id} onClick={() => go("subjects", String(s.topic.subject_id))}
                      className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-hover">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: subj?.color }} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13.5px]">{s.topic.title}</div>
                        <div className="mt-0.5 text-[12px] text-subtle">{subj?.name} · ends {shortDate(s.topic.end_date)}</div>
                      </div>
                      <div className="hidden w-24 sm:block"><Bar frac={frac} back={s.dates.length ? s.elapsed / s.dates.length : 0} color={subj?.color ?? "var(--accent)"} /></div>
                      <div className="w-16 text-right">
                        <div className="font-display text-[20px] leading-none tabular-nums">{s.remaining}</div>
                        <div className="mt-1 text-[11px] text-subtle">{s.remaining === 1 ? "day left" : "days left"}</div>
                      </div>
                    </button>
                  );
                })}
              </Card>
            </>
          )}

          <SectionLabel>By subject</SectionLabel>
          <Card className="divide-y divide-line overflow-hidden p-0">
            {data!.subjects.filter((s) => model.bySubject.has(s.id))
              .map((s) => <SubjectRow key={s.id} subject={s} stats={model.bySubject.get(s.id)!} />)}
          </Card>
          <p className="mt-2.5 flex items-center gap-3 px-0.5 text-[12px] text-subtle">
            <span className="inline-flex items-center gap-1.5"><span className="h-px w-3 bg-fg/60" />Done</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-px w-3 bg-line-strong" />Days passed</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-px w-3 bg-line" />Planned</span>
          </p>
        </>
      )}
    </div>
  );
}

const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function Stat({ label, value, sub, help, delay = 0 }: { label: string; value: string; sub: string; help?: string; delay?: number }) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <Card className="animate-rise px-4 py-4" style={{ animationDelay: `${delay}ms` }}>
      <div className="flex items-center gap-1 text-[11px] uppercase tracking-[.14em] text-subtle">
        {label}
        {help && (
          <>
            <button ref={setAnchor} type="button" aria-label="How streaks work" onClick={() => setOpen((v) => !v)}
              className="grid h-4 w-4 place-items-center rounded text-subtle transition hover:text-fg">
              <Info size={12} strokeWidth={1.6} />
            </button>
            <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} width={260}>
              <p className="px-2 py-1.5 text-[12.5px] leading-relaxed text-muted">{help}</p>
            </Popover>
          </>
        )}
      </div>
      <div className="mt-2.5 font-display text-[38px] leading-none tabular-nums">{value}</div>
      <div className="mt-2 truncate text-[12px] text-muted tabular-nums">{sub}</div>
    </Card>
  );
}

function Bar({ frac, color, back }: { frac: number; color: string; back?: number }) {
  return (
    <div className="relative h-[3px] overflow-hidden rounded-full bg-sunken">
      {back != null && <div className="absolute inset-y-0 left-0 rounded-full bg-line-strong" style={{ width: `${Math.min(1, back) * 100}%` }} />}
      <div className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500" style={{ width: `${Math.min(1, frac) * 100}%`, background: color }} />
    </div>
  );
}

function SubjectRow({ subject, stats }: { subject: Subject; stats: TopicStat[] }) {
  const [open, setOpen] = useState(false);
  const total = stats.reduce((n, s) => n + s.dates.length, 0);
  const elapsed = stats.reduce((n, s) => n + s.elapsed, 0);
  const score = stats.reduce((n, s) => n + s.score, 0);
  const done = stats.reduce((n, s) => n + s.done, 0);
  const minutes = stats.reduce((n, s) => n + s.minutes, 0);
  return (
    <div>
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="block w-full px-4 py-4 text-left transition hover:bg-hover">
        <div className="flex items-center gap-2.5">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: subject.color }} />
          <span className="min-w-0 flex-1 truncate text-[14px]">{subject.name}</span>
          <span className="font-display text-[20px] leading-none tabular-nums">{elapsed ? `${pct(score, elapsed)}%` : "—"}</span>
          <ChevronRight size={14} strokeWidth={1.6} className={cx("text-subtle transition", open && "rotate-90")} />
        </div>
        <div className="mt-2.5 pl-[18px] pr-6">
          <Bar frac={total ? score / total : 0} back={total ? elapsed / total : 0} color={subject.color} />
          <div className="mt-1.5 flex flex-wrap gap-x-1.5 text-[12px] text-subtle tabular-nums">
            <span>{done} of {total} days done</span>
            {minutes > 0 && <><span className="text-line-strong">·</span><span>{fmtMinutes(minutes)} logged</span></>}
            <span className="text-line-strong">·</span><span>{plural(stats.length, "topic")}</span>
          </div>
        </div>
      </button>
      {open && (
        <div className="border-t border-line bg-sunken/50 py-1">
          {stats.map((s) => (
            <div key={s.topic.id} className="py-2 pl-[34px] pr-10">
              <div className="flex items-center gap-2 text-[13px]">
                <span className="min-w-0 flex-1 truncate text-muted">{s.topic.title}</span>
                <span className="shrink-0 text-[12px] text-subtle tabular-nums">
                  {s.done}/{s.dates.length}
                  {s.phase === "current" && ` · ${s.remaining} left`}
                  {s.phase === "upcoming" && ` · starts ${shortDate(s.topic.start_date)}`}
                </span>
              </div>
              <div className="mt-1.5">
                <Bar frac={s.dates.length ? (s.done + s.partial / 2) / s.dates.length : 0}
                  back={s.dates.length ? s.elapsed / s.dates.length : 0} color={subject.color} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
