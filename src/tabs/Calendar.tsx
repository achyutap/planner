import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDownWideNarrow, CalendarDays, ChevronLeft, ChevronRight, Columns3, GripVertical, Plus, TriangleAlert } from "lucide-react";
import type { CalendarBundle, DayEntry, Subject, Topic } from "../../shared/types";
import { addDays, diffDays, nowIn } from "../../shared/dates";
import { mutate, useApi } from "../api";
import { Button, DatePopover, Empty, IconButton, Popover, Spinner, cx, useToast } from "../ui";
import { useMe, useRoute } from "../App";
import { useSettings } from "../settings/useSettings";
import { TopicFormModal } from "../components/TopicForm";
import { DayEntryModal } from "../components/DayEntryModal";
import { HEAD_H, ROW_H, buildEntryMap, buildEventMap, buildLayouts, entryKey, type TopicLayout } from "../calendar/model";
import { SubjectColumn } from "../calendar/SubjectColumn";
import { AddSubjectForm, AddSubjectHeader, SubjectHeader } from "../calendar/SubjectHeader";
import { DateGutter, RowLayer } from "../calendar/Gutter";
import { clampWidth, gridTemplate, useColWidths } from "../calendar/colWidths";
import { touchDragActive } from "../calendar/drag";
import type { TopicPatch } from "../calendar/TopicBlock";
import { fmtMonth } from "../calendar/format";
import { ColumnDragOverlay, useColumnDrag } from "../calendar/useColumnDrag";

const BACK = 60;      // days loaded before today initially
const AHEAD = 120;    // days loaded after today initially
const EXTEND_BACK = 60;
const EXTEND_AHEAD = 90;
const EDGE_ROWS = 20; // extend when this close to either end
const OVERSCAN = 12;  // extra rows rendered above/below the viewport
const BUCKET = 8;     // re-render only when the top row crosses a bucket boundary
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Global drag styles (cursor + no text selection while any calendar drag is active). */
const DRAG_CSS = "html.cal-dragging, html.cal-dragging * { cursor: var(--cal-cursor, grabbing) !important; user-select: none !important; -webkit-user-select: none !important; }";

type ModalState =
  | { kind: "topic"; topic?: Topic; subjectId?: number; startDate?: string; endDate?: string }
  | { kind: "day"; topic: Topic; subject: Subject; date: string; entry?: DayEntry }
  | null;

function useToday(tz: string) {
  const [today, setToday] = useState(() => nowIn(tz).date);
  useEffect(() => {
    setToday(nowIn(tz).date);
    const id = setInterval(() => setToday(nowIn(tz).date), 60_000);
    return () => clearInterval(id);
  }, [tz]);
  return today;
}

function useNarrow() {
  const q = "(max-width: 639px)";
  const [n, setN] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const h = () => setN(m.matches);
    m.addEventListener("change", h);
    return () => m.removeEventListener("change", h);
  }, []);
  return n;
}

