import { CSSProperties, ReactNode, useState } from "react";
import {
  CalendarCheck, Check as CheckIcon, Clock, Contrast, Flag, MoreHorizontal, NotebookPen, Play, Repeat,
  SkipForward, Undo2, X,
} from "lucide-react";
import type { DayEntryFields, ExtraItem, PrepItem, TaskItem } from "../../shared/types";
import { time12 } from "../../shared/dates";
import { Badge, Check, IconButton, Menu, MenuItem, SubjectChip, cx } from "../ui";
import { WEEKDAYS, WEEKDAYS_SHORT, dayMonth, fmtMinutes } from "./format";

export const I = { size: 14, strokeWidth: 1.6 } as const;

/* ───────────────────────── shared bits ───────────────────────── */

export type RowAction = { label: string; icon: ReactNode; onSelect: () => void; active?: boolean; tone?: "success"; iconOnly?: boolean };

/** Subtle inline buttons, desktop only. */
export function InlineActions({ actions, className }: { actions: RowAction[]; className?: string }) {
  return (
    <div className={cx("hidden items-center gap-0.5 md:flex", className)}>
      {actions.map((a) => (
        <button key={a.label} type="button" onClick={a.onSelect} aria-pressed={a.active}
          aria-label={a.iconOnly ? a.label : undefined} title={a.iconOnly ? a.label : undefined}
          className={cx("inline-flex h-7 items-center gap-1.5 rounded-md text-[12px] font-medium transition duration-200 hover:bg-hover hover:text-fg [&_svg]:shrink-0",
            a.iconOnly ? "w-7 justify-center" : "px-2",
            a.active ? "bg-active text-fg" : a.tone === "success" ? "text-success/80 hover:text-success" : "text-subtle/80")}>
          {a.icon}{!a.iconOnly && a.label}
        </button>
      ))}
    </div>
  );
}

/** Compact "…" menu, mobile only, so rows stay clean. */
export function MobileMenu({ actions, extra = [] }: { actions: RowAction[]; extra?: MenuItem[] }) {
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <div ref={setAnchor} className="-mr-1.5 -mt-1 md:hidden">
      <IconButton label="More actions" onClick={() => setOpen((o) => !o)} active={open}>
        <MoreHorizontal size={16} strokeWidth={1.6} />
      </IconButton>
      <Menu anchor={anchor} open={open} onClose={() => setOpen(false)} align="end"
        items={[...actions.map((a) => ({ label: a.label, icon: a.icon, onSelect: a.onSelect })), ...extra]} />
    </div>
  );
}

export function Meta({ children }: { children: ReactNode }) {
  return <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-subtle">{children}</div>;
}
const Dot = () => <span aria-hidden className="text-line-strong">·</span>;

export function Goal({ text, isDefault, struck }: { text: string; isDefault: boolean; struck?: boolean }) {
  if (!text) return null;
  return (
    <p className={cx("mt-2 whitespace-pre-wrap text-[13px] leading-relaxed", isDefault ? "text-subtle" : "text-muted", struck && "line-through decoration-line-strong")}>
      {isDefault && <span className="mr-1.5 text-subtle">Default ·</span>}
      {text}
    </p>
  );
}

export function Logged({ notes, minutes }: { notes: string; minutes: number }) {
  if (!notes && !minutes) return null;
  return (
    <div className="mt-1.5 flex items-start gap-3 text-[12px] text-subtle">
      {minutes > 0 && <span className="inline-flex shrink-0 items-center gap-1 tabular-nums"><Clock size={12} strokeWidth={1.6} />{fmtMinutes(minutes)}</span>}
      {notes && <span className="inline-flex min-w-0 items-start gap-1"><NotebookPen size={12} strokeWidth={1.6} className="mt-[3px] shrink-0" /><span className="line-clamp-2">{notes}</span></span>}
    </div>
  );
}

/** Left "agenda" column: start time over end time (or a short label), aligned with the title. */
function TimeCol({ top, bottom, accent, faded }: { top: ReactNode; bottom?: ReactNode; accent?: boolean; faded?: boolean }) {
  return (
    <div className={cx("w-[52px] shrink-0 pt-[1px] text-right tabular-nums leading-tight sm:w-[60px]", faded && "opacity-50")}>
      <div className={cx("text-[12.5px] font-medium", accent ? "text-accent" : "text-muted")}>{top}</div>
      {bottom && <div className="mt-0.5 text-[11px] text-subtle/80">{bottom}</div>}
    </div>
  );
}

/** Subject-tinted card used across the Today tab (styled in index.css `.day-card`; --c = subject colour). */
export function DayCard({ color, live, muted, className, style, children }: {
  color: string; live?: boolean; muted?: boolean; className?: string; style?: CSSProperties; children: ReactNode;
}) {
  return (
    <div className={cx("day-card group relative rounded-[14px] border transition-colors duration-200", className)}
      data-live={live || undefined} data-muted={muted || undefined}
      style={{ "--c": color, ...style } as CSSProperties}>
      {children}
    </div>
  );
}

/** "9:30 AM" → 9:30 with a small AM/PM, matching the timeline's clock labels. */
function ampm(v: ReactNode): ReactNode {
  const m = typeof v === "string" ? /^(.*) (AM|PM)$/.exec(v) : null;
  return m ? <>{m[1]}<span className="ml-[3px] text-[9.5px] font-semibold tracking-wide opacity-60">{m[2]}</span></> : v;
}

export const GUTTER = "w-[50px] shrink-0 sm:w-[58px]";
/** Width of the Today timeline's rail column; other sections leave the same space so cards line up. */
export const RAIL = "w-4 shrink-0 sm:w-5";

