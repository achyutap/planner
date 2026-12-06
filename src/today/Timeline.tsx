import { Contrast, NotebookPen, Pencil, Play, SkipForward, Undo2 } from "lucide-react";
import type { DayEntryFields, TaskItem } from "../../shared/types";
import { time12, toMinutes } from "../../shared/dates";
import { Badge, Check, SubjectChip, cx } from "../ui";
import { DayCard, GUTTER, RAIL, Spacer, Goal, I, InlineActions, Logged, MobileMenu, RowAction } from "./cards";
import { entryKey, fmtMinutes } from "./format";

/** Gaps shorter than this between two slots are not shown as free time. */
const MIN_GAP = 10;

type Slot = { task: TaskItem; s: number; e: number };
type Stop =
  | ({ kind: "task" } & Slot)
  | { kind: "gap"; s: number; e: number };

/** "9:00 AM" from minutes since midnight (wraps past midnight). */
const clock = (m: number) => {
  const x = ((Math.round(m) % 1440) + 1440) % 1440;
  return time12(`${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`);
};

function buildStops(tasks: TaskItem[]): Stop[] {
  const timed: Slot[] = tasks
    .filter((t) => t.start_time)
    .map((t) => {
      const s = toMinutes(t.start_time!);
      let e = t.end_time ? toMinutes(t.end_time) : s + 60;
      if (e <= s) e += 1440;
      return { task: t, s, e };
    })
    .sort((a, b) => a.s - b.s || a.e - b.e);
  const out: Stop[] = [];
  let cursor: number | null = null;
  for (const x of timed) {
    if (cursor !== null && x.s - cursor >= MIN_GAP) out.push({ kind: "gap", s: cursor, e: x.s });
    out.push({ kind: "task", ...x });
    cursor = Math.max(cursor ?? x.e, x.e);
  }
  return out;
}

/**
 * The day's study as a schedule: each topic is a box whose height follows its
 * length, with its start time at the box's top edge and its end time at the
 * bottom edge, on a single line that fills in as the day passes. Free time sits
 * between boxes; a pulsing dot marks the current time when viewing today. Topics without a time are listed after, under "Any time".
 */
