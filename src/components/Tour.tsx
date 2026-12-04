/**
 * First-run tutorial: a short guided tour with a spotlight on real parts of the app.
 * Shows automatically while settings.tourDone is false; "Show tutorial" in Settings replays it
 * (dispatches the `planner:tour` event). Finishing or skipping saves tourDone = true.
 */
import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useMe } from "../App";
import { useSettings } from "../settings/useSettings";
import { Button, cx } from "../ui";

interface Step {
  title: string;
  body: string;
  tab?: string;            // switch to this tab first
  target?: string;         // data-tour value to spotlight (first visible match)
  desktopOnly?: boolean;
}

const STEPS: Step[] = [
  { title: "Welcome to Planner", body: "Plan what to study and when, then follow it day by day. This quick tour shows you where everything is. It takes about a minute." },
  { tab: "calendar", target: "add-subject", title: "1. Add your subjects", body: "Each subject is a column on the calendar, for example DBMS or OS. Give it a colour and, if you like, a default study time that its topics will use." },
  { tab: "calendar", target: "new-topic", title: "2. Plan topics", body: "A topic is one chunk of study spread over several days, like \"Normalization, 5 days, 7–8 AM\". You can also drag down a subject's column to pick the days. Rest days such as Sundays are skipped automatically." },
  { tab: "calendar", target: "nav-calendar", title: "3. Work with the calendar", body: "Click a day inside a topic to set that day's goal or write notes. Tick the box when it's done. Drag a topic to move it, or drag its top or bottom edge to change its dates. Right-click a column for subject options." },
  { tab: "today", target: "nav-today", title: "4. Today", body: "Your daily list, in time order. Use Start, Partial, Skip and Notes on each task. Anything you didn't finish shows up under \"Carried over\" the next day, so nothing gets lost." },
  { tab: "deadlines", target: "nav-deadlines", title: "5. Deadlines and weekly items", body: "Add due dates and repeating things like labs. Their prep tasks appear on Today a few days before." },
  { tab: "progress", target: "nav-progress", title: "6. Progress", body: "See your completion rate, streak, time logged and an activity map of every study day." },
  { tab: "settings", target: "nav-settings", title: "7. Reminders and settings", body: "Turn on notifications on each device you use, choose when the daily list arrives, and pick your style. You can replay this tour from here at any time." },
  { target: "mode", desktopOnly: true, title: "Light or dark", body: "Switch between light and dark mode with this button." },
  { title: "You're all set", body: "Start by adding a subject on the calendar. Good luck with your studies!" },
];

const PAD = 6;
const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
const find = (t?: string) => (t ? [...document.querySelectorAll(`[data-tour="${t}"]`)].find(visible) ?? null : null);

export function Tour() {
  const { me } = useMe();
  const { save } = useSettings();
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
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
    const track = () => {
      const el = find(step.target);
      const r = el?.getBoundingClientRect() ?? null;
      setRect((prev) => (prev?.x === r?.x && prev?.y === r?.y && prev?.width === r?.width && prev?.height === r?.height ? prev : r));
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

  // Card placement: beside the target if there's room, else below/above it; centred when there's no target.
  const W = Math.min(340, window.innerWidth - 24);
  let style: React.CSSProperties = { width: W, left: "50%", top: "50%", transform: "translate(-50%, -50%)" };
  if (rect) {
    const vw = window.innerWidth, vh = window.innerHeight;
    if (rect.right + 16 + W < vw && rect.left < vw / 2) {
      style = { width: W, left: rect.right + 16, top: Math.min(Math.max(12, rect.top - 8), vh - 260) };
    } else if (rect.left - 16 - W > 0) {
      style = { width: W, left: rect.left - 16 - W, top: Math.min(Math.max(12, rect.top - 8), vh - 260) };
    } else {
      const left = Math.min(Math.max(12, rect.left + rect.width / 2 - W / 2), vw - W - 12);
      style = rect.top > vh / 2 ? { width: W, left, bottom: vh - rect.top + 14 } : { width: W, left, top: rect.bottom + 14 };
    }
  }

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

      <div key={i} className="fixed animate-rise rounded-[16px] bg-elevated p-5 shadow-modal" style={style}>
        <button onClick={finish} aria-label="Close tutorial" className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full text-subtle transition hover:bg-hover hover:text-fg">
          <X size={15} strokeWidth={1.75} />
        </button>
        <div className="pr-6 font-display text-[19px] leading-snug text-fg">{step.title}</div>
        <p className="mt-2 text-[13.5px] leading-relaxed text-muted">{step.body}</p>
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
    </div>,
    document.body,
  );
}