export default function Calendar() {
  const { me } = useMe();
  const toast = useToast();
  const today = useToday(me.settings.tz);
  const { param } = useRoute();
  const narrow = useNarrow();

  // Loaded window [from, to]; grows when scrolling near either end.
  const initial = param && ISO.test(param) ? param : today;
  const [from, setFrom] = useState(() => addDays(initial < today ? initial : today, -BACK));
  const [to, setTo] = useState(() => addDays(initial > today ? initial : today, AHEAD));
  const rowCount = diffDays(to, from) + 1;

  const { data, error } = useApi<CalendarBundle>(`/calendar?from=${from}&to=${to}`);

  /** Column order just dropped by a drag, shown until the server's copy comes back. */
  const [order, setOrder] = useState<number[] | null>(null);
  useEffect(() => setOrder(null), [data?.subjects]);
  const subjects = useMemo(() => {
    const base = (data?.subjects ?? []).filter((s) => !s.archived).sort((a, b) => a.position - b.position || a.id - b.id);
    if (!order) return base;
    const at = new Map(order.map((id, i) => [id, i]));
    return [...base].sort((a, b) => (at.get(a.id) ?? 1e9) - (at.get(b.id) ?? 1e9));
  }, [data?.subjects, order]);
  const subjectsById = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const layouts = useMemo(() => buildLayouts(data?.topics ?? []), [data?.topics]);
  const entries = useMemo(() => buildEntryMap(data?.entries ?? []), [data?.entries]);
  const events = useMemo(() => buildEventMap(data?.events ?? [], data?.subjects ?? [], from, to), [data?.events, data?.subjects, from, to]);

  /* ───────── scrolling / virtualization ───────── */
  const scroller = useRef<HTMLDivElement>(null);
  const colDrag = useColumnDrag(subjects.map((s) => s.id), scroller, (ids) => {
    setOrder(ids);
    mutate("/subjects/reorder", "POST", { ids }).catch((e) => { setOrder(null); toast(e instanceof Error ? e.message : "Could not move the subject", "err"); });
  });
  /** Columns in order of their default time (earliest first, no time last); equal ones keep their order. */
  const sortByTime = () => {
    const sorted = [...subjects].sort((a, b) =>
      a.default_start && b.default_start ? a.default_start.localeCompare(b.default_start) : a.default_start ? -1 : b.default_start ? 1 : 0);
    const ids = sorted.map((s) => s.id);
    if (ids.every((id, i) => id === subjects[i].id)) return toast("Already in time order");
    setOrder(ids);
    mutate("/subjects/reorder", "POST", { ids })
      .then(() => toast("Subjects sorted by time"))
      .catch((e) => { setOrder(null); toast(e instanceof Error ? e.message : "Could not sort", "err"); });
  };
  const dragFlags = useMemo(() => ({ justDragged: colDrag.justDragged, pressing: colDrag.pressing }), [colDrag.justDragged, colDrag.pressing]);
  const [vis, setVis] = useState(() => ({ first: addDays(initial, -OVERSCAN), n: 24 }));
  /** First (partially) visible date — used to name topics whose title bar is scrolled above the view. */
  const [topDate, setTopDate] = useState(initial);
  const [month, setMonth] = useState(initial.slice(0, 7));
  const [flash, setFlash] = useState<string | null>(null);
  const scrollReq = useRef<{ date: string; smooth: boolean; exact?: boolean } | null>({ date: initial, smooth: false });
  const prevFrom = useRef(from);
  const extending = useRef({ back: false, ahead: false });
  const live = useRef({ from, rowCount });
  live.current = { from, rowCount };
  const [, force] = useState(0);
  /** While a programmatic smooth scroll runs, don't extend the window (prepending would derail it). */
  const smoothUntil = useRef(0);
  const hasGrid = subjects.length > 0;

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const { from, rowCount } = live.current;
    const top = el.scrollTop;
    const firstRow = Math.floor(top / ROW_H);
    const bucket = Math.floor(firstRow / BUCKET) * BUCKET;
    const n = Math.ceil(el.clientHeight / ROW_H) + BUCKET;
    const first = addDays(from, bucket);
    setVis((v) => (v.first === first && v.n === n ? v : { first, n }));
    setMonth(addDays(from, Math.min(rowCount - 1, firstRow + 2)).slice(0, 7));
    setTopDate(addDays(from, Math.min(rowCount - 1, firstRow)));
    if (performance.now() < smoothUntil.current) return;
    if (top < EDGE_ROWS * ROW_H && !extending.current.back) {
      extending.current.back = true;
      setFrom((f) => addDays(f, -EXTEND_BACK));
    }
    if (top + el.clientHeight > (rowCount - EDGE_ROWS) * ROW_H && !extending.current.ahead) {
      extending.current.ahead = true;
      setTo((t) => addDays(t, EXTEND_AHEAD));
    }
  }, []);

  const raf = useRef(0);
  const onScroll = useCallback(() => {
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => { raf.current = 0; measure(); });
  }, [measure]);

  useEffect(() => { extending.current.ahead = false; }, [to]);

  // Runs after every render: honour pending scroll requests, else keep position stable when rows were prepended.
  useLayoutEffect(() => {
    const el = scroller.current;
    const prev = prevFrom.current;
    prevFrom.current = from;
    if (prev !== from) extending.current.back = false;
    if (!el) return;
    const req = scrollReq.current;
    if (req) {
      scrollReq.current = null;
      const top = Math.max(0, (diffDays(req.date, from) - (req.exact ? 0 : 2)) * ROW_H);
      const smooth = req.smooth && Math.abs(el.scrollTop - top) < 80 * ROW_H;
      if (smooth) {
        smoothUntil.current = performance.now() + 900;
        setTimeout(measure, 950);
      }
      el.scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
      measure();
      return;
    }
    if (prev !== from) {
      el.scrollTop += diffDays(prev, from) * ROW_H;
      measure();
    }
  });

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    // Touch drags (after a long-press) must not scroll the page.
    const tm = (e: TouchEvent) => { if (touchDragActive.current) e.preventDefault(); };
    el.addEventListener("touchmove", tm, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener("touchmove", tm); };
  }, [hasGrid, measure]);

  const jumpTo = useCallback((date: string, smooth = true, exact = false) => {
    const { from: f, rowCount: rc } = live.current;
    const t = addDays(f, rc - 1);
    if (date < addDays(f, EDGE_ROWS + 5)) setFrom(addDays(date, -BACK));
    if (date > addDays(t, -EDGE_ROWS - 30)) setTo(addDays(date, AHEAD));
    scrollReq.current = { date, smooth, exact };
    force((x) => x + 1);
  }, []);

  const jumpMonth = (dir: -1 | 1) => {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + dir, 1)).toISOString().slice(0, 10);
    jumpTo(d, true, true);
  };

  // Deep link: #calendar/2026-12-10
  const handledParam = useRef(param && ISO.test(param) ? param : undefined); // initial scroll is already queued
  useEffect(() => {
    if (!param || !ISO.test(param)) return;
    setFlash(param); // stays highlighted while you stay here, so you can see which day you came from
    if (handledParam.current !== param) {
      handledParam.current = param;
      jumpTo(param, true);
    }
  }, [param, jumpTo]);

  /* ───────── column widths ───────── */
  const { widths, save: saveWidth } = useColWidths();
  const gridRef = useRef<HTMLDivElement>(null);
  const dateW = narrow ? 62 : 140;
  const addW = narrow ? 96 : 120;
  // At most 4 subject columns fit on screen on a laptop, 3 on a tablet, 1 on a phone; more scroll sideways.
  const [viewW, setViewW] = useState(() => (typeof window !== "undefined" ? window.innerWidth - (window.innerWidth >= 768 ? 232 : 0) : 1280));
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasGrid]);
  const maxVisible = typeof window !== "undefined" && window.innerWidth < 768 ? 1 : typeof window !== "undefined" && window.innerWidth < 1200 ? 3 : 4;
  // Column width is the same however many subjects there are: sized so `maxVisible` fit with room left for the
  // next one to peek in at the edge. With fewer subjects the columns keep that width and don't stretch.
  const peek = narrow ? 64 : 56;
  const colMin = Math.max(narrow ? 140 : 180, Math.floor((viewW - dateW - peek) / maxVisible));
  const ids = useMemo(() => subjects.map((s) => s.id), [subjects]);
  const { template, minWidth } = gridTemplate(ids, widths, dateW, colMin, addW);
  const geo = useRef({ ids, widths, dateW, colMin, addW });
  geo.current = { ids, widths, dateW, colMin, addW };

  const onResizeStart = useCallback((e: React.PointerEvent, id: number, cell: HTMLElement) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const w0 = cell.getBoundingClientRect().width;
    let w = w0;
    const grid = gridRef.current;
    const apply = (width: number | null) => {
      if (!grid) return;
      const g = geo.current;
      const next = { ...g.widths };
      if (width != null) next[id] = width;
      const t = gridTemplate(g.ids, next, g.dateW, g.colMin, g.addW);
      grid.style.gridTemplateColumns = t.template;
      grid.style.minWidth = `${t.minWidth}px`;
    };
    document.documentElement.style.setProperty("--cal-cursor", "col-resize");
    document.documentElement.classList.add("cal-dragging");
    handle.dataset.active = "";
    // Full-height guide line while resizing.
    const left0 = cell.getBoundingClientRect().left;
    const sr = scroller.current?.getBoundingClientRect();
    const guide = document.createElement("div");
    guide.style.cssText = `position:fixed;z-index:60;pointer-events:none;width:2px;background:var(--accent);opacity:.7;top:${sr?.top ?? 0}px;height:${sr?.height ?? innerHeight}px;left:${left0 + w0 - 2}px`;
    document.body.appendChild(guide);
    const move = (ev: PointerEvent) => { w = clampWidth(w0 + ev.clientX - x0); apply(w); guide.style.left = `${left0 + w - 2}px`; };
    const end = (commit: boolean) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", cancel);
      removeEventListener("keydown", key, true);
      document.documentElement.classList.remove("cal-dragging");
      delete handle.dataset.active;
      guide.remove();
      if (commit && Math.abs(w - w0) >= 1) saveWidth(id, w);
      else apply(geo.current.widths[id] ?? null);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.stopPropagation(); end(false); } };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", cancel);
    addEventListener("keydown", key, true);
  }, [saveWidth]);
  const onResetWidth = useCallback((id: number) => saveWidth(id, null), [saveWidth]);

  /* ───────── actions + modals ───────── */
  const [modal, setModal] = useState<ModalState>(null);
  const lookups = useRef({ subjectsById, entries, today });
  lookups.current = { subjectsById, entries, today };
  const onDay = useCallback((topic: Topic, date: string) => {
    const { subjectsById, entries } = lookups.current;
    const subject = subjectsById.get(topic.subject_id);
    if (subject) setModal({ kind: "day", topic, subject, date, entry: entries.get(entryKey(topic.id, date)) });
  }, []);
  const onEditTopic = useCallback((topic: Topic) => setModal({ kind: "topic", topic }), []);
  const onCreate = useCallback((subjectId: number, startDate: string, endDate?: string) => {
    if (startDate < lookups.current.today) return;
    setModal({ kind: "topic", subjectId, startDate, endDate });
  }, []);
  const onToggle = useCallback((topic: Topic, date: string, entry: DayEntry | undefined) => {
    const next = entry?.status === "done" ? "pending" : "done";
    mutate(`/entries/${topic.id}/${date}`, "PUT", { status: next })
      .catch((e) => toast(e instanceof Error ? e.message : "Could not update", "err"));
  }, [toast]);
  const onCommit = useCallback(async (topic: Topic, patch: TopicPatch) => {
    try {
      await mutate(`/topics/${topic.id}`, "PATCH", patch);
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not update the topic", "err");
      return false;
    }
  }, [toast]);
  const closeModal = useCallback(() => setModal(null), []);

  /* ───────── render ───────── */
  const v0 = Math.max(0, diffDays(vis.first, from) - OVERSCAN);
  const v1 = Math.min(rowCount - 1, diffDays(vis.first, from) + vis.n + OVERSCAN);
  const todayIdx = diffDays(today, from);
  const rows = useMemo(() => {
    const r: number[] = [];
    for (let i = v0; i <= v1; i++) r.push(i);
    return r;
  }, [v0, v1]);

  const [jumpBtn, setJumpBtn] = useState<HTMLSpanElement | null>(null);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [newSubBtn, setNewSubBtn] = useState<HTMLSpanElement | null>(null);
  const [newSubOpen, setNewSubOpen] = useState(false);
  const toolbar = (
    <div className="relative z-10 flex h-14 shrink-0 items-center gap-1.5 border-b border-line bg-app/85 px-3 backdrop-blur-xl sm:gap-2 sm:px-6">
      <h1 className="mr-1 min-w-0 truncate font-display text-[26px] font-normal leading-none tracking-tight sm:mr-2 sm:text-[30px]">{fmtMonth(`${month}-01`)}</h1>
      <div className="flex items-center">
        <IconButton label="Previous month" onClick={() => jumpMonth(-1)}><ChevronLeft size={16} strokeWidth={1.6} /></IconButton>
        <IconButton label="Next month" onClick={() => jumpMonth(1)}><ChevronRight size={16} strokeWidth={1.6} /></IconButton>
      </div>
      <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
        <Button variant="secondary" size="sm" onClick={() => jumpTo(today)}>Today</Button>
        <span ref={setJumpBtn} className="inline-flex">
          <IconButton label="Jump to date" onClick={() => setJumpOpen((o) => !o)}>
            <CalendarDays size={16} strokeWidth={1.6} />
          </IconButton>
        </span>
        <DatePopover anchor={jumpBtn} open={jumpOpen} onClose={() => setJumpOpen(false)} today={today} align="end" onPick={jumpTo} />
        {subjects.length >= 2 && (
          narrow
            ? <IconButton label="Sort subjects by time" onClick={sortByTime}><ArrowDownWideNarrow size={16} strokeWidth={1.6} className="-rotate-90" /></IconButton>
            : <Button variant="secondary" size="sm" onClick={sortByTime} title="Put the subject columns in order of their default time">
                <ArrowDownWideNarrow size={15} strokeWidth={1.6} className="-rotate-90" />Sort by time
              </Button>
        )}
        {hasGrid && (
          <>
            <span ref={setNewSubBtn} className="inline-flex" data-tour="add-subject">
              {narrow
                ? <Button size="sm" className="!px-2" aria-label="New subject" onClick={() => setNewSubOpen((o) => !o)}><Plus size={16} strokeWidth={1.6} /></Button>
                : <Button size="sm" onClick={() => setNewSubOpen((o) => !o)}><Plus size={15} strokeWidth={1.6} />New subject</Button>}
            </span>
            <Popover anchor={newSubBtn} open={newSubOpen} onClose={() => setNewSubOpen(false)} width={316} align="end" className="!p-3">
              <div className="mb-2.5 text-[12px] font-medium text-subtle">New subject</div>
              <AddSubjectForm subjects={data?.subjects ?? []} onDone={() => setNewSubOpen(false)} />
            </Popover>
          </>
        )}
      </div>
    </div>
  );

  let body: React.ReactNode;
  if (!data) {
    body = error
      ? <Empty icon={<TriangleAlert size={20} strokeWidth={1.75} />} title="Couldn't load the calendar">{error.message}</Empty>
      : <div className="grid flex-1 place-items-center"><Spinner /></div>;
  } else if (!hasGrid) {
    body = <NoSubjects subjects={data.subjects} />;
  } else {
    body = (
      <div ref={scroller} onScroll={onScroll} className="relative min-h-0 flex-1 overflow-auto overscroll-contain">
        <div ref={gridRef} className="grid" style={{ gridTemplateColumns: template, gridTemplateRows: `${HEAD_H}px ${rowCount * ROW_H}px`, minWidth }}>
          {/* ── header row ── */}
          <div className="sticky left-0 top-0 z-[6] flex items-end justify-center border-b border-r border-line bg-app pb-1.5" style={{ gridRow: 1, gridColumn: 1 }}
            title={`Times are in ${me.settings.tz}`}>
            <span className="text-[10.5px] font-medium tabular-nums tracking-[.02em] text-subtle">{narrow ? tzLabel(me.settings.tz).replace("GMT", "") : tzLabel(me.settings.tz)}</span>
          </div>
          {subjects.map((s, i) => (
            <div key={s.id} data-tour={i === 0 ? "subject-head" : undefined} className="sticky top-0 z-[4] border-b border-l border-line bg-app/90 backdrop-blur-xl" style={{ gridRow: 1, gridColumn: i + 2 }}>
              <SubjectHeader subject={s} current={layouts.get(s.id)?.find((l) => l.first < topDate && l.last >= topDate)?.topic.title ?? null} index={i} ordered={subjects} topicCount={layouts.get(s.id)?.length ?? 0}
                onResizeStart={onResizeStart} onResetWidth={onResetWidth}
                onDragStart={colDrag.start} dragFlags={dragFlags} dragging={colDrag.drag?.id === s.id} />
            </div>
          ))}
          <div className="sticky top-0 z-[4] flex items-center border-b border-l border-line bg-app/90 px-1.5 backdrop-blur-xl" style={{ gridRow: 1, gridColumn: subjects.length + 2 }}>
            <AddSubjectHeader subjects={data.subjects} />
          </div>

          {/* ── row backgrounds (hairlines / weekend / today / month boundaries) ── */}
          <RowLayer rows={rows} from={from} today={today} flash={flash} />

          {/* ── subject columns ── */}
          {subjects.map((s, i) => (
            <div key={s.id} style={{ gridRow: 2, gridColumn: i + 2 }} className="relative z-[1]">
              <SubjectColumn
                subject={s} layouts={layouts.get(s.id) ?? EMPTY_LAYOUTS} entries={entries}
                from={from} rowCount={rowCount} v0={v0} v1={v1} today={today} scroller={scroller}
                onDay={onDay} onEditTopic={onEditTopic} onCreate={onCreate} onToggle={onToggle} onCommit={onCommit}
              />
            </div>
          ))}
          <div className="border-l border-line" style={{ gridRow: 2, gridColumn: subjects.length + 2 }} />

          {/* ── past: gently receded ── */}
          {todayIdx > 0 && (
            <div className="pointer-events-none relative z-[2]" style={{ gridRow: 2, gridColumn: "2 / -1" }}>
              <div className="absolute inset-x-0 top-0 bg-[color-mix(in_srgb,var(--app)_30%,transparent)]" style={{ height: Math.min(todayIdx, rowCount) * ROW_H }} />
            </div>
          )}

          {/* ── the day opened from Today: a light band across the columns ── */}
          {flash && diffDays(flash, from) >= 0 && diffDays(flash, from) < rowCount && (
            <div className="pointer-events-none relative z-[2]" style={{ gridRow: 2, gridColumn: "2 / -1" }}>
              <div className="absolute inset-x-0 animate-fade border-y border-accent/25 bg-[color-mix(in_srgb,var(--accent)_5%,transparent)]"
                style={{ top: diffDays(flash, from) * ROW_H, height: ROW_H }} />
            </div>
          )}

          {/* ── sticky date gutter ── */}
          <DateGutter rows={rows} from={from} today={today} flash={flash} events={events} narrow={narrow} rowCount={rowCount} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <style>{DRAG_CSS}</style>
      {toolbar}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {body}
        {subjects.length >= 2 && !me.settings.dragHintDone && <DragHint narrow={narrow} />}
      </div>
      <ColumnDragOverlay drag={colDrag.drag} />
      <TopicFormModal
        open={modal?.kind === "topic"} onClose={closeModal}
        topic={modal?.kind === "topic" ? modal.topic : undefined}
        subjectId={modal?.kind === "topic" ? modal.subjectId : undefined}
        startDate={modal?.kind === "topic" ? modal.startDate : undefined}
        endDate={modal?.kind === "topic" ? modal.endDate : undefined}
      />
      {modal?.kind === "day" && (
        <DayEntryModal open onClose={closeModal} topic={modal.topic} subject={modal.subject} date={modal.date} entry={modal.entry} />
      )}
    </div>
  );
}

