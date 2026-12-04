/**
 * Pointer-gesture helper shared by the calendar's drag interactions (create, move, resize).
 * - Mouse: the drag starts after a small movement threshold (so clicks stay clicks).
 * - Touch / pen: the drag starts after a long-press, so normal scrolling keeps working.
 *   While a touch drag is active, the scroller's touchmove is cancelled (see `touchDragActive`).
 * - Auto-scrolls the calendar when the pointer is near the top/bottom edge.
 * - Escape cancels.
 */

export const LONG_PRESS_MS = 350;
const MOUSE_THRESHOLD = 4;
const TOUCH_SLOP = 8;
const EDGE = 56;

/** Read by a non-passive touchmove listener on the scroller (installed once in Calendar). */
export const touchDragActive = { current: false };

export type GestureOpts = {
  e: React.PointerEvent | PointerEvent;
  scroller: HTMLElement | null;
  /** Height of the sticky header inside the scroller (auto-scroll zone starts below it). */
  topInset: number;
  /** Start immediately on mouse (no threshold) — e.g. resize handles. */
  immediate?: boolean;
  onStart: () => void;
  onMove: (clientY: number, clientX: number) => void;
  onEnd: () => void;
  onCancel: () => void;
};

export function trackGesture(o: GestureOpts) {
  const { e, scroller } = o;
  const touch = e.pointerType !== "mouse";
  const x0 = e.clientX, y0 = e.clientY, pid = e.pointerId;
  let x = x0, y = y0;
  let active = false;
  let done = false;
  let raf = 0;
  let timer = 0;

  const activate = () => {
    if (active || done) return;
    active = true;
    if (touch) {
      touchDragActive.current = true;
      navigator.vibrate?.(8);
    }
    document.documentElement.classList.add("cal-dragging");
    o.onStart();
    o.onMove(y, x);
    raf = requestAnimationFrame(tick);
  };

  let last = 0;
  let carry = 0;
  const tick = (t: number) => {
    if (!active || !scroller) return;
    const dt = last ? Math.min(50, t - last) : 16;
    last = t;
    const r = scroller.getBoundingClientRect();
    const top = r.top + o.topInset;
    // Speed ramps from 0 to ~720px/s as the pointer goes deeper into the edge zone (frame-rate independent).
    let ratio = 0;
    if (y < top + EDGE) ratio = -Math.min(1, (top + EDGE - y) / EDGE);
    else if (y > r.bottom - EDGE) ratio = Math.min(1, (y - (r.bottom - EDGE)) / EDGE);
    if (ratio) {
      carry += ratio * ratio * Math.sign(ratio) * 0.72 * dt;
      const step = Math.trunc(carry);
      if (step) {
        carry -= step;
        const before = scroller.scrollTop;
        scroller.scrollTop += step;
        if (scroller.scrollTop !== before) o.onMove(y, x);
      }
    } else carry = 0;
    raf = requestAnimationFrame(tick);
  };

  const cleanup = () => {
    done = true;
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    touchDragActive.current = false;
    document.documentElement.classList.remove("cal-dragging");
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", cancel);
    removeEventListener("keydown", key, true);
    removeEventListener("contextmenu", ctx, true);
  };

  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== pid) return;
    x = ev.clientX; y = ev.clientY;
    const dist = Math.hypot(x - x0, y - y0);
    if (!active) {
      if (touch) { if (dist > TOUCH_SLOP) cleanup(); return; } // the user is scrolling
      if (dist > MOUSE_THRESHOLD) activate();
      return;
    }
    ev.preventDefault();
    o.onMove(y, x);
  };

  const up = (ev: PointerEvent) => {
    if (ev.pointerId !== pid) return;
    const was = active;
    cleanup();
    if (was) {
      // Swallow the click that follows a drag so it doesn't open a modal.
      const swallow = (c: MouseEvent) => { c.stopPropagation(); c.preventDefault(); };
      addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => removeEventListener("click", swallow, true), 0);
      o.onEnd();
    }
  };

  const cancel = (ev: PointerEvent) => {
    if (ev.pointerId !== pid) return;
    const was = active;
    cleanup();
    if (was) o.onCancel();
  };

  const key = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape") return;
    ev.stopPropagation();
    const was = active;
    cleanup();
    if (was) o.onCancel();
  };

  const ctx = (ev: Event) => { if (touch) ev.preventDefault(); };

  addEventListener("pointermove", move, { passive: false });
  addEventListener("pointerup", up);
  addEventListener("pointercancel", cancel);
  addEventListener("keydown", key, true);
  addEventListener("contextmenu", ctx, true);

  if (touch) timer = window.setTimeout(activate, LONG_PRESS_MS);
  else if (o.immediate) activate();
}
