import { ReactNode, useState } from "react";
import {
  CalendarCheck, Check as CheckIcon, Clock, Contrast, CornerDownRight, Flag, MoreHorizontal, NotebookPen, Play, Repeat,
  SkipForward, Undo2, X,
} from "lucide-react";
import type { DayEntryFields, ExtraItem, PrepItem, TaskItem } from "../../shared/types";
import { diffDays, time12 } from "../../shared/dates";
import { Badge, Check, IconButton, Menu, MenuItem, SubjectChip, cx } from "../ui";
import { WEEKDAYS, fmtMinutes, shortDate } from "./format";

const I = { size: 14, strokeWidth: 1.75 } as const;

/* ───────────────────────── shared bits ───────────────────────── */

export type RowAction = { label: string; icon: ReactNode; onSelect: () => void; active?: boolean; tone?: "success"; iconOnly?: boolean };

/** Subtle inline buttons, desktop only. */
function InlineActions({ actions, className }: { actions: RowAction[]; className?: string }) {
  return (
    <div className={cx("hidden items-center gap-0.5 md:flex", className)}>
      {actions.map((a) => (
        <button key={a.label} type="button" onClick={a.onSelect} aria-pressed={a.active}
          aria-label={a.iconOnly ? a.label : undefined} title={a.iconOnly ? a.label : undefined}
          className={cx("inline-flex h-7 items-center gap-1.5 rounded-md text-[12px] font-medium transition hover:bg-hover hover:text-fg [&_svg]:shrink-0",
            a.iconOnly ? "w-7 justify-center" : "px-2",
            a.active ? "bg-active text-fg" : a.tone === "success" ? "text-success" : "text-subtle")}>
          {a.icon}{!a.iconOnly && a.label}
        </button>
      ))}
    </div>
  );
}

/** Compact "…" menu, mobile only, so rows stay clean. */
function MobileMenu({ actions, extra = [] }: { actions: RowAction[]; extra?: MenuItem[] }) {
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <div ref={setAnchor} className="-mr-1.5 -mt-1 md:hidden">
      <IconButton label="More actions" onClick={() => setOpen((o) => !o)} active={open}>
        <MoreHorizontal size={16} strokeWidth={1.75} />
      </IconButton>
      <Menu anchor={anchor} open={open} onClose={() => setOpen(false)} align="end"
        items={[...actions.map((a) => ({ label: a.label, icon: a.icon, onSelect: a.onSelect })), ...extra]} />
    </div>
  );
}

function Meta({ children }: { children: ReactNode }) {
  return <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-subtle">{children}</div>;
}
const Dot = () => <span aria-hidden className="text-line-strong">·</span>;

function Goal({ text, isDefault, struck }: { text: string; isDefault: boolean; struck?: boolean }) {
  if (!text) return null;
  return (
    <p className={cx("mt-1.5 whitespace-pre-wrap text-[13px] leading-relaxed", isDefault ? "text-subtle" : "text-muted", struck && "line-through decoration-line-strong")}>
      {isDefault && <span className="mr-1.5 inline-flex h-4 items-center rounded bg-active px-1 align-[1px] text-[10px] font-medium uppercase tracking-[.04em] text-subtle">Default</span>}
      {text}
    </p>
  );
}

function Logged({ notes, minutes }: { notes: string; minutes: number }) {
  if (!notes && !minutes) return null;
  return (
    <div className="mt-1.5 flex items-start gap-3 text-[12px] text-subtle">
      {minutes > 0 && <span className="inline-flex shrink-0 items-center gap-1 tabular-nums"><Clock size={12} strokeWidth={1.75} />{fmtMinutes(minutes)}</span>}
      {notes && <span className="inline-flex min-w-0 items-start gap-1"><NotebookPen size={12} strokeWidth={1.75} className="mt-[3px] shrink-0" /><span className="line-clamp-2">{notes}</span></span>}
    </div>
  );
}

/** Left "agenda" column: start time over end time (or a short label), aligned with the title. */
function TimeCol({ top, bottom, accent, faded }: { top: ReactNode; bottom?: ReactNode; accent?: boolean; faded?: boolean }) {
  return (
    <div className={cx("w-[52px] shrink-0 pt-[1px] text-right tabular-nums leading-tight sm:w-[58px]", faded && "opacity-50")}>
      <div className={cx("text-[12.5px] font-medium", accent ? "text-accent" : "text-fg")}>{top}</div>
      {bottom && <div className="mt-0.5 text-[11px] text-subtle">{bottom}</div>}
    </div>
  );
}

const ROW = "group relative flex gap-3 px-3.5 py-3.5 transition-colors hover:bg-hover/60 sm:gap-3.5 sm:px-4";

/* ───────────────────────── task row ───────────────────────── */

