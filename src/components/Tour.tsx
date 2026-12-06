/**
 * First-run tutorial: a short guided tour with a spotlight on real parts of the app.
 * Shows automatically while settings.tourDone is false; "Show tutorial" in Settings replays it
 * (dispatches the `planner:tour` event). Finishing or skipping saves tourDone = true.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useMe } from "../App";
import { useSettings } from "../settings/useSettings";
import { Button, cx } from "../ui";
import { isApp } from "../native";

interface Step {
  title: string;
  body: string | ((app: boolean) => string);
  tab?: string;            // switch to this tab first
  target?: string;         // data-tour value to spotlight (first visible match)
  desktopOnly?: boolean;
}

const STEPS: Step[] = [
  { title: "Welcome to Planner", body: "Plan what to study and when, then follow it day by day. This quick tour shows you where everything is. It takes about a minute." },
  { tab: "calendar", target: "add-subject", title: "1. Add your subjects", body: "Each subject is a column on the calendar, for example DBMS or OS. Give it a colour and a default study time; its topics use that time unless you set their own." },
  { tab: "calendar", target: "subject-head", title: "2. Plan topics", body: "A topic is one chunk of study spread over several days, like \"Normalization, 5 days, 7–8 AM\". Click a day in a subject's column, or drag down across several days, to plan one. Rest days such as Sundays are skipped automatically." },
  { tab: "calendar", target: "nav-calendar", title: "3. Work with the calendar", body: "Click a day inside a topic to set that day's goal or write notes, and tick the box when it's done. Drag a topic to move it, or its top or bottom edge to change its dates. Tap a subject's name for its options." },
  { tab: "today", target: "nav-today", title: "4. Today", body: "Your day as a timeline, from the first task to the last, with a dot showing the time now. Use Start, Partial, Skip and Notes on each task. Anything you didn't finish shows up under \"Carried from yesterday\", so nothing gets lost." },
  { tab: "today", target: "quick-task", title: "5. Quick tasks", body: "Something one-off to do, like a call or an errand? Tap Quick task, give it a time, and it joins that day's timeline with its own reminders. It can overlap your study slots, and you can add one for today or any later day." },
  { tab: "subjects", target: "nav-subjects", title: "6. Subjects", body: "Every subject with its topics, progress and notes. Sort them by time, name or number of topics, and search all your goals and notes." },
  { tab: "deadlines", target: "nav-deadlines", title: "7. Deadlines, weekly items and quick tasks", body: "All your quick tasks are listed here at the top. Below them, add due dates and repeating things like labs; their prep tasks appear on Today a few days before." },
  { tab: "progress", target: "nav-progress", title: "8. Progress", body: "See your completion rate, streak, time logged and an activity map of every study day." },
  { tab: "settings", target: "reminders", title: "9. Turn on reminders",
    body: (app) => app
      ? "Important: after the tour, scroll down to Phone setup on this page and tap Fix on everything marked ⚠ (notifications, exact alarms, battery, auto-start). Then tap Test alarm here with your phone on silent. After that, reminders ring even on silent and Do Not Disturb."
      : "Tap Enable on this device on every phone and laptop you use, and choose below when the daily list arrives. On Android, the Planner app can ring reminders like an alarm, even on silent." },
  { target: "mode", desktopOnly: true, title: "Light or dark", body: "Switch between light and dark mode with this button." },
  { title: "You're all set", body: (app) => app
      ? "Start by adding a subject on the calendar. If anything under Phone alarms still shows ⚠, fix it so reminders can ring. Good luck with your studies!"
      : "Start by adding a subject on the calendar. You can replay this tour from Settings at any time. Good luck with your studies!" },
];

const PAD = 6;
const M = 12, GAP = 14; // card margin from the screen edges, gap between card and target
/** Bottom of the usable screen: the top of the phone tab bar when it's showing, else the window bottom. */
const visibleBottom = () => {
  const nav = document.querySelector<HTMLElement>("nav.fixed");
  const r = nav?.getBoundingClientRect();
  return r && r.height > 0 && r.top < window.innerHeight ? r.top : window.innerHeight;
};
const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
const find = (t?: string) => (t ? [...document.querySelectorAll(`[data-tour="${t}"]`)].find(visible) ?? null : null);

