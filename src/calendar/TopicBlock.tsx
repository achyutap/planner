import { memo, useEffect, useRef, useState } from "react";
import { Check as CheckIcon, X } from "lucide-react";
import type { DayEntry, Status, Subject, Topic } from "../../shared/types";
import { addDays, diffDays, topicDates } from "../../shared/dates";
import { cx } from "../ui";
import { HEAD_H, ROW_H, countStudyDays, entryKey, keptExtras, nextStudyDay, type TopicLayout } from "./model";
import { trackGesture } from "./drag";
import { fmtDay, plural, slotCompact, slotLabel, tint } from "./format";

export type TopicPatch = { start_date: string; days: number };

type Mode = "move" | "start" | "end";
type DragState = {
  mode: Mode;
  start: string;   // new start_date
  days: number;    // new study-day count
  first: string;   // visual span
  last: string;
  conflict: string | null;
  saving: boolean;
};

type Props = {
  layout: TopicLayout;
  subject: Subject;
  /** Row indexes of the block's first/last row (relative to `from`). */
  s: number;
  e: number;
  v0: number;
  v1: number;
  from: string;
  today: string;
  entries: Map<string, DayEntry>;
  /** All topics of this subject (for overlap checks while moving). */
  siblings: TopicLayout[];
  scroller: React.RefObject<HTMLDivElement | null>;
  onDay: (topic: Topic, date: string) => void;
  onEditTopic: (topic: Topic) => void;
  onToggle: (topic: Topic, date: string, entry: DayEntry | undefined) => void;
  onCommit: (topic: Topic, patch: TopicPatch) => Promise<boolean>;
  onActive: (id: number | null) => void;
};