const EMPTY_LAYOUTS: TopicLayout[] = [];

/** One-time tip, shown once there are two or more subjects: columns can be dragged into any order. */
function DragHint({ narrow }: { narrow: boolean }) {
  const { save } = useSettings();
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <div className="absolute z-[8] w-[min(300px,calc(100%-24px))] animate-rise rounded-[14px] bg-elevated p-3.5 shadow-pop"
      style={{ top: HEAD_H + 10, left: narrow ? 12 : 76 }} role="status">
      <span className="absolute -top-1.5 left-8 h-3 w-3 rotate-45 rounded-[2px] bg-elevated" />
      <div className="flex items-start gap-2.5">
        <GripVertical size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent" />
        <div className="min-w-0">
          <div className="text-[13.5px] font-medium text-fg">Arrange your subjects</div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
            {narrow ? "Press and hold" : "Hold"} a subject's name, then drag it left or right to put the columns in any order.
            Move left / right in its menu works too.
          </p>
          <Button size="sm" className="mt-2.5" onClick={() => { setGone(true); save({ dragHintDone: true }); }}>Got it</Button>
        </div>
      </div>
    </div>
  );
}

/** "GMT+5:30" for the corner cell. */
function tzLabel(tz: string): string {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(new Date())
      .find((p) => p.type === "timeZoneName")?.value ?? "";
  } catch {
    return "";
  }
}

function NoSubjects({ subjects }: { subjects: Subject[] }) {
  const [btn, setBtn] = useState<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <div className="grid flex-1 place-items-center p-6">
      <Empty
        icon={<Columns3 size={20} strokeWidth={1.75} />}
        title="Plan your first subject"
        action={<span ref={setBtn} className="inline-flex" data-tour="add-subject"><Button onClick={() => setOpen((o) => !o)}><Plus size={15} strokeWidth={1.6} />Add your first subject</Button></span>}
      >
        Each subject becomes a column. Then click a day in its column — or drag across several days — to plan a topic.
      </Empty>
      <Popover anchor={btn} open={open} onClose={() => setOpen(false)} width={316} align="start" className={cx("!p-3")}>
        <div className="mb-2.5 text-[12px] font-medium text-subtle">New subject</div>
        <AddSubjectForm subjects={subjects} onDone={() => setOpen(false)} />
      </Popover>
    </div>
  );
}
