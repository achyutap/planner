import { ReactNode, useMemo, useState } from "react";
import { AlertTriangle, ChevronRight, Clock, Flag, Plus, Repeat, Zap } from "lucide-react";
import type { Event, EventInput, QuickTask, Subject } from "../../shared/types";
import { addDays, diffDays, eventOccurrences, nowIn, parse, time12 } from "../../shared/dates";
import { invalidate, mutate, useApi } from "../api";
import { useMe } from "../App";
import { Button, Card, Check, Empty, PageHeader, SectionLabel, Spinner, SubjectTag, cx, useToast } from "../ui";
import { EventForm } from "../components/EventForm";
import { QuickTaskForm, type QuickTarget } from "../components/QuickTaskForm";
import { WEEKDAYS, WEEKDAYS_SHORT, monthShort, plural, relDayCap, shortDate, timeRange } from "../today/format";

/** Prep state of the next occurrence (from event.done_occurrences). */
type Prep = { event_id: number; occurrence: string; done: boolean };
type Row = { ev: Event; next: string | null; subject?: Subject; prep?: Prep };
type FormState = { event?: Event; defaults?: Partial<EventInput> } | null;

function nextOccurrence(e: Event, today: string): string | null {
  if (e.kind === "deadline") return e.date;
  return eventOccurrences(e, today, addDays(today, 6))[0] ?? null;
}

const DUE_PILL = "inline-flex h-5 items-center rounded-full px-2";

/** Relative due label + tone. */
function due(next: string, today: string): { text: string; cls: string } {
  const n = diffDays(next, today);
  if (n < 0) return { text: relDayCap(next, today), cls: "text-subtle" };
  if (n === 0) return { text: "Today", cls: DUE_PILL + " bg-danger/[.09] text-danger" };
  if (n === 1) return { text: "Tomorrow", cls: DUE_PILL + " bg-warning/[.11] text-warning" };
  if (n <= 7) return { text: `In ${n} days`, cls: "text-fg" };
  return { text: `In ${n} days`, cls: "text-muted" };
}