export const TopicBlock = memo(function TopicBlock(p: Props) {
  const { layout, subject, s, e, v0, v1, from, today, entries } = p;
  const { topic, dayIndex, dates } = layout;
  const color = subject.color;
  const n = dates.length;
  const slot = slotCompact(topic.start_time, topic.end_time);
  const extra = topic.extra_skips?.length ? new Set(topic.extra_skips) : null;

  const started = layout.first < today;
  const canMove = !started;
  const canStart = !started;
  const canEnd = layout.last >= today;

  const blockRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const latest = useRef(p);
  latest.current = p;

  // A successful save keeps the ghost until fresh data arrives (no snap-back flicker).
  useEffect(() => {
    setDrag((d) => (d?.saving ? null : d));
  }, [layout]);
  useEffect(() => {
    if (!drag?.saving) return;
    const id = setTimeout(() => setDrag(null), 4000);
    return () => clearTimeout(id);
  }, [drag?.saving]);

  /** Date of the row under clientY. */
  const dateAt = (clientY: number) => {
    const col = blockRef.current?.parentElement;
    if (!col) return latest.current.from;
    const idx = Math.floor((clientY - col.getBoundingClientRect().top) / ROW_H);
    return addDays(latest.current.from, idx);
  };

  /** Free span around this topic (bounded by its neighbours in the column). */
  const bounds = () => {
    let lo: string | null = null, hi: string | null = null;
    for (const l of latest.current.siblings) {
      if (l.topic.id === topic.id) continue;
      if (l.last < layout.first && (!lo || l.last >= lo)) lo = addDays(l.last, 1);
      if (l.first > layout.last && (!hi || l.first <= hi)) hi = addDays(l.first, -1);
    }
    return { lo, hi };
  };

  function compute(mode: Mode, grab: string, cur: string): DragState {
    const t = topic;
    const today = latest.current.today;
    const { lo, hi } = bounds();
    let start = t.start_date, days = t.days;
    if (mode === "move") {
      start = addDays(t.start_date, diffDays(cur, grab));
      if (start < today) start = today;
      start = nextStudyDay(start, t.skip_weekdays) ?? start;
    } else if (mode === "end") {
      let end = cur;
      const min = layout.first > today ? layout.first : today;
      if (end < min) end = min;
      if (hi && end > hi) end = hi;
      days = Math.max(1, countStudyDays(t.start_date, end, t.skip_weekdays, keptExtras(t.extra_skips, t.start_date, t.skip_weekdays)));
    } else {
      let st = cur;
      if (st < today) st = today;
      if (lo && st < lo) st = lo;
      if (st > layout.last) st = layout.last;
      const snapped = nextStudyDay(st, t.skip_weekdays) ?? st;
      start = snapped > layout.last ? layout.last : snapped;
      days = Math.max(1, countStudyDays(start, layout.last, t.skip_weekdays, keptExtras(t.extra_skips, start, t.skip_weekdays)));
    }
    const ds = topicDates({ start_date: start, days, skip_weekdays: t.skip_weekdays, extra_skips: keptExtras(t.extra_skips, start, t.skip_weekdays) });
    const first = start < ds[0] ? start : ds[0];
    const last = ds[ds.length - 1];
    let conflict: string | null = null;
    if (mode === "move") {
      const hit = latest.current.siblings.find((l) => l.topic.id !== t.id && l.first <= last && l.last >= first);
      if (hit) conflict = hit.topic.title;
    }
    return { mode, start, days, first, last, conflict, saving: false };
  }

  const onPointerDown = (ev: React.PointerEvent) => {
    if (drag?.saving) return;
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    const el = blockRef.current!;
    let mode: Mode | null = null;
    const tagged = (ev.target as HTMLElement).closest<HTMLElement>("[data-drag]")?.dataset.drag as Mode | undefined;
    if (ev.pointerType === "mouse") {
      mode = tagged ?? null;
    } else {
      // Touch: long-press. The title moves (its top few px resize the start), the bottom edge resizes the end,
      // anywhere else moves.
      const r = el.getBoundingClientRect();
      if (canStart && ev.clientY - r.top < 7) mode = "start";
      else if (canEnd && r.bottom - ev.clientY < 18 && tagged !== "move") mode = "end";
      else if (canMove) mode = "move";
    }
    if (!mode || (mode === "move" && !canMove) || (mode === "start" && !canStart) || (mode === "end" && !canEnd)) return;
    if (ev.pointerType === "mouse") ev.preventDefault();
    const grab = dateAt(ev.clientY);
    const m = mode;
    let state: DragState | null = null;
    trackGesture({
      e: ev,
      scroller: p.scroller.current,
      topInset: HEAD_H,
      immediate: m !== "move",
      onStart: () => {
        document.documentElement.style.setProperty("--cal-cursor", m === "move" ? "grabbing" : "ns-resize");
        latest.current.onActive(topic.id);
      },
      onMove: (y) => {
        const next = compute(m, grab, dateAt(y));
        if (!state || next.start !== state.start || next.days !== state.days || next.conflict !== state.conflict) {
          state = next;
          setDrag(next);
        }
      },
      onEnd: async () => {
        const st = state;
        const L = latest.current;
        if (!st || (st.start === topic.start_date && st.days === topic.days) || st.conflict) {
          setDrag(null);
          L.onActive(null);
          return;
        }
        setDrag({ ...st, saving: true });
        const ok = await L.onCommit(topic, { start_date: st.start, days: st.days });
        L.onActive(null);
        if (!ok) setDrag(null);
      },
      onCancel: () => { setDrag(null); latest.current.onActive(null); },
    });
  };

  /* ───────── cells ───────── */
  const cells: React.ReactNode[] = [];
  const a = Math.max(s, v0), b = Math.min(e, v1);
  for (let i = a; i <= b; i++) {
    const date = addDays(from, i);
    const k = dayIndex.get(date);
    const isFirst = i === s;
    const top = (i - s) * ROW_H - 4; // block is inset 2px + 1px border: this puts each divider exactly on the grid line
    const divider = !isFirst && <div className="pointer-events-none absolute inset-x-2.5 top-0 h-px" style={{ background: `color-mix(in srgb, ${color} 26%, var(--surface))` }} />;

    if (k === undefined) {
      const shifted = extra?.has(date);
      cells.push(
        <div
          key={date}
          className="absolute inset-x-0 flex items-end px-3 pb-2"
          style={{ top, height: ROW_H, backgroundImage: `repeating-linear-gradient(135deg, ${tint(color, 16)} 0 1px, transparent 1px 7px)` }}
          title={shifted ? "Shifted — the remaining days moved later" : "Rest day — this weekday is skipped"}
        >
          {divider}
          <span className="text-[11px] font-medium text-subtle">{shifted ? "Shifted" : "Rest"}</span>
        </div>,
      );
      continue;
    }

    const entry = entries.get(entryKey(topic.id, date));
    const status: Status = entry?.status ?? "pending";
    const past = date < today;
    const missed = status === "pending" && past;
    const text = entry?.goal || topic.default_note;
    const isDefault = !entry?.goal;
    const meta: React.ReactNode[] = [];
    if (missed) meta.push(<span key="m" className="font-medium text-warning">Missed</span>);
    if (status === "skipped") meta.push(<span key="s" className="font-medium">Skipped</span>);
    if (status === "partial") meta.push(<span key="p" className="font-medium">Partial</span>);
    if (entry?.minutes) meta.push(<span key="min" className="tabular-nums">{entry.minutes} min</span>);
    if (entry?.notes) meta.push(<span key="n" className="truncate">{entry.notes}</span>);

    cells.push(
      <div
        key={date} role="button" tabIndex={0}
        onClick={() => p.onDay(topic, date)}
        onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); p.onDay(topic, date); } }}
        className="group/cell absolute inset-x-0 cursor-pointer outline-none transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:shadow-[inset_0_0_0_2px_color-mix(in_srgb,var(--accent)_60%,transparent)]"
        style={{ top, height: ROW_H }}
        title={`Day ${k} of ${n} · ${fmtDay(date)}${text ? `\n${text}` : ""}${entry?.notes ? `\n\n${entry.notes}` : ""}`}
      >
        {divider}
        <div className={cx("absolute inset-x-0 flex flex-col justify-center gap-0.5 pl-3 pr-2.5", isFirst ? "bottom-0 top-6" : "inset-y-0")}>
          <div className="flex min-w-0 items-center gap-2">
            <StatusBox status={status} missed={missed} color={color} future={date > today}
              onClick={date <= today ? () => p.onToggle(topic, date, entry) : undefined} />
            <span className={cx(
              "min-w-0 flex-1 truncate text-[12.5px] leading-4",
              isDefault ? "text-muted" : "text-fg",
              status === "done" && "text-muted line-through decoration-[color-mix(in_srgb,var(--muted)_50%,transparent)]",
              status === "skipped" && "text-subtle",
            )}>
              {text || <span className="text-subtle opacity-0 transition group-hover/cell:opacity-100">Add a goal</span>}
            </span>
            <span className="shrink-0 text-[10.5px] tabular-nums text-subtle">{isFirst ? `Day ${k}/${n}` : `${k}/${n}`}</span>
          </div>
          {meta.length > 0 && !isFirst && (
            <div className="flex min-w-0 items-center gap-1.5 pl-[22px] text-[11px] leading-[14px] text-subtle">
              {meta.map((m, j) => <span key={j} className="flex min-w-0 items-center gap-1.5">{j > 0 && <span className="opacity-60">·</span>}{m}</span>)}
            </div>
          )}
        </div>
      </div>,
    );
  }

  const dragging = drag && !drag.saving;
  const tip = `${topic.title}${slot ? ` · ${slotLabel(topic.start_time, topic.end_time)}` : ""}\n${plural(n, "study day")} · ${fmtDay(dates[0])} → ${fmtDay(layout.last)}\n${canMove ? "Click to edit · drag to move" : "Click to edit"}`;

  return (
    <>
      <div
        ref={blockRef}
        data-topic={topic.id}
        onPointerDown={onPointerDown}
        onContextMenu={(ev) => ev.preventDefault()}
        className={cx(
          "group/block absolute inset-x-1 overflow-clip rounded-[12px] border transition-[opacity,border-color] duration-200 [-webkit-touch-callout:none]",
          drag && "opacity-35",
        )}
        style={{
          top: s * ROW_H + 2,
          height: (e - s + 1) * ROW_H - 4,
          // Soft tinted card: slightly stronger at the top (title), fading down; hairline tinted border + inner top highlight.
          // Solid (non-transparent) card: subject colour mixed into the surface, a touch stronger at the title.
          background: `linear-gradient(180deg, color-mix(in srgb, ${color} 24%, var(--surface)), color-mix(in srgb, ${color} 16%, var(--surface)) 64px)`,
          borderColor: `color-mix(in srgb, ${color} 38%, var(--surface))`,
          boxShadow: "var(--sh-card)",
        }}
      >

        {/* Title bar at the block's first row. When the top scrolls out of view, the column header shows the topic name instead. */}
        <div
          data-drag={canMove ? "move" : undefined}
          onClick={() => p.onEditTopic(topic)}
          title={tip}
          className={cx("relative z-[2] flex h-6 items-center gap-2 pl-3 pr-2.5 transition-colors", canMove ? "cursor-grab active:cursor-grabbing" : "cursor-pointer")}
        >
          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
          <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium" style={{ color: `color-mix(in srgb, ${color} 45%, var(--fg))` }}>{topic.title}</span>
          {slot && <span className="shrink-0 text-[11px] font-medium tabular-nums" style={{ color: `color-mix(in srgb, ${color} 45%, var(--muted))` }}>{slot}</span>}
        </div>

        {cells}

        {canStart && (
          <div data-drag="start" className="group/h absolute inset-x-0 top-0 z-[4] hidden h-2 cursor-ns-resize md:block" title="Drag to change the start date">
            <div className="mx-auto mt-[2px] h-[3px] w-8 rounded-full opacity-0 transition group-hover/block:opacity-30 group-hover/h:!opacity-100" style={{ background: color }} />
          </div>
        )}
        {canEnd && (
          <div data-drag="end" className="group/h absolute inset-x-0 bottom-0 z-[4] hidden h-2.5 cursor-ns-resize md:block" title="Drag to change the end date">
            <div className="mx-auto mt-[4px] h-[3px] w-8 rounded-full opacity-0 transition group-hover/block:opacity-40 group-hover/h:!opacity-100" style={{ background: color }} />
          </div>
        )}
      </div>

      {drag && <Ghost drag={drag} from={from} color={color} live={!!dragging} />}
    </>
  );
});