export function Timeline({ tasks, nowMin, progress, nextKey, onUpdate, onOpen }: {
  tasks: TaskItem[];
  /** Minutes since midnight when viewing today, else null. */
  nowMin: number | null;
  /** How far through the day the rail is filled, in minutes: now for today, past the end for a past day, below 0 for a future day. */
  progress: number;
  nextKey: string | null;
  onUpdate: (t: TaskItem, f: Partial<DayEntryFields>) => void;
  onOpen: (t: TaskItem) => void;
}) {
  const stops = buildStops(tasks);
  const slots = stops.filter((x): x is Extract<Stop, { kind: "task" }> => x.kind === "task");
  const dayStart = slots[0]?.s ?? 0;
  const dayEnd = Math.max(0, ...slots.map((x) => x.e));
  const untimed = tasks.filter((t) => !t.start_time);

  return (
    <div>
      {stops.length > 0 && (
        <ol>
          <EndCap at="start" progress={progress} edge={dayStart} nowMin={nowMin} />
          {stops.map((st, i) => {
            const last = i === stops.length - 1;
            if (st.kind === "gap") return <GapRow key={`g${st.s}`} s={st.s} e={st.e} progress={progress} nowMin={nowMin} last={last} />;
            const k = entryKey(st.task.topic_id, st.task.date);
            return (
              <SlotRow key={k} slot={st} progress={progress} nowMin={nowMin} next={k === nextKey}
                onUpdate={(f) => onUpdate(st.task, f)} onOpen={() => onOpen(st.task)} />
            );
          })}
          <EndCap at="end" progress={progress} edge={dayEnd} nowMin={nowMin} />
        </ol>
      )}

      {untimed.length > 0 && (
        <>
          {stops.length > 0 && (
            <div className="mb-2.5 mt-4 flex items-center gap-3 text-[11.5px] font-medium uppercase tracking-[.06em] text-subtle">
              Any time<span className="h-px flex-1 bg-line" />
            </div>
          )}
          <div className="space-y-2.5">
            {untimed.map((t) => (
              <div key={entryKey(t.topic_id, t.date)} className="flex gap-2 sm:gap-2.5">
                <span className={GUTTER} />
                <Spacer color={t.color} faded={t.entry.status === "done" || t.entry.status === "skipped"} />
                <div className="min-w-0 flex-1">
                  <TaskCard task={t} dur={null} left={null} next={false} onUpdate={(f) => onUpdate(t, f)} onOpen={() => onOpen(t)} />
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/* ───────────────────────── rows ───────────────────────── */

function Clock({ m, className }: { m: number; className?: string }) {
  const [hm, ap] = clock(m).split(" ");
  return (
    <span className={cx("block whitespace-nowrap text-right tabular-nums leading-none", className)}>
      {hm}<span className="ml-[3px] text-[9.5px] font-semibold tracking-wide opacity-60">{ap}</span>
    </span>
  );
}

/** "You are here" dot on the rail: a solid dot that blinks, the same colour as the filled line. */
function NowDot() {
  return (
    <span className="relative z-[1] grid h-[18px] w-[18px] place-items-center rounded-full bg-app">
      <span className="h-3.5 w-3.5 animate-pulse rounded-full bg-fg shadow-[0_0_10px_rgb(255_255_255/.35)]" />
    </span>
  );
}

/* The rail: one line through the whole day, in a single colour. The stretch of the day that has
   already passed is filled bright; what is still to come is dim. Each slot has a node level with its
   start time; the pulsing dot sits on the line at the current time, even in the middle of a slot. */

/** Distance from a slot row's bottom to the middle of its end-time label (the end tick sits here). */
const TICK_Y = 18.75;

/** Middle of a slot's start node, from the top of its row. */
const NODE_Y = 8.5;
/** Height of the stub above the first slot. The stub below the last slot is sized so the line sticks out
 *  the same distance past the last end tick as it does before the first start node. */
const CAP = 40;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** A piece of the rail, filled from the top by `frac` (0–1). */
function Line({ frac, top = 0, bottom = 0 }: { frac: number; top?: number | string; bottom?: number | string }) {
  return (
    <span className="absolute left-1/2 w-[2.5px] -translate-x-1/2 overflow-hidden bg-fg/20" style={{ top, bottom }}>
      <span className="block w-full bg-fg/80 transition-[height] duration-700" style={{ height: `${clamp01(frac) * 100}%` }} />
    </span>
  );
}

function Node({ passed }: { passed: boolean }) {
  return (
    <span className={cx("absolute left-1/2 top-[3px] z-[1] h-[11px] w-[11px] -translate-x-1/2 rounded-full border-2 transition-colors duration-500",
      passed ? "border-fg/80 bg-fg/80" : "border-fg/25 bg-app")} />
  );
}

function SlotRow({ slot: { task, s, e }, progress, nowMin, next, onUpdate, onOpen }: {
  slot: Slot; progress: number; nowMin: number | null; next: boolean;
  onUpdate: (f: Partial<DayEntryFields>) => void; onOpen: () => void;
}) {
  const st = task.entry.status;
  const muted = st === "done" || st === "skipped";
  const here = nowMin !== null && s <= nowMin && nowMin < e;
  const live = here && !muted;
  const frac = clamp01((progress - s) / (e - s));
  return (
    <li className="relative flex gap-2 sm:gap-2.5">
      {/* start time at the box's top edge, end time at its bottom edge */}
      <div className={cx(GUTTER, "flex flex-col justify-between pb-[13px] pt-[3px]", muted && "opacity-55")}>
        <Clock m={s} className={cx("text-[13px] font-semibold", live ? "text-accent" : "text-fg")} />
        {task.end_time && <Clock m={e} className="text-[11.5px] font-medium text-subtle" />}
      </div>

      <div className={cx(RAIL, "relative")}>
        {/* one continuous line; the end tick sits on it, level with the end time. The tick uses solid
            colours (not see-through) so it doesn't look brighter where it crosses the line. */}
        <Line frac={frac} />
        <Node passed={progress >= s} />
        <span className="absolute left-1/2 z-[1] h-[2.5px] w-[11px] -translate-x-1/2 rounded-full transition-colors duration-500"
          style={{ bottom: TICK_Y - 1.25, background: `color-mix(in srgb, var(--fg) ${progress >= e ? 80 : 20}%, var(--app))` }} />
        {here && (
          <span className="absolute left-1/2 z-[2] -translate-x-1/2 -translate-y-1/2" style={{ top: `calc(8px + ${frac} * (100% - ${8 + TICK_Y}px))` }}>
            <NowDot />
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1 pb-2.5">
        <TaskCard task={task} dur={e - s} left={live ? e - nowMin! : null} now={here} next={next}
          onUpdate={onUpdate} onOpen={onOpen} minHeight={Math.min(230, Math.max(88, (e - s) * 0.95))} />
      </div>
    </li>
  );
}

/** A short, fixed stretch of line before the first slot / after the last, fading out at its far end.
 *  Before the day starts, or once it's over, the blinking dot waits here (it doesn't grow with time). */
function EndCap({ at, progress, edge, nowMin }: { at: "start" | "end"; progress: number; edge: number; nowMin: number | null }) {
  const active = nowMin !== null && (at === "start" ? nowMin < edge : nowMin >= edge);
  const filled = progress >= edge;
  const fade = `linear-gradient(${at === "start" ? "to bottom" : "to top"}, transparent, #000 75%)`;
  return (
    <li className="flex gap-2 sm:gap-2.5" aria-hidden={!active} style={{ height: at === "start" ? CAP : CAP + NODE_Y - TICK_Y }}>
      <span className={cx(GUTTER, "flex items-center justify-end")}>
        {active && <Clock m={nowMin!} className="text-[13px] font-semibold text-accent" />}
      </span>
      <span className={cx(RAIL, "relative flex items-center justify-center")}>
        <span className="absolute inset-0" style={{ maskImage: fade, WebkitMaskImage: fade }}>
          <Line frac={active ? 0.5 : filled ? 1 : 0} />
        </span>
        {active && <NowDot />}
      </span>
      <div className="flex flex-1 items-center text-[12px]">
        {active && (
          <span className="whitespace-nowrap"><span className="font-semibold text-accent">Now</span>
            <span className="text-subtle"> · {at === "start" ? `first task in ${fmtMinutes(edge - nowMin!)}` : "today's slots are over"}</span>
          </span>
        )}
      </div>
    </li>
  );
}

function GapRow({ s, e, progress, nowMin, last }: { s: number; e: number; progress: number; nowMin: number | null; last: boolean }) {
  if (nowMin !== null && s <= nowMin && nowMin < e) return <NowRow nowMin={nowMin} caption={`free for ${fmtMinutes(e - nowMin)}`} first={false} last={last} />;
  return (
    <li className="flex gap-2 sm:gap-2.5">
      <span className={GUTTER} />
      <span className={cx(RAIL, "relative")}><Line frac={(progress - s) / (e - s)} /></span>
      <div className="flex min-h-[34px] flex-1 items-center pb-2.5 text-[11.5px] text-subtle">Free · {fmtMinutes(e - s)}</div>
    </li>
  );
}

function NowRow({ nowMin, caption, first, last }: { nowMin: number; caption: string; first: boolean; last: boolean }) {
  return (
    <li className="flex gap-2 sm:gap-2.5">
      <span className={cx(GUTTER, "flex items-center justify-end pb-2.5")}><Clock m={nowMin} className="text-[13px] font-semibold text-accent" /></span>
      <span className={cx(RAIL, "relative flex items-center justify-center pb-2.5")}>
        {first ? <Line frac={0} top="calc(50% - 5px)" /> : last ? <Line frac={1} bottom="calc(50% + 5px)" /> : <Line frac={0.5} />}
        <NowDot />
      </span>
      <div className="flex min-h-[40px] flex-1 items-center gap-2.5 pb-2.5 text-[12px]">
        <span className="whitespace-nowrap"><span className="font-semibold text-accent">Now</span><span className="text-subtle"> · {caption}</span></span>
        <span className="h-[1.5px] flex-1 rounded-full bg-accent/25" />
      </div>
    </li>
  );
}

/* ───────────────────────── card ───────────────────────── */

function TaskCard({ task, dur, left, now, next, onUpdate, onOpen, minHeight }: {
  task: TaskItem; dur: number | null;
  /** This slot's time is happening now (shown even if it's already done). */
  now?: boolean;
  /** Minutes left when this slot is happening now, else null. */
  left: number | null; next: boolean;
  onUpdate: (f: Partial<DayEntryFields>) => void; onOpen: () => void; minHeight?: number;
}) {
  const en = task.entry;
  const done = en.status === "done";
  const skipped = en.status === "skipped";
  const partial = en.status === "partial";
  const muted = done || skipped;
  const live = left !== null;
  const color = task.color;

  const actions: RowAction[] = [];
  if (!done && !skipped && !en.started) actions.push({ label: "Start", icon: <Play {...I} />, onSelect: () => onUpdate({ started: true }) });
  if (!done && !skipped) actions.push({ label: "Partial", icon: <Contrast {...I} />, active: partial, onSelect: () => onUpdate({ status: partial ? "pending" : "partial" }) });
  if (!done) actions.push(skipped
    ? { label: "Unskip", icon: <Undo2 {...I} />, onSelect: () => onUpdate({ status: "pending" }) }
    : { label: "Skip", icon: <SkipForward {...I} />, onSelect: () => onUpdate({ status: "skipped" }) });
  const notes: RowAction = task.quick_id
    ? { label: "Edit", icon: <Pencil {...I} />, onSelect: onOpen, iconOnly: true }
    : { label: "Notes", icon: <NotebookPen {...I} />, onSelect: onOpen, iconOnly: true };

  return (
    <DayCard color={color} live={live} muted={muted} className="flex gap-3 px-3.5 py-3 sm:px-4" style={{ minHeight }}>
      <div className="pt-px">
        <Check checked={done} partial={partial} color={color} onChange={() => onUpdate({ status: done ? "pending" : "done" })} />
      </div>
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 flex-col rounded-md text-left outline-offset-4">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={cx("dc-title text-[15px] font-semibold leading-snug", done && "line-through decoration-line-strong")}>
            {task.topic_title}
          </span>
          {now && <Badge tone="accent"><span className="mr-1 h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />Now</Badge>}
          {next && !muted && !live && <Badge tone="accent">Next</Badge>}
          {en.started && en.status === "pending" && !live && <Badge tone="accent">In progress</Badge>}
          {partial && <Badge tone="accent">Partial</Badge>}
          {skipped && <Badge>Skipped</Badge>}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
          <SubjectChip name={task.subject_name} color={color} muted={muted} />
          {!task.quick_id && <span className="tabular-nums">Day {task.day_index} of {task.day_count}</span>}
          {dur !== null && task.end_time && <><span aria-hidden className="opacity-40">·</span><span className="tabular-nums">{fmtMinutes(dur)}</span></>}
        </div>
        <Goal text={task.text} isDefault={task.is_default} struck={done} />
        <Logged notes={en.notes} minutes={en.minutes} />
        {live && dur !== null && (
          <div className="mt-auto pt-3">
            <div className="h-1 overflow-hidden rounded-full" style={{ background: `color-mix(in srgb, ${color} 18%, transparent)` }}>
              <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${(1 - left! / dur) * 100}%`, background: color }} />
            </div>
            <div className="mt-1.5 text-[11.5px] tabular-nums text-muted">{fmtMinutes(Math.max(1, Math.round(left!)))} left</div>
          </div>
        )}
      </button>
      <div className="-mr-1 flex shrink-0 items-start">
        <InlineActions actions={[...actions, notes]} className="-mt-1 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100" />
        <MobileMenu actions={actions} extra={[
          ...(done ? [{ label: "Mark not done", icon: <Undo2 {...I} />, onSelect: () => onUpdate({ status: "pending" }) }] : []),
          ...(actions.length || done ? ["divider" as const] : []),
          task.quick_id
            ? { label: "Edit or delete", icon: <Pencil {...I} />, onSelect: onOpen }
            : { label: "Open notes", icon: <NotebookPen {...I} />, onSelect: onOpen },
        ]} />
      </div>
    </DayCard>
  );
}