export default function Deadlines() {
  const { me } = useMe();
  const toast = useToast();
  const today = nowIn(me.settings.tz).date;
  const events = useApi<Event[]>("/events");
  const subjects = useApi<Subject[]>("/subjects");
  const [form, setForm] = useState<FormState>(null);
  const [showPast, setShowPast] = useState(false);
  const quick = useApi<QuickTask[]>("/quick");
  const [quickForm, setQuickForm] = useState<{ task: QuickTarget | null } | null>(null);
  const [showPastQuick, setShowPastQuick] = useState(false);
  const quickRows = useMemo(() => {
    const all = [...(quick.data ?? [])].sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
    return { upcoming: all.filter((q) => q.date >= today), past: all.filter((q) => q.date < today).reverse() };
  }, [quick.data, today]);
  const toggleQuick = (q: QuickTask) => {
    const status = q.status === "done" ? "pending" : "done";
    quick.setData((prev) => prev?.map((x) => (x.id === q.id ? { ...x, status } : x)));
    mutate(`/entries/-${q.id}/${q.date}`, "PUT", { status }).catch((e) => { toast(e.message, "err"); invalidate(); });
  };
  const quickProps = (q: QuickTask) => ({ q, today, onEdit: () => setQuickForm({ task: q }), onToggle: () => toggleQuick(q) });

  const newDeadline = () => setForm({ defaults: { kind: "deadline", date: addDays(today, 7) } });
  const newWeekly = () => setForm({ defaults: { kind: "weekly", weekday: parse(today).getUTCDay() } });

  const rows = useMemo(() => {
    const subj = new Map((subjects.data ?? []).map((s) => [s.id, s]));
    const all: Row[] = (events.data ?? []).map((ev) => {
      const next = nextOccurrence(ev, today);
      return { ev, next, subject: ev.subject_id != null ? subj.get(ev.subject_id) : undefined, prep: next ? { event_id: ev.id, occurrence: next, done: (ev.done_occurrences ?? []).includes(next) } : undefined };
    });
    const deadlines = all.filter((r) => r.ev.kind === "deadline").sort((a, b) => (a.next ?? "").localeCompare(b.next ?? ""));
    const weekly = all.filter((r) => r.ev.kind === "weekly")
      .sort((a, b) => (a.next ?? "9999").localeCompare(b.next ?? "9999") || a.ev.title.localeCompare(b.ev.title));
    return {
      upcoming: deadlines.filter((r) => r.next && r.next >= today),
      past: deadlines.filter((r) => !r.next || r.next < today).reverse(),
      weeklyActive: weekly.filter((r) => r.next),
      weeklyEnded: weekly.filter((r) => !r.next),
    };
  }, [events.data, subjects.data, today]);

  const togglePrep = (p: Prep) => {
    events.setData((prev) => prev?.map((e) => e.id !== p.event_id ? e : {
      ...e, done_occurrences: p.done ? e.done_occurrences.filter((d) => d !== p.occurrence) : [...e.done_occurrences, p.occurrence],
    }));
    mutate(`/events/${p.event_id}/check/${p.occurrence}`, "PUT", { done: !p.done })
      .catch((e) => { toast(e.message, "err"); invalidate(); });
  };

  const loading = !events.data && !events.error;
  const rowProps = (r: Row) => ({ row: r, today, onEdit: () => setForm({ event: r.ev }), onTogglePrep: togglePrep });

  return (
    <div className="mx-auto max-w-[760px] px-4 py-6 md:px-8 md:py-10">
      <PageHeader title="Deadlines" description="Due dates, weekly classes and quick tasks. They all show up in Today."
        actions={<>
          <Button variant="secondary" onClick={() => setQuickForm({ task: null })}><Zap size={15} strokeWidth={1.75} />Quick task</Button>
          <Button variant="secondary" onClick={newWeekly}><Repeat size={15} strokeWidth={1.75} />Weekly</Button>
          <Button variant="secondary" onClick={newDeadline}><Flag size={15} strokeWidth={1.75} />Deadline</Button>
        </>} />

      {loading && <div className="grid h-40 place-items-center"><Spinner /></div>}
      {events.error && <Empty icon={<AlertTriangle size={20} strokeWidth={1.75} />} title="Couldn't load deadlines">{events.error.message}</Empty>}

      {events.data && (
        <>
          <SectionLabel count={quickRows.upcoming.filter((q) => q.status !== "done").length || undefined}>Quick tasks</SectionLabel>
          {quickRows.upcoming.length === 0 ? (
            <Card className="p-0">
              <Empty icon={<Zap size={20} strokeWidth={1.75} />} title="No upcoming quick tasks"
                action={<Button variant="secondary" onClick={() => setQuickForm({ task: null })}><Plus size={16} strokeWidth={1.75} />Add quick task</Button>}>
                One-off things for a single day at a set time. They can overlap your study slots.
              </Empty>
            </Card>
          ) : (
            <Card className="divide-y divide-line overflow-hidden p-0">
              {quickRows.upcoming.map((q) => <QuickRow key={q.id} {...quickProps(q)} />)}
            </Card>
          )}
          {quickRows.past.length > 0 && (
            <Collapsible label="Past" count={quickRows.past.length} open={showPastQuick} onToggle={() => setShowPastQuick((v) => !v)}>
              <Card className="divide-y divide-line overflow-hidden p-0">
                {quickRows.past.map((q) => <QuickRow key={q.id} {...quickProps(q)} />)}
              </Card>
            </Collapsible>
          )}

          <SectionLabel count={rows.upcoming.length || undefined}>Upcoming deadlines</SectionLabel>
          {rows.upcoming.length === 0 ? (
            <Card className="p-0">
              <Empty icon={<Flag size={20} strokeWidth={1.75} />} title="No upcoming deadlines"
                action={<Button variant="secondary" onClick={newDeadline}><Plus size={16} strokeWidth={1.75} />Add deadline</Button>}>
                Assignments, exams, submissions. Add a prep task and it shows up in Today ahead of time.
              </Empty>
            </Card>
          ) : (
            <Card className="divide-y divide-line overflow-hidden p-0">
              {rows.upcoming.map((r) => <DeadlineRow key={r.ev.id} {...rowProps(r)} />)}
            </Card>
          )}
          {rows.past.length > 0 && (
            <Collapsible label="Past" count={rows.past.length} open={showPast} onToggle={() => setShowPast((v) => !v)}>
              <Card className="divide-y divide-line overflow-hidden p-0">
                {rows.past.map((r) => <DeadlineRow key={r.ev.id} {...rowProps(r)} />)}
              </Card>
            </Collapsible>
          )}

          <SectionLabel count={rows.weeklyActive.length || undefined}>Weekly</SectionLabel>
          {rows.weeklyActive.length === 0 ? (
            <Card className="p-0">
              <Empty icon={<Repeat size={20} strokeWidth={1.75} />} title="No weekly items"
                action={<Button variant="secondary" onClick={newWeekly}><Plus size={16} strokeWidth={1.75} />Add weekly item</Button>}>
                Labs, tutorials or anything that repeats every week.
              </Empty>
            </Card>
          ) : (
            <Card className="divide-y divide-line overflow-hidden p-0">
              {rows.weeklyActive.map((r) => <WeeklyRow key={r.ev.id} {...rowProps(r)} />)}
            </Card>
          )}
          {rows.weeklyEnded.length > 0 && (
            <div className="mt-5">
              <div className="mb-2 px-0.5 text-[12px] font-medium text-subtle">Ended</div>
              <Card className="divide-y divide-line overflow-hidden p-0">
                {rows.weeklyEnded.map((r) => <WeeklyRow key={r.ev.id} {...rowProps(r)} />)}
              </Card>
            </div>
          )}
        </>
      )}

      <EventForm open={!!form} onClose={() => setForm(null)} event={form?.event} defaults={form?.defaults} />
      <QuickTaskForm open={!!quickForm} task={quickForm?.task} date={today} onClose={() => setQuickForm(null)} />
    </div>
  );
}