function Ghost({ drag, from, color, live }: { drag: DragState; from: string; color: string; live: boolean }) {
  const s = diffDays(drag.first, from), e = diffDays(drag.last, from);
  const bad = !!drag.conflict;
  const c = bad ? "var(--danger)" : color;
  return (
    <div
      data-ghost
      className={cx("pointer-events-none absolute inset-x-1 z-[5] rounded-[12px] border border-dashed", !live && "animate-pulse")}
      style={{ top: s * ROW_H + 2, height: (e - s + 1) * ROW_H - 4, borderColor: c, background: `color-mix(in srgb, ${c} 13%, var(--app))` }}
    >
      <div className={cx("sticky flex justify-center px-1.5 pt-1.5", drag.mode === "end" && "h-full items-end pb-1.5")} style={{ top: HEAD_H }}>
        <div className="max-w-full truncate rounded-md bg-elevated px-2 py-1 text-[11.5px] font-medium tabular-nums text-fg shadow-pop">
          {bad ? (
            <span className="text-danger">Overlaps “{drag.conflict}”</span>
          ) : (
            <>
              {fmtDay(drag.first)}{drag.last !== drag.first && <> <span className="text-subtle">→</span> {fmtDay(drag.last)}</>}
              <span className="text-subtle"> · {plural(drag.days, "day")}</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Small status square used inside day cells. Clickable (toggle done) for today and past days. */
export function StatusBox({ status, missed, color, future, onClick }:
  { status: Status; missed?: boolean; color: string; future?: boolean; onClick?: () => void }) {
  const label = status === "done" ? "Done — mark not done" : status === "partial" ? "Partial — mark done" : status === "skipped" ? "Skipped — mark done" : missed ? "Missed — mark done" : future ? "Upcoming" : "Mark done";
  const style: React.CSSProperties =
    status === "done" ? { background: color, borderColor: color }
      : status === "partial" ? { borderColor: color, background: `linear-gradient(135deg, ${tint(color, 55)} 50%, transparent 50%)` }
        : status === "skipped" ? { borderColor: "var(--line-strong)" }
          : missed ? { borderColor: "color-mix(in srgb, var(--warning) 70%, transparent)", borderStyle: "dashed" }
            : { borderColor: future ? tint(color, 35) : tint(color, 70) };
  const inner = status === "done"
    ? <CheckIcon size={10} strokeWidth={3.25} className="text-app" />
    : status === "skipped" ? <X size={10} strokeWidth={2.75} className="text-subtle" />
      : onClick ? <CheckIcon size={10} strokeWidth={3} className="opacity-0 transition group-hover/box:opacity-50" style={{ color }} /> : null;
  if (!onClick) {
    return <span aria-label={label} title={label} className="grid h-3.5 w-3.5 shrink-0 place-items-center rounded-[4px] border-[1.5px]" style={style}>{inner}</span>;
  }
  return (
    <button
      type="button" aria-label={label} title={label}
      onClick={(ev) => { ev.stopPropagation(); onClick(); }}
      className="group/box -m-1 grid shrink-0 place-items-center rounded-md p-1 transition hover:bg-active"
    >
      <span className="grid h-3.5 w-3.5 place-items-center rounded-[4px] border-[1.5px] transition-colors" style={style}>{inner}</span>
    </button>
  );
}