/** One scheduled topic-day, as a row inside the day's card. */
export function TaskRow({ task, highlight, onUpdate, onOpen }: {
  task: TaskItem; highlight?: "now" | "next";
  onUpdate: (f: Partial<DayEntryFields>) => void; onOpen: () => void;
}) {
  const e = task.entry;
  const done = e.status === "done";
  const skipped = e.status === "skipped";
  const partial = e.status === "partial";
  const muted = done || skipped;

  const actions: RowAction[] = [];
  if (!done && !skipped && !e.started) actions.push({ label: "Start", icon: <Play {...I} />, onSelect: () => onUpdate({ started: true }) });
  if (!done && !skipped) actions.push({ label: "Partial", icon: <Contrast {...I} />, active: partial, onSelect: () => onUpdate({ status: partial ? "pending" : "partial" }) });
  if (!done) actions.push(skipped
    ? { label: "Unskip", icon: <Undo2 {...I} />, onSelect: () => onUpdate({ status: "pending" }) }
    : { label: "Skip", icon: <SkipForward {...I} />, onSelect: () => onUpdate({ status: "skipped" }) });
  const notesAction = { label: "Notes", icon: <NotebookPen {...I} />, onSelect: onOpen };

  return (
    <div className={cx(ROW, "md:pr-2.5", highlight === "now" && !muted && "bg-accent/[.05] hover:bg-accent/[.07]")}>
      <TimeCol
        top={task.start_time ? time12(task.start_time) : "Any time"}
        bottom={task.end_time ? time12(task.end_time) : undefined}
        accent={highlight === "now" && !muted} faded={muted}
      />
      <div className="pt-px"><Check checked={done} partial={partial} color={task.color} onChange={() => onUpdate({ status: done ? "pending" : "done" })} /></div>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 rounded-md text-left outline-offset-4">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={cx("text-[14px] font-medium leading-snug", muted ? "text-subtle" : "text-fg", done && "line-through decoration-line-strong")}>
            {task.topic_title}
          </span>
          {highlight === "now" && !muted && <Badge tone="accent"><span className="mr-1 h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />Now</Badge>}
          {highlight === "next" && !muted && <Badge tone="accent">Next</Badge>}
          {e.started && e.status === "pending" && <Badge tone="accent">In progress</Badge>}
          {partial && <Badge tone="accent">Partial</Badge>}
          {skipped && <Badge>Skipped</Badge>}
        </div>
        <Meta>
          <SubjectChip name={task.subject_name} color={task.color} muted={muted} />
          <span className="tabular-nums">Day {task.day_index} of {task.day_count}</span>
        </Meta>
        <Goal text={task.text} isDefault={task.is_default} struck={done} />
        <Logged notes={e.notes} minutes={e.minutes} />
      </button>
      <div className="flex shrink-0 items-start">
        <InlineActions actions={[...actions, notesAction]} className="-mt-0.5" />
        <MobileMenu actions={actions} extra={[
          ...(done ? [{ label: "Mark not done", icon: <Undo2 {...I} />, onSelect: () => onUpdate({ status: "pending" }) }] : []),
          ...(actions.length || done ? ["divider" as const] : []),
          { label: "Open notes", icon: <NotebookPen {...I} />, onSelect: onOpen },
        ]} />
      </div>
    </div>
  );
}

/* ───────────────────────── carried over ───────────────────────── */

export type Resolution = "done" | "dismissed" | "daydone";

const REASON: Record<ExtraItem["reason"], { label: string; tone: "warning" | "neutral" | "accent" }> = {
  missed: { label: "Missed", tone: "warning" },
  skipped: { label: "Skipped", tone: "neutral" },
  partial: { label: "Partial", tone: "accent" },
};

const RESOLVED_LABEL: Record<Resolution, string> = { done: "Caught up", daydone: "Day marked done", dismissed: "Dismissed" };

/** Leftover work from an earlier day. */
export function ExtraRow({ item, viewDate, resolved, onDone, onDismiss, onDayDone, onUndo, onOpen }: {
  item: ExtraItem; viewDate: string; resolved?: Resolution;
  onDone: () => void; onDismiss: () => void; onDayDone: () => void; onUndo: () => void; onOpen: () => void;
}) {
  const r = REASON[item.reason];
  const ago = diffDays(viewDate, item.date);
  const from = ago === 1 ? "from yesterday" : `from ${shortDate(item.date)}`;
  const actions: RowAction[] = resolved
    ? [{ label: "Undo", icon: <Undo2 {...I} />, onSelect: onUndo }]
    : [
      { label: "Done", icon: <CheckIcon {...I} />, onSelect: onDone, tone: "success" },
      { label: "Mark that day done", icon: <CalendarCheck {...I} />, onSelect: onDayDone, iconOnly: true },
      { label: "Dismiss", icon: <X {...I} />, onSelect: onDismiss, iconOnly: true },
    ];
  const notes: RowAction = { label: "Open notes", icon: <NotebookPen {...I} />, onSelect: onOpen, iconOnly: true };
  return (
    <div className={ROW}>
      <TimeCol top={ago === 1 ? "Yesterday" : shortDate(item.date).split(" ").slice(0, 1).join(" ")}
        bottom={ago === 1 ? undefined : shortDate(item.date).split(" ").slice(1).join(" ")} faded={!!resolved} />
      <div className="pt-px">
        <Check checked={resolved === "done" || resolved === "daydone"} color={item.color} onChange={resolved ? onUndo : onDone} />
      </div>
      <div className="min-w-0 flex-1">
        <button type="button" onClick={onOpen} className="block w-full rounded-md text-left outline-offset-4">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={cx("text-[14px] font-medium leading-snug", resolved ? "text-subtle line-through decoration-line-strong" : "text-fg")}>{item.topic_title}</span>
            {resolved ? <Badge>{RESOLVED_LABEL[resolved]}</Badge> : <Badge tone={r.tone}>{r.label}</Badge>}
          </div>
          <Meta>
            <SubjectChip name={item.subject_name} color={item.color} muted={!!resolved} />
            <span className="tabular-nums">Day {item.day_index} of {item.day_count}</span>
            <Dot /><span className="inline-flex items-center gap-1"><CornerDownRight size={12} strokeWidth={1.75} className="shrink-0" />{from}</span>
          </Meta>
          {!resolved && <Goal text={item.text} isDefault={item.is_default} />}
          {!resolved && <Logged notes={item.entry.notes} minutes={0} />}
        </button>
      </div>
      <div className="flex shrink-0 items-start">
        <InlineActions actions={[...actions, notes]} className="-mt-0.5" />
        <MobileMenu actions={actions.map((a) => ({ ...a, iconOnly: false }))} extra={["divider", { label: "Open notes", icon: <NotebookPen {...I} />, onSelect: onOpen }]} />
      </div>
    </div>
  );
}

/* ───────────────────────── prep ───────────────────────── */

function whenLabel(p: PrepItem): { text: string; tone: string } {
  const due = p.kind === "deadline";
  if (p.days_until <= 0) return { text: due ? "Due today" : "Today", tone: due ? "text-danger" : "text-warning" };
  if (p.days_until === 1) return { text: due ? "Due tomorrow" : "Tomorrow", tone: "text-warning" };
  return { text: `${due ? "Due " : ""}${WEEKDAYS[new Date(p.occurrence + "T00:00:00Z").getUTCDay()]}`, tone: "text-muted" };
}

/** Prep task for an upcoming deadline / weekly item. */
export function PrepRow({ item, onToggle }: { item: PrepItem; onToggle: () => void }) {
  const color = item.color ?? "var(--accent)";
  const when = whenLabel(item);
  const KindIcon = item.kind === "deadline" ? Flag : Repeat;
  return (
    <div className={ROW}>
      <TimeCol top={((t) => t.charAt(0).toUpperCase() + t.slice(1))(when.text.replace(/^Due /, ""))} bottom={item.time ? time12(item.time) : undefined} faded={item.done} />
      <div className="pt-px"><Check checked={item.done} color={color} onChange={onToggle} /></div>
      <div className="min-w-0 flex-1">
        <div className={cx("text-[14px] font-medium leading-snug", item.done ? "text-subtle line-through decoration-line-strong" : "text-fg")}>
          {item.prep_note || `Prepare for ${item.title}`}
        </div>
        <Meta>
          <span className="inline-flex items-center gap-1 text-muted"><KindIcon size={12} strokeWidth={1.75} className="shrink-0" />{item.title}</span>
          <Dot /><span className={cx("font-medium", item.done ? "text-subtle" : when.tone)}>{when.text}</span>
          {item.subject_name && <><Dot /><SubjectChip name={item.subject_name} color={color} muted={item.done} /></>}
        </Meta>
      </div>
    </div>
  );
}

/* ───────────────────────── progress ───────────────────────── */

/** Compact ring + "3 of 5 done". */
export function DayProgress({ done, total, extra }: { done: number; total: number; extra?: ReactNode }) {
  const r = 7, c = 2 * Math.PI * r;
  const frac = total ? done / total : 0;
  const complete = total > 0 && done === total;
  return (
    <div className="flex items-center gap-2 text-[13px] text-muted">
      <svg viewBox="0 0 18 18" className="h-[18px] w-[18px] -rotate-90" aria-hidden>
        <circle cx="9" cy="9" r={r} fill="none" strokeWidth="2.25" stroke="var(--active)" />
        <circle cx="9" cy="9" r={r} fill="none" strokeWidth="2.25" strokeLinecap="round"
          stroke={complete ? "var(--success)" : "var(--accent)"} strokeDasharray={c} strokeDashoffset={c * (1 - frac)}
          className="transition-[stroke-dashoffset] duration-500" style={{ opacity: done ? 1 : 0 }} />
      </svg>
      <span className="tabular-nums"><span className="font-medium text-fg">{done}</span> of {total} done</span>
      {extra}
    </div>
  );
}