function Collapsible({ label, count, open, onToggle, children }: { label: string; count: number; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="mt-4">
      <button onClick={onToggle} aria-expanded={open}
        className="-ml-1 inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[12.5px] font-medium text-subtle transition hover:text-fg">
        <ChevronRight size={14} strokeWidth={1.75} className={cx("transition", open && "rotate-90")} />
        {label} <span className="tabular-nums">({count})</span>
      </button>
      {open && <div className="mt-2">{children}</div>}
    </div>
  );
}

/* ───────────────────────── rows ───────────────────────── */

type RowProps = { row: Row; today: string; onEdit: () => void; onTogglePrep: (p: Prep) => void };

function RowShell({ onEdit, block, children, faded }: { onEdit: () => void; block: ReactNode; children: ReactNode; faded?: boolean }) {
  return (
    <div role="button" tabIndex={0} onClick={onEdit} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onEdit())}
      className={cx("flex cursor-pointer gap-4 px-5 py-4 transition hover:bg-hover focus-visible:bg-hover", faded && "opacity-60")}>
      {block}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function DateBlock({ top, main, tint, highlight }: { top: string; main: string; tint?: string; highlight?: boolean }) {
  return (
    <div className={cx("flex h-12 w-11 shrink-0 flex-col items-center justify-center rounded-[10px]", highlight ? "" : "bg-sunken")}
      style={highlight && tint ? { background: `color-mix(in srgb, ${tint} 10%, transparent)` } : undefined}>
      <span className={cx("text-[10px] font-medium uppercase leading-none tracking-[.12em]", highlight ? "" : "text-subtle")} style={highlight && tint ? { color: tint } : undefined}>{top}</span>
      <span className="mt-1 font-display text-[22px] leading-none tabular-nums">{main}</span>
    </div>
  );
}

function MetaLine({ children }: { children: ReactNode }) {
  return <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-subtle">{children}</div>;
}
const Dot = () => <span aria-hidden className="text-line-strong">·</span>;

function PrepLine({ row, today, onToggle }: { row: Row; today: string; onToggle: (p: Prep) => void }) {
  const { ev, next, prep } = row;
  if (!next || (!ev.prep_note && ev.prep_days === 0)) return null;
  const from = addDays(next, -ev.prep_days);
  const color = row.subject?.color ?? "var(--accent)";
  const note = ev.prep_note || "Prepare";
  if (!prep) return null;
  const early = !prep.done && from > today;
  return (
    <div className="mt-2.5 flex items-start gap-2.5" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Check size={18} checked={prep.done} color={color} onChange={() => onToggle(prep)} />
      <div className="min-w-0 pt-px text-[13px] leading-snug">
        <span className={prep.done ? "text-subtle line-through decoration-line-strong" : "text-fg"}>{note}</span>
        {!prep.done && (
          <span className="ml-2 inline-block text-[12px] text-subtle">{early ? `Shows in Today from ${shortDate(from)}` : "In Today"}</span>
        )}
      </div>
    </div>
  );
}

