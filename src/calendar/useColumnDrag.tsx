import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/**
 * Reorder subject columns by dragging their header.
 * - Mouse / pen: press on the subject name and move a few pixels.
 * - Touch: hold the name for a moment (so a normal swipe still scrolls the calendar), then drag.
 * While dragging, a line shows where the column will land; near the edges the calendar scrolls sideways.
 * The header cells are found by their `data-subject-head` attribute (in on-screen order).
 */
export interface ColumnDrag {
  id: number;
  name: string;
  x: number; y: number;          // pointer
  lineX: number; top: number; h: number;
}

const HOLD_MS = 320;

export function useColumnDrag(ids: number[], scroller: RefObject<HTMLDivElement | null>, onDrop: (ids: number[]) => void) {
  const [drag, setDrag] = useState<ColumnDrag | null>(null);
  const live = useRef({ ids, onDrop });
  live.current = { ids, onDrop };
  /** True right after a drag, so the header's click (which opens its menu) is ignored. */
  const justDragged = useRef(false);
  /** True while a touch press might become a drag (blocks the long-press context menu). */
  const pressing = useRef(false);
  const cleanupRef = useRef<() => void>(() => {});

  useEffect(() => () => cleanupRef.current(), []);

  const start = useCallback((e: React.PointerEvent, id: number, name: string) => {
    if (e.button !== 0) return;
    const touch = e.pointerType === "touch";
    const sx = e.clientX, sy = e.clientY;
    let px = sx, py = sy, active = false, to = -1, timer = 0, raf = 0;
    pressing.current = touch;

    const heads = () => [...document.querySelectorAll<HTMLElement>("[data-subject-head]")]
      .map((el) => ({ id: Number(el.dataset.subjectHead), r: el.getBoundingClientRect() }));

    const update = () => {
      const hs = heads();
      if (!hs.length) return;
      to = hs.length;
      for (let i = 0; i < hs.length; i++) if (px < hs[i].r.left + hs[i].r.width / 2) { to = i; break; }
      const lineX = to < hs.length ? hs[to].r.left : hs[hs.length - 1].r.right;
      const sc = scroller.current?.getBoundingClientRect();
      const top = hs[0].r.top;
      setDrag({ id, name, x: px, y: py, lineX, top, h: (sc ? sc.bottom : window.innerHeight) - top });
    };

    // Scroll sideways while the pointer is near the left (past the date gutter) or right edge.
    const autoScroll = () => {
      const sc = scroller.current;
      if (active && sc) {
        const r = sc.getBoundingClientRect();
        const dx = px < r.left + 90 ? -12 : px > r.right - 48 ? 12 : 0;
        if (dx) { sc.scrollLeft += dx; update(); }
      }
      raf = requestAnimationFrame(autoScroll);
    };

    const activate = () => {
      active = true;
      justDragged.current = true;
      document.documentElement.classList.add("cal-dragging");
      try { navigator.vibrate?.(12); } catch { /* not supported */ }
      update();
      raf = requestAnimationFrame(autoScroll);
    };

    const onMove = (ev: PointerEvent) => {
      px = ev.clientX; py = ev.clientY;
      if (!active) {
        const d = Math.hypot(px - sx, py - sy);
        if (touch) { if (d > 10) cleanup(); } // moved before the hold finished: it's a scroll
        else if (d > 5) activate();
        return;
      }
      update();
    };
    // Once a touch drag is active, stop the browser from scrolling instead.
    const onTouchMove = (ev: TouchEvent) => { if (active) ev.preventDefault(); };

    const onUp = () => {
      if (active && to >= 0) {
        const list = live.current.ids;
        const from = list.indexOf(id);
        const next = list.filter((x) => x !== id);
        next.splice(to > from ? to - 1 : to, 0, id);
        if (next.some((x, i) => x !== list[i])) live.current.onDrop(next);
      }
      cleanup();
    };

    const cleanup = () => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", cleanup);
      window.removeEventListener("touchmove", onTouchMove);
      document.documentElement.classList.remove("cal-dragging");
      pressing.current = false;
      if (active) setTimeout(() => { justDragged.current = false; }, 60);
      active = false;
      setDrag(null);
    };
    cleanupRef.current();
    cleanupRef.current = cleanup;

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", cleanup);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    if (touch) timer = window.setTimeout(activate, HOLD_MS);
  }, [scroller]);

  return { drag, start, justDragged, pressing };
}

/** The drop line + a small label following the pointer. */
export function ColumnDragOverlay({ drag }: { drag: ColumnDrag | null }) {
  if (!drag) return null;
  return (
    <>
      <div className="pointer-events-none fixed z-[60] w-[3px] -translate-x-1/2 rounded-full bg-accent shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_25%,transparent)]"
        style={{ left: drag.lineX, top: drag.top, height: drag.h }} />
      <div className="pointer-events-none fixed z-[61] -translate-x-1/2 -translate-y-[130%] rounded-lg bg-elevated px-2.5 py-1 text-[12.5px] font-medium text-fg shadow-pop"
        style={{ left: drag.x, top: drag.y }}>
        {drag.name}
      </div>
    </>
  );
}