/** Label column left of a card: `top` level with the card's top edge, `bottom` level with its bottom edge. */
export function Gutter({ top, bottom, faded, accent }: { top?: ReactNode; bottom?: ReactNode; faded?: boolean; accent?: boolean }) {
  return (
    <div className={cx(GUTTER, "flex flex-col items-end justify-between gap-1 whitespace-nowrap py-[3px] text-right tabular-nums leading-none", faded && "opacity-55")}>
      <span className={cx("text-[13px] font-semibold", accent ? "text-accent" : "text-fg")}>{ampm(top)}</span>
      {bottom && <span className="text-[11.5px] font-medium text-subtle">{ampm(bottom)}</span>}
    </div>
  );
}

/** Rail column beside non-timeline cards: a short colour mark level with the top label. */
export function Spacer({ color, faded }: { color: string; faded?: boolean }) {
  return (
    <span className={cx(RAIL, "relative")}>
      <span className="absolute left-1/2 top-[3px] h-[11px] w-[11px] -translate-x-1/2 rounded-full border-[2.5px]"
        style={{ borderColor: color, opacity: faded ? 0.5 : 1 }} />
    </span>
  );
}

const ROW = "group relative flex gap-3 px-4 py-4 transition-colors duration-200 hover:bg-hover/50 sm:gap-4 sm:px-5";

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
    <div className={cx(ROW, "md:pr-3", highlight === "now" && !muted && "bg-accent/[.06] hover:bg-accent/[.08]")}>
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
export function ExtraRow({ item, resolved, onDone, onDismiss, onDayDone, onUndo, onOpen }: {
  item: ExtraItem; resolved?: Resolution;
  onDone: () => void; onDismiss: () => void; onDayDone: () => void; onUndo: () => void; onOpen: () => void;
}) {
  const r = REASON[item.reason];
  const actions: RowAction[] = resolved
    ? [{ label: "Undo", icon: <Undo2 {...I} />, onSelect: onUndo }]
    : [
      { label: "Done", icon: <CheckIcon {...I} />, onSelect: onDone, tone: "success" },
      { label: "Mark that day done", icon: <CalendarCheck {...I} />, onSelect: onDayDone, iconOnly: true },
      { label: "Dismiss", icon: <X {...I} />, onSelect: onDismiss, iconOnly: true },
    ];
  const notes: RowAction = { label: "Open notes", icon: <NotebookPen {...I} />, onSelect: onOpen, iconOnly: true };
  return (
    <div className="flex gap-2 sm:gap-2.5">
      <Gutter top={item.start_time ? time12(item.start_time) : undefined} bottom={item.end_time ? time12(item.end_time) : undefined} faded={!!resolved} />
      <Spacer color={item.color} faded={!!resolved} />
      <DayCard color={item.color} muted={!!resolved} className="flex min-w-0 flex-1 gap-3 px-3.5 py-3 sm:px-4">
        <div className="pt-px">
          <Check checked={resolved === "done" || resolved === "daydone"} color={item.color} onChange={resolved ? onUndo : onDone} />
        </div>
        <div className="min-w-0 flex-1">
          <button type="button" onClick={onOpen} className="block w-full rounded-md text-left outline-offset-4">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className={cx("dc-title text-[15px] font-semibold leading-snug", resolved && "line-through decoration-line-strong")}>{item.topic_title}</span>
              {resolved ? <Badge>{RESOLVED_LABEL[resolved]}</Badge> : <Badge tone={r.tone}>{r.label}</Badge>}
            </div>
            <Meta>
              <SubjectChip name={item.subject_name} color={item.color} muted={!!resolved} />
              <span className="tabular-nums text-muted">Day {item.day_index} of {item.day_count}</span>
            </Meta>
            {!resolved && <Goal text={item.text} isDefault={item.is_default} />}
            {!resolved && <Logged notes={item.entry.notes} minutes={0} />}
          </button>
        </div>
        <div className="-mr-1 flex shrink-0 items-start">
          <InlineActions actions={[...actions, notes]} className="-mt-1" />
          <MobileMenu actions={actions.map((a) => ({ ...a, iconOnly: false }))} extra={["divider", { label: "Open notes", icon: <NotebookPen {...I} />, onSelect: onOpen }]} />
        </div>
      </DayCard>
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
  const top = item.days_until <= 0 ? "Today" : item.days_until === 1 ? "Tomorrow" : WEEKDAYS_SHORT[new Date(item.occurrence + "T00:00:00Z").getUTCDay()];
  return (
    <div className="flex gap-2 sm:gap-2.5">
      <Gutter top={top} bottom={item.time ? time12(item.time) : dayMonth(item.occurrence)} faded={item.done} />
      <Spacer color={color} faded={item.done} />
      <DayCard color={color} muted={item.done} className="flex min-w-0 flex-1 gap-3 px-3.5 py-3 sm:px-4">
        <div className="pt-px"><Check checked={item.done} color={color} onChange={onToggle} /></div>
        <div className="min-w-0 flex-1">
          <div className={cx("dc-title text-[15px] font-semibold leading-snug", item.done && "line-through decoration-line-strong")}>
            {item.prep_note || `Prepare for ${item.title}`}
          </div>
          <Meta>
            <span className="inline-flex items-center gap-1 text-muted"><KindIcon size={12} strokeWidth={1.6} className="shrink-0" />{item.title}</span>
            <Dot /><span className={cx("font-medium", item.done ? "text-subtle" : when.tone)}>{when.text}</span>
            {item.subject_name && <><Dot /><SubjectChip name={item.subject_name} color={color} muted={item.done} /></>}
          </Meta>
        </div>
      </DayCard>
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