function DeadlineRow({ row, today, onEdit, onTogglePrep }: RowProps) {
  const { ev, next, subject } = row;
  const days = next ? diffDays(next, today) : 0;
  const past = days < 0;
  const d = next ? due(next, today) : null;
  return (
    <RowShell onEdit={onEdit} faded={past}
      block={<DateBlock top={next ? monthShort(next) : "—"} main={next ? String(parse(next).getUTCDate()) : "?"}
        highlight={!past && days <= 1} tint={days === 0 ? "var(--danger)" : "var(--warning)"} />}>
      <div className="flex items-start justify-between gap-3">
        <span className={cx("text-[14px] font-medium leading-snug", past ? "text-muted" : "text-fg")}>{ev.title}</span>
        {d && <span className={cx("shrink-0 pt-px text-[12.5px] font-medium tabular-nums", d.cls)}>{d.text}</span>}
      </div>
      <MetaLine>
        {next && <span>{WEEKDAYS[parse(next).getUTCDay()]}</span>}
        {ev.time && <><Dot /><span className="tabular-nums">{time12(ev.time)}</span></>}
        {subject && <><Dot /><SubjectTag name={subject.name} color={subject.color} className="!text-[12px] !font-normal" /></>}
      </MetaLine>
      {!past && <PrepLine row={row} today={today} onToggle={onTogglePrep} />}
    </RowShell>
  );
}

function WeeklyRow({ row, today, onEdit, onTogglePrep }: RowProps) {
  const { ev, next, subject } = row;
  const wd = ev.weekday ?? 0;
  const days = next ? diffDays(next, today) : null;
  const remaining = next && ev.until_date ? eventOccurrences(ev, today, ev.until_date).length : null;
  return (
    <RowShell onEdit={onEdit} faded={!next}
      block={<DateBlock top="Every" main={WEEKDAYS_SHORT[wd]} highlight={days === 0 || days === 1} tint={subject?.color ?? "var(--accent)"} />}>
      <div className="flex items-start justify-between gap-3">
        <span className="text-[14px] font-medium leading-snug text-fg">{ev.title}</span>
        {next && days != null && days <= 1 && (
          <span className={cx("shrink-0 text-[12.5px] font-medium", DUE_PILL, days === 0 ? "bg-danger/[.09] text-danger" : "bg-warning/[.11] text-warning")}>{days === 0 ? "Today" : "Tomorrow"}</span>
        )}
      </div>
      <MetaLine>
        <span>Every {WEEKDAYS[wd]}</span>
        {ev.time && <><Dot /><span className="inline-flex items-center gap-1 tabular-nums"><Clock size={11} strokeWidth={1.75} />{time12(ev.time)}</span></>}
        {subject && <><Dot /><SubjectTag name={subject.name} color={subject.color} className="!text-[12px] !font-normal" /></>}
      </MetaLine>
      <MetaLine>
        {next ? <span>Next {shortDate(next)}</span> : <span>Ended</span>}
        {ev.until_date && <><Dot /><span>Until {shortDate(ev.until_date)}</span></>}
        {remaining != null && <><Dot /><span>{plural(remaining, "session")} left</span></>}
      </MetaLine>
      <PrepLine row={row} today={today} onToggle={onTogglePrep} />
    </RowShell>
  );
}

function QuickRow({ q, today, onEdit, onToggle }: { q: QuickTask; today: string; onEdit: () => void; onToggle: () => void }) {
  const days = diffDays(q.date, today);
  const past = days < 0;
  const done = q.status === "done";
  const d = due(q.date, today);
  return (
    <RowShell onEdit={onEdit} faded={past || done}
      block={<DateBlock top={monthShort(q.date)} main={String(parse(q.date).getUTCDate())} highlight={!past && !done && days <= 1} tint={days === 0 ? "var(--danger)" : "var(--warning)"} />}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <Check size={18} checked={done} onChange={onToggle} />
          <span className={cx("min-w-0 pt-px text-[14px] font-medium leading-snug", done ? "text-subtle line-through decoration-line-strong" : past ? "text-muted" : "text-fg")}>{q.title}</span>
        </div>
        <span className={cx("shrink-0 pt-px text-[12.5px] font-medium tabular-nums", d.cls)}>{d.text}</span>
      </div>
      <MetaLine>
        <span>{WEEKDAYS[parse(q.date).getUTCDay()]}</span>
        <Dot /><span className="inline-flex items-center gap-1 tabular-nums"><Clock size={11} strokeWidth={1.75} />{timeRange(q.start_time, q.end_time)}</span>
        {q.status === "skipped" && <><Dot /><span>Skipped</span></>}
        {q.status === "partial" && <><Dot /><span>Partly done</span></>}
      </MetaLine>
      {q.note && <div className="mt-1.5 text-[13px] leading-snug text-muted">{q.note}</div>}
    </RowShell>
  );
}
