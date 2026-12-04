import { memo, useCallback, useRef, useState } from "react";
import { Plus } from "lucide-react";
import type { DayEntry, Subject, Topic } from "../../shared/types";
import { addDays, diffDays } from "../../shared/dates";
import { HEAD_H, ROW_H, type TopicLayout } from "./model";
import { trackGesture } from "./drag";
import { fmtDay, plural, tint } from "./format";
import { TopicBlock, type TopicPatch } from "./TopicBlock";

type Props = {
  subject: Subject;
  layouts: TopicLayout[];
  entries: Map<string, DayEntry>;
  /** first date of the loaded window (row 0) */
  from: string;
  rowCount: number;
  /** visible (rendered) row index range, inclusive */
  v0: number;
  v1: number;
  today: string;
  scroller: React.RefObject<HTMLDivElement | null>;
  onDay: (topic: Topic, date: string) => void;
  onEditTopic: (topic: Topic) => void;
  onCreate: (subjectId: number, startDate: string, endDate?: string) => void;
  onToggle: (topic: Topic, date: string, entry: DayEntry | undefined) => void;
  onCommit: (topic: Topic, patch: TopicPatch) => Promise<boolean>;
};

type Range = { a: string; b: string };

const PAST_TIP = "Past days are read-only for new topics";

/** One subject column: topic blocks + empty-cell interactions (hover ghost, click/drag to create). */
export const SubjectColumn = memo(function SubjectColumn(p: Props) {
  const { subject, layouts, entries, from, rowCount, v0, v1, today } = p;
  const colRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState<Range | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const latest = useRef(p);
  latest.current = p;

  const dateAt = (clientY: number) => {
    const r = colRef.current!.getBoundingClientRect();
    const { from, rowCount } = latest.current;
    return addDays(from, Math.max(0, Math.min(rowCount - 1, Math.floor((clientY - r.top) / ROW_H))));
  };
  const overBlock = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.("[data-topic],[data-ghost]");

  /** Free dates around `d` (bounded by neighbouring topics and today) so a new topic never overlaps. */
  const freeRange = (d: string) => {
    const { layouts, today } = latest.current;
    let lo = today, hi: string | null = null;
    for (const l of layouts) {
      if (l.last < d) { const n = addDays(l.last, 1); if (n > lo) lo = n; }
      else if (l.first > d) { const n = addDays(l.first, -1); if (!hi || n < hi) hi = n; }
    }
    return { lo, hi };
  };

  const hideGhost = () => { if (ghostRef.current) ghostRef.current.style.display = "none"; };

  const onPointerMove = (e: React.PointerEvent) => {
    const col = colRef.current!;
    const g = ghostRef.current;
    if (e.pointerType !== "mouse" || range) return;
    if (overBlock(e.target)) { hideGhost(); col.style.cursor = ""; col.title = ""; return; }
    const d = dateAt(e.clientY);
    const past = d < latest.current.today;
    col.style.cursor = past ? "default" : "pointer";
    col.title = past ? PAST_TIP : "";
    if (!g) return;
    if (past) return hideGhost();
    g.style.display = "flex";
    g.style.transform = `translateY(${diffDays(d, latest.current.from) * ROW_H}px)`;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.pointerType === "mouse" && e.button !== 0) || overBlock(e.target)) return;
    const a = dateAt(e.clientY);
    if (a < latest.current.today) return;
    const { lo, hi } = freeRange(a);
    if (e.pointerType === "mouse") e.preventDefault();
    let cur: Range | null = null;
    const clamp = (d: string) => (d < lo ? lo : hi && d > hi ? hi : d);
    trackGesture({
      e, scroller: p.scroller.current, topInset: HEAD_H,
      onStart: () => { hideGhost(); document.documentElement.style.setProperty("--cal-cursor", "ns-resize"); },
      onMove: (y) => {
        const b = clamp(dateAt(y));
        if (!cur || cur.b !== b) { cur = { a, b }; setRange(cur); }
      },
      onEnd: () => {
        setRange(null);
        if (!cur) return;
        const s = cur.a < cur.b ? cur.a : cur.b, t = cur.a < cur.b ? cur.b : cur.a;
        latest.current.onCreate(latest.current.subject.id, s, t);
      },
      onCancel: () => setRange(null),
    });
  };

  const onClick = (e: React.MouseEvent) => {
    if (overBlock(e.target)) return;
    const d = dateAt(e.clientY);
    if (d < latest.current.today) return;
    p.onCreate(subject.id, d);
  };

  const onActive = useCallback((id: number | null) => setActiveId(id), []);

  return (
    <div
      ref={colRef}
      className="relative select-none border-l border-line"
      style={{ height: rowCount * ROW_H, touchAction: "pan-x pan-y" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerLeave={hideGhost}
      onClick={onClick}
      onContextMenu={(e) => {
        // Right-click on an empty part of the column → this subject's menu at the cursor (mouse only; touch long-press drags).
        if (overBlock(e.target) || (e.nativeEvent as PointerEvent).pointerType === "touch") return;
        e.preventDefault();
        dispatchEvent(new CustomEvent("planner:subject-menu", { detail: { id: subject.id, x: e.clientX, y: e.clientY } }));
      }}
    >
      {/* hover ghost — moved imperatively, so hovering never re-renders */}
      <div
        ref={ghostRef} aria-hidden
        className="pointer-events-none absolute inset-x-1 top-0.5 hidden items-center gap-1.5 rounded-[12px] border border-dashed px-3 text-[12px] font-medium text-muted"
        style={{ height: ROW_H - 4, borderColor: tint(subject.color, 40), background: tint(subject.color, 5) }}
      >
        <Plus size={13} strokeWidth={1.6} style={{ color: subject.color }} />New topic
      </div>

      {layouts.map((l) => {
        const s = diffDays(l.first, from), e = diffDays(l.last, from);
        if ((e < v0 || s > v1) && l.topic.id !== activeId) return null;
        return (
          <TopicBlock
            key={l.topic.id} layout={l} subject={subject} s={s} e={e} v0={v0} v1={v1}
            from={from} today={today} entries={entries} siblings={layouts} scroller={p.scroller}
            onDay={p.onDay} onEditTopic={p.onEditTopic} onToggle={p.onToggle} onCommit={p.onCommit} onActive={onActive}
          />
        );
      })}

      {range && <CreatePreview range={range} from={from} color={subject.color} />}
    </div>
  );
});

function CreatePreview({ range, from, color }: { range: Range; from: string; color: string }) {
  const a = range.a < range.b ? range.a : range.b, b = range.a < range.b ? range.b : range.a;
  const s = diffDays(a, from), n = diffDays(b, a) + 1;
  return (
    <div
      className="pointer-events-none absolute inset-x-1 z-[5] flex items-start justify-center rounded-[12px] border border-dashed pt-1.5"
      style={{ top: s * ROW_H + 2, height: n * ROW_H - 4, borderColor: color, background: tint(color, 12) }}
    >
      <div className="sticky max-w-[calc(100%-8px)] truncate rounded-md bg-elevated px-2 py-1 text-[11.5px] font-medium tabular-nums text-fg shadow-pop" style={{ top: HEAD_H + 6 }}>
        {fmtDay(a)}{n > 1 && <> <span className="text-subtle">→</span> {fmtDay(b)}</>}
        <span className="text-subtle"> · {plural(n, "day")}</span>
      </div>
    </div>
  );
}