export function Tour() {
  const { me } = useMe();
  const { save } = useSettings();
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [cardH, setCardH] = useState(200);
  const card = useRef<HTMLDivElement>(null);
  const desktop = typeof window !== "undefined" && matchMedia("(min-width: 768px)").matches;
  const steps = STEPS.filter((s) => desktop || !s.desktopOnly);
  const step = steps[Math.min(i, steps.length - 1)];

  // Auto-start for new users; replay on demand.
  useEffect(() => { if (!me.settings.tourDone) { setI(0); setOpen(true); } }, [me.settings.tourDone]);
  useEffect(() => {
    const start = () => { setI(0); setOpen(true); };
    window.addEventListener("planner:tour", start);
    return () => window.removeEventListener("planner:tour", start);
  }, []);

  // Go to the step's tab, then keep the spotlight on its target (it may render a moment later or move on resize).
  useLayoutEffect(() => {
    if (!open) return;
    if (step.tab && location.hash.slice(1).split("/")[0] !== step.tab) location.hash = step.tab;
    let raf = 0;
    let tries = 0, lastScroll = 0;
    const track = () => {
      const el = find(step.target);
      // Bring a target that's off screen (e.g. "Add subject" at the far end of the calendar) into view.
      // Retried a few times: the tab may still be laying out when the step starts.
      if (el && tries < 6 && performance.now() - lastScroll > 450) {
        const b = el.getBoundingClientRect();
        const bottom = visibleBottom();
        const offScreen = b.left < 0 || b.top < 0 || b.right > window.innerWidth || b.bottom > bottom;
        // Phones: the card goes above or below the target, so there must be room for it too.
        const h = card.current?.offsetHeight ?? 200;
        const cardFits = desktop || b.top - GAP - h >= M || b.bottom + GAP + h <= bottom - M;
        if (offScreen || (!cardFits && step.tab !== "calendar")) {
          tries++; lastScroll = performance.now();
          // Calendar: only sideways (don't jump to another month). Laptop pages: to the middle.
          // Phone pages: target near the top with the card under it, clear of the tab bar.
          (el as HTMLElement).style.scrollMarginTop = `${M}px`;
          el.scrollIntoView({ block: step.tab === "calendar" ? "nearest" : desktop ? "center" : "start", inline: "center", behavior: "smooth" });
        }
      }
      const r = el?.getBoundingClientRect() ?? null;
      setRect((prev) => (prev?.x === r?.x && prev?.y === r?.y && prev?.width === r?.width && prev?.height === r?.height ? prev : r));
      const h = card.current?.offsetHeight;
      if (h) setCardH((prev) => (prev === h ? prev : h));
      raf = requestAnimationFrame(track);
    };
    track();
    return () => cancelAnimationFrame(raf);
  }, [open, i, step.tab, step.target]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      if (e.key === "ArrowRight" || e.key === "Enter") next();
      if (e.key === "ArrowLeft") setI((n) => Math.max(0, n - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!open) return null;
  const last = i >= steps.length - 1;
  const finish = () => { setOpen(false); if (!me.settings.tourDone) save({ tourDone: true }); };
  const next = () => (last ? finish() : setI((n) => n + 1));

  // Card placement, always fully on screen: beside the target on wide screens, else below / above it;
  // centred when there's no target. Uses the card's measured height.
  const vw = window.innerWidth, vh = visibleBottom();
  const W = Math.min(340, vw - M * 2);
  const H = cardH;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));
  let left = (vw - W) / 2, top = (vh - H) / 2;
  if (rect) {
    const sideTop = clamp(rect.top - 8, M, vh - H - M);
    if (desktop && rect.right + GAP + W <= vw - M && rect.left < vw / 2) {
      left = rect.right + GAP; top = sideTop;
    } else if (desktop && rect.left - GAP - W >= M) {
      left = rect.left - GAP - W; top = sideTop;
    } else {
      left = clamp(rect.left + rect.width / 2 - W / 2, M, vw - W - M);
      const below = rect.bottom + GAP, above = rect.top - GAP - H;
      const roomBelow = below + H <= vh - M, roomAbove = above >= M;
      top = roomBelow && (!roomAbove || vh - rect.bottom >= rect.top) ? below : roomAbove ? above : clamp(below, M, vh - H - M);
    }
  }
  const style: React.CSSProperties = { width: W, left, top };

  return createPortal(
    <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-label="Tutorial">
      {/* dimmer with a cut-out around the target */}
      {rect ? (
        <div className="pointer-events-none fixed rounded-[12px] transition-all duration-300 ease-calm"
          style={{ left: rect.left - PAD, top: rect.top - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2,
            boxShadow: "0 0 0 9999px rgb(5 7 12 / .62), 0 0 0 2px var(--accent)" }} />
      ) : (
        <div className="fixed inset-0 bg-[rgb(5_7_12/.62)]" />
      )}
      <div className="fixed inset-0" onClick={(e) => e.stopPropagation()} />

      <div className="fixed transition-[left,top] duration-300 ease-calm" style={style}>
      <div key={i} ref={card} className="relative animate-rise rounded-[16px] bg-elevated p-5 shadow-modal">
        <button onClick={finish} aria-label="Close tutorial" className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full text-subtle transition hover:bg-hover hover:text-fg">
          <X size={15} strokeWidth={1.75} />
        </button>
        <div className="pr-6 font-display text-[19px] leading-snug text-fg">{step.title}</div>
        <p className="mt-2 text-[13.5px] leading-relaxed text-muted">{typeof step.body === "function" ? step.body(isApp()) : step.body}</p>
        <div className="mt-5 flex items-center gap-2">
          <div className="flex gap-1" aria-label={`Step ${i + 1} of ${steps.length}`}>
            {steps.map((_, k) => <span key={k} className={cx("h-1.5 rounded-full transition-all duration-300", k === i ? "w-4 bg-ink" : "w-1.5 bg-line-strong")} />)}
          </div>
          <div className="ml-auto flex gap-2">
            {i === 0 ? <Button variant="secondary" size="sm" onClick={finish}>Skip</Button>
              : <Button variant="secondary" size="sm" onClick={() => setI((n) => n - 1)}>Back</Button>}
            <Button size="sm" onClick={next} autoFocus>{i === 0 ? "Start tour" : last ? "Done" : "Next"}</Button>
          </div>
        </div>
      </div>
      </div>
    </div>,
    document.body,
  );
}
