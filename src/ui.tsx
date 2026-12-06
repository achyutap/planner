/**
 * Design system. Every screen builds from these primitives so the app feels like one product.
 * Icons: import from "lucide-react" (size 16 in controls, 14 in dense rows, strokeWidth 1.75). No emoji in UI.
 * Colors: use semantic tokens from index.css (bg-surface, border-line, text-muted, bg-accent ...).
 */
import {
  ReactNode, createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState,
} from "react";
import { createPortal } from "react-dom";
import { CalendarDays, Check as CheckIcon, ChevronDown, ChevronLeft, ChevronRight, Clock, Eye, EyeOff, X } from "lucide-react";

export function cx(...c: (string | false | null | undefined)[]) { return c.filter(Boolean).join(" "); }

/* ───────────────────────── Buttons ───────────────────────── */

type BtnVariant = "primary" | "secondary" | "ghost" | "danger" | "soft";
export function Button({ variant = "primary", size = "md", className, ...p }:
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: "sm" | "md" | "lg" }) {
  const v = variant === "soft" ? "secondary" : variant;
  return (
    <button
      type="button"
      {...p}
      className={cx(
        "inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] font-medium tracking-[-0.005em] transition-[background,color,box-shadow,transform,border-color] duration-200 ease-calm active:scale-[.985] disabled:pointer-events-none disabled:opacity-45 [&_svg]:shrink-0",
        size === "sm" && "h-7 px-2.5 text-[12.5px]",
        size === "md" && "h-9 px-3.5 text-[13px]",
        size === "lg" && "h-11 px-5 text-[14px]",
        v === "primary" && "bg-ink text-ink-fg shadow-[inset_0_1px_0_rgb(255_255_255/.08),0_1px_2px_rgb(0_0_0/.18)] hover:bg-ink-hover",
        v === "secondary" && "border border-line-strong/70 bg-surface text-fg shadow-[0_1px_1px_rgb(58_46_30/.04)] hover:border-line-strong hover:bg-elevated",
        v === "ghost" && "text-muted hover:bg-hover hover:text-fg",
        v === "danger" && "bg-danger text-white hover:brightness-105",
        className,
      )}
    />
  );
}

/** Square icon-only button. Always pass `label` (used for aria-label and tooltip). */
export function IconButton({ label, className, size = "md", active, ...p }:
  React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; size?: "sm" | "md"; active?: boolean }) {
  return (
    <button
      type="button" aria-label={label} title={label} {...p}
      className={cx(
        "inline-grid shrink-0 place-items-center rounded-lg text-muted transition duration-200 hover:bg-hover hover:text-fg disabled:pointer-events-none disabled:opacity-40",
        size === "sm" ? "h-6.5 w-6.5" : "h-8 w-8",
        active && "bg-active text-fg",
        className,
      )}
    />
  );
}

/* ───────────────────────── Form fields ───────────────────────── */

export const fieldClass =
  "h-9.5 w-full rounded-[10px] border border-line-strong/70 bg-surface px-3 text-[13.5px] text-fg placeholder:text-subtle shadow-[inset_0_1px_1px_rgb(58_46_30/.03)] outline-none transition duration-200 hover:border-line-strong focus:border-accent/60 focus:ring-[3px] focus:ring-accent/12 disabled:opacity-50";

export function Input({ className, ...p }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={cx(fieldClass, className)} />;
}

export function PasswordInput({ className, ...p }: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input {...p} type={show ? "text" : "password"} className={cx(fieldClass, "pr-10", className)} />
      <button
        type="button" onClick={() => setShow((s) => !s)}
        aria-label={show ? "Hide password" : "Show password"} title={show ? "Hide password" : "Show password"}
        className="absolute inset-y-0 right-0 grid w-10 place-items-center text-subtle transition hover:text-fg"
      >
        {show ? <EyeOff size={16} strokeWidth={1.75} /> : <Eye size={16} strokeWidth={1.75} />}
      </button>
    </div>
  );
}

export function Textarea({ className, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={3} {...p} className={cx(fieldClass, "h-auto resize-y py-2 leading-relaxed", className)} />;
}

/** Native select (fine for long plain lists like timezones). Prefer <Dropdown> for short, rich lists. */
export function Select({ className, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...p} className={cx(fieldClass, "cursor-pointer appearance-none bg-[length:16px] bg-[right_10px_center] bg-no-repeat pr-9", className)}
    style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23888' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`, ...p.style }} />;
}

export function Label({ children, hint, htmlFor }: { children: ReactNode; hint?: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 flex items-baseline gap-1.5 text-[12.5px] font-medium text-muted">
      {children}{hint && <span className="font-normal text-subtle">{hint}</span>}
    </label>
  );
}

export function Field({ label, hint, help, children, className }: { label: ReactNode; hint?: ReactNode; help?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <Label hint={hint}>{label}</Label>
      {children}
      {help && <p className="mt-1.5 text-xs text-subtle">{help}</p>}
    </div>
  );
}

/* ───────────────────────── Popover + Dropdown + Menu ───────────────────────── */

/**
 * Floating panel anchored to `anchor`, rendered in a portal (never clipped by scroll containers).
 * Closes on outside click / Escape. Flips above when there's no room below.
 */
export function Popover({ anchor, point, open, onClose, children, align = "start", width, className }:
  { anchor: HTMLElement | null; /** Open at a screen point (e.g. the cursor) instead of below `anchor`. */ point?: { x: number; y: number } | null;
    open: boolean; onClose: () => void; children: ReactNode; align?: "start" | "end"; width?: number | "anchor"; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; w?: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || (!anchor && !point)) return;
    const place = () => {
      const r = point ? { left: point.x, right: point.x, top: point.y, bottom: point.y - 4, width: 0 } : anchor!.getBoundingClientRect();
      const el = ref.current;
      const h = el?.offsetHeight ?? 0;
      const w = width === "anchor" ? r.width : width ?? el?.offsetWidth ?? 200;
      let top = r.bottom + 6;
      if (top + h > innerHeight - 8 && r.top - h - 6 > 8) top = r.top - h - 6;
      let left = align === "end" ? r.right - w : r.left;
      left = Math.max(8, Math.min(left, innerWidth - w - 8));
      setPos({ top, left, w: width === "anchor" ? r.width : typeof width === "number" ? width : undefined });
    };
    place();
    requestAnimationFrame(place);
    addEventListener("resize", place);
    addEventListener("scroll", place, true);
    return () => { removeEventListener("resize", place); removeEventListener("scroll", place, true); };
  }, [open, anchor, point?.x, point?.y, align, width]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor?.contains(t)) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("pointerdown", down, true); document.removeEventListener("keydown", key, true); };
  }, [open, anchor, onClose]);
  if (!open) return null;
  return createPortal(
    <div ref={ref} style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: pos?.w }}
      className={cx("fixed z-[70] animate-pop rounded-xl bg-elevated p-1 shadow-pop", className)}>
      {children}
    </div>,
    document.body,
  );
}

export type DropdownOption<T extends string | number> = { value: T; label: ReactNode; color?: string; hint?: ReactNode; icon?: ReactNode };

/** Custom select: a button + listbox popover. Supports color dots, keyboard navigation. */
export function Dropdown<T extends string | number>({ value, onChange, options, placeholder = "Select…", className, disabled, id }:
  { value: T | null | undefined; onChange: (v: T) => void; options: DropdownOption<T>[]; placeholder?: string; className?: string; disabled?: boolean; id?: string }) {
  const [open, setOpen] = useState(false);
  const [btn, setBtn] = useState<HTMLButtonElement | null>(null);
  const [hi, setHi] = useState(0);
  const sel = options.find((o) => o.value === value);
  useEffect(() => { if (open) setHi(Math.max(0, options.findIndex((o) => o.value === value))); }, [open]); // eslint-disable-line
  const pick = (o: DropdownOption<T>) => { onChange(o.value); setOpen(false); btn?.focus(); };
  return (
    <>
      <button
        id={id} ref={setBtn} type="button" disabled={disabled} aria-haspopup="listbox" aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) { e.preventDefault(); setOpen(true); return; }
          if (!open) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(options.length - 1, h + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
          if (e.key === "Enter") { e.preventDefault(); if (options[hi]) pick(options[hi]); }
        }}
        className={cx(fieldClass, "flex cursor-pointer items-center gap-2 text-left", className)}
      >
        {sel?.color && <span className="h-2.5 w-2.5 shrink-0 rounded-[4px]" style={{ background: sel.color }} />}
        {sel?.icon}
        <span className={cx("min-w-0 flex-1 truncate", !sel && "text-subtle")}>{sel ? sel.label : placeholder}</span>
        <ChevronDown size={15} strokeWidth={1.75} className={cx("shrink-0 text-subtle transition", open && "rotate-180")} />
      </button>
      <Popover anchor={btn} open={open} onClose={() => setOpen(false)} width="anchor">
        <div role="listbox" className="max-h-64 overflow-y-auto">
          {options.map((o, i) => (
            <button
              key={String(o.value)} type="button" role="option" aria-selected={o.value === value}
              onMouseEnter={() => setHi(i)} onClick={() => pick(o)}
              className={cx("flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-fg", i === hi && "bg-hover")}
            >
              {o.color && <span className="h-2.5 w-2.5 shrink-0 rounded-[4px]" style={{ background: o.color }} />}
              {o.icon}
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
              {o.hint && <span className="text-xs text-subtle">{o.hint}</span>}
              {o.value === value && <CheckIcon size={14} strokeWidth={2} className="text-accent" />}
            </button>
          ))}
          {options.length === 0 && <div className="px-2.5 py-2 text-[13px] text-subtle">Nothing to choose yet</div>}
        </div>
      </Popover>
    </>
  );
}

/* ───────────────────────── Date picker ───────────────────────── */

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromYmd = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const localToday = () => ymd(new Date());
const DOW = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
/** "2026-12-13" → "Sun, 13 Dec 2026" */
export const fmtDate = (s: string) => fromYmd(s).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

/**
 * Month grid. Monday-first, 6 rows. `min`/`max` disable days outside; `rangeStart` tints the span from it to the
 * hovered/selected day (used for end dates).
 */
export function MonthGrid({ value, onPick, min, max, rangeStart, today = localToday(), onClear }:
  { value?: string | null; onPick: (d: string) => void; min?: string; max?: string; rangeStart?: string | null; today?: string; onClear?: () => void }) {
  const initial = fromYmd(value || (min && today < min ? min : today));
  const [view, setView] = useState({ y: initial.getFullYear(), m: initial.getMonth() });
  const [hover, setHover] = useState<string | null>(null);
  const first = new Date(view.y, view.m, 1);
  const lead = (first.getDay() + 6) % 7;
  const cells = Array.from({ length: 42 }, (_, i) => ymd(new Date(view.y, view.m, 1 - lead + i)));
  const shift = (n: number) => setView((v) => { const d = new Date(v.y, v.m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const ok = (d: string) => (!min || d >= min) && (!max || d <= max);
  const rangeEnd = hover && rangeStart && hover >= rangeStart ? hover : value;
  const prevOk = !min || ymd(new Date(view.y, view.m, 0)) >= min;
  const nextOk = !max || ymd(new Date(view.y, view.m + 1, 1)) <= max;
  const monthLabel = first.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  return (
    <div className="w-[264px] select-none p-3">
      <div className="mb-2 flex items-center justify-between pl-1.5">
        <span className="text-[13.5px] font-semibold tracking-tight">{monthLabel}</span>
        <div className="flex items-center">
          <button type="button" aria-label="Previous month" disabled={!prevOk} onClick={() => shift(-1)}
            className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-hover hover:text-fg disabled:pointer-events-none disabled:opacity-30">
            <ChevronLeft size={16} strokeWidth={1.75} />
          </button>
          <button type="button" aria-label="Next month" disabled={!nextOk} onClick={() => shift(1)}
            className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-hover hover:text-fg disabled:pointer-events-none disabled:opacity-30">
            <ChevronRight size={16} strokeWidth={1.75} />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-[10.5px] font-medium uppercase tracking-[.06em] text-subtle">
        {DOW.map((d) => <div key={d} className="pb-1.5">{d}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5" onMouseLeave={() => setHover(null)}>
        {cells.map((d) => {
          const inMonth = d.slice(5, 7) === String(view.m + 1).padStart(2, "0");
          const sel = d === value;
          const enabled = ok(d);
          const inRange = !!rangeStart && !!rangeEnd && d > rangeStart && d < rangeEnd;
          const isStart = !!rangeStart && d === rangeStart && !!rangeEnd && rangeEnd > rangeStart;
          const isEnd = !!rangeStart && d === rangeEnd && d > rangeStart;
          return (
            <div key={d} className={cx("relative h-8",
              inRange && "bg-accent/10", isStart && "rounded-l-lg bg-accent/10", isEnd && "rounded-r-lg bg-accent/10")}>
              <button
                type="button" disabled={!enabled} aria-pressed={sel} aria-label={fmtDate(d)}
                onClick={() => onPick(d)} onMouseEnter={() => setHover(d)}
                className={cx(
                  "relative mx-auto grid h-8 w-8 place-items-center rounded-lg text-[12.5px] tabular-nums transition",
                  sel || isEnd ? "bg-ink font-semibold text-ink-fg shadow-[0_1px_2px_rgb(0_0_0/.2)]"
                    : isStart ? "font-semibold text-accent"
                      : enabled ? cx("hover:bg-hover", inMonth ? "text-fg" : "text-subtle/70") : "cursor-not-allowed text-subtle/30",
                )}
              >
                {Number(d.slice(8))}
                {d === today && !sel && !isEnd && <span className="absolute bottom-1 left-1/2 h-[3px] w-[3px] -translate-x-1/2 rounded-full bg-accent" />}
              </button>
            </div>
          );
        })}
      </div>
      <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2.5">
        <button type="button" disabled={!ok(today)} onClick={() => onPick(today)}
          className="rounded-md px-2 py-1 text-[12.5px] font-medium text-accent transition hover:bg-accent/10 disabled:pointer-events-none disabled:opacity-40">Today</button>
        {onClear && value && (
          <button type="button" onClick={onClear} className="rounded-md px-2 py-1 text-[12.5px] font-medium text-muted transition hover:bg-hover hover:text-fg">Clear</button>
        )}
      </div>
    </div>
  );
}

/** Date field (replaces <input type="date">): a field-styled button that opens a `MonthGrid`. */
export function DateSelect({ value, onChange, min, max, rangeStart, today, placeholder = "Pick a date", clearable, invalid, ariaLabel, className }:
  { value: string | null | undefined; onChange: (v: string | null) => void; min?: string; max?: string; rangeStart?: string | null;
    today?: string; placeholder?: string; clearable?: boolean; invalid?: boolean; ariaLabel?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [btn, setBtn] = useState<HTMLButtonElement | null>(null);
  return (
    <>
      <button
        ref={setBtn} type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={ariaLabel}
        onClick={() => setOpen((o) => !o)}
        className={cx(fieldClass, "flex cursor-pointer items-center gap-2 text-left", open && "border-accent/60 ring-2 ring-accent/20", invalid && "!border-danger/60", className)}
      >
        <CalendarDays size={14} strokeWidth={1.75} className="shrink-0 text-subtle" />
        <span className={cx("min-w-0 flex-1 truncate tabular-nums", !value && "text-subtle")}>{value ? fmtDate(value) : placeholder}</span>
        {clearable && value ? (
          <span role="button" tabIndex={-1} aria-label="Clear date" onClick={(e) => { e.stopPropagation(); onChange(null); }}
            className="-mr-1 grid h-5 w-5 place-items-center rounded text-subtle hover:bg-hover hover:text-fg"><X size={13} strokeWidth={1.75} /></span>
        ) : <ChevronDown size={15} strokeWidth={1.75} className={cx("shrink-0 text-subtle transition", open && "rotate-180")} />}
      </button>
      <Popover anchor={btn} open={open} onClose={() => setOpen(false)} className="!p-0">
        {open && <MonthGrid value={value} min={min} max={max} rangeStart={rangeStart} today={today}
          onPick={(d) => { onChange(d); setOpen(false); btn?.focus(); }}
          onClear={clearable ? () => { onChange(null); setOpen(false); } : undefined} />}
      </Popover>
    </>
  );
}

/** A `MonthGrid` in a popover anchored to any element (for icon buttons like "Jump to date"). */
export function DatePopover({ anchor, open, onClose, value, onPick, today, align }:
  { anchor: HTMLElement | null; open: boolean; onClose: () => void; value?: string | null; onPick: (d: string) => void; today?: string; align?: "start" | "end" }) {
  return (
    <Popover anchor={anchor} open={open} onClose={onClose} align={align} className="!p-0">
      {open && <MonthGrid value={value} today={today} onPick={(d) => { onPick(d); onClose(); }} />}
    </Popover>
  );
}

/* ───────────────────────── Time picker ───────────────────────── */

const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const fromMin = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
/** "18:30" → "6:30 PM" */
export const fmtTime = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
const fmtDur = (n: number) => (n < 60 ? `${n} min` : n % 60 === 0 ? `${n / 60} hr${n === 60 ? "" : "s"}` : `${(n / 60).toFixed(n % 30 === 0 ? 1 : 2).replace(/0$/, "")} hrs`);

/**
 * Formats what's typed into "h:mm", reading the digits like a microwave / alarm clock:
 * "9" → 9, "10" → 10, "105" → 1:05, "930" → 9:30, "1045" → 10:45, "64" → 6:4 (on the way to 6:45).
 * A colon the user typed themselves is respected: "1:5" stays 1:5 (→ 1:05 once a 2nd minute digit comes).
 * Hours are 12-hour; 24-hour input like "1830" is handled by the caller (see TimeSelect onChange).
 */
export function maskTime(raw: string, colonTyped = false): string {
  if (colonTyped && raw.includes(":")) {
    const [a, b = ""] = raw.split(":");
    const h = a.replace(/\D/g, "").slice(-2), m = b.replace(/\D/g, "").slice(0, 2);
    return h ? `${h}:${m}` : "";
  }
  const d = raw.replace(/\D/g, "").slice(0, 4);
  if (d.length <= 1) return d;
  if (d.length === 2) return Number(d) >= 1 && Number(d) <= 12 ? d : `${d[0]}:${d[1]}`;
  if (d.length === 3) return `${d[0]}:${d.slice(1)}`;
  return `${d.slice(0, 2)}:${d.slice(2)}`;
}

/** "6:30" + "PM" → "18:30"; "6" or "6:" → "18:00". Null while incomplete/invalid. */
function typedTo24(t: string, ap: "AM" | "PM"): string | null {
  const m = t.match(/^(\d{1,2})(?::(\d{2})?)?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (h < 1 || h > 12 || min > 59) return null;
  return fromMin(((h % 12) + (ap === "PM" ? 12 : 0)) * 60 + min);
}

/** "18:30" → "6:30" (12-hour clock, no period). */
const to12 = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")}`; };
const periodOf = (t: string): "AM" | "PM" => (toMin(t) < 720 ? "AM" : "PM");

/**
 * Time field (replaces <input type="time">): type straight into it — the colon is added for you — with a small
 * AM/PM switch inside. Focusing it drops down a list of times (hourly by default). With `after`, the list counts
 * from that time and shows durations (for end times). Typed values are applied on Enter or when leaving the field.
 */
export function TimeSelect({ value, onChange, placeholder = "--:--", after, step = 60, clearable, className, ariaLabel, compact, invalid, autoFocus, onBlur }:
  { value: string | null | undefined; onChange: (v: string | null) => void; placeholder?: string; after?: string | null; step?: number;
    clearable?: boolean; className?: string; ariaLabel?: string; compact?: boolean; invalid?: boolean;
    /** Focus (and open the list) as soon as it appears. */ autoFocus?: boolean;
    /** Called after the field is left (what was typed has been applied by then). */ onBlur?: () => void }) {
  const [open, setOpen] = useState(false);
  const [wrap, setWrap] = useState<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const [text, setText] = useState(value ? to12(value) : "");
  const [ap, setAp] = useState<"AM" | "PM" | null>(value ? periodOf(value) : null); // null = guessed until chosen
  const [hi, setHi] = useState<number | null>(null); // keyboard-highlighted option
  /** The user typed a ":" themselves (then the digits are split there instead of read clock-style). */
  const colonTyped = useRef(false);
  // Open with the list showing, so a time can be tapped straight away (phones may not raise the keyboard by themselves).
  useEffect(() => { if (autoFocus) { inputRef.current?.focus(); setOpen(true); } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Follow outside changes (e.g. the end time moving with the start) while not editing.
  useEffect(() => {
    if (focused) return;
    setText(value ? to12(value) : "");
    setAp(value ? periodOf(value) : null);
  }, [value, focused]);

  const base = after ? toMin(after) : null;
  const options = (() => {
    const out: number[] = [];
    if (base != null) for (let n = base + step; n < 1440; n += step) out.push(n);
    else for (let n = 0; n < 1440; n += step) out.push(n);
    if (value && !out.includes(toMin(value)) && (base == null || toMin(value) > base)) out.push(toMin(value));
    return out.sort((a, b) => a - b);
  })();

  // Best guess for AM/PM until the user picks: the one that comes after `after`, else 7–11 → AM.
  const guess = (): "AM" | "PM" => {
    if (base != null) { const am = typedTo24(text || "12", "AM"); return am && toMin(am) > base ? "AM" : "PM"; }
    const h = Number(text.split(":")[0]) || 0;
    return h >= 7 && h <= 11 ? "AM" : "PM";
  };
  const period = ap ?? guess();
  const parsed = text ? typedTo24(text, period) : null;
  const tooEarly = parsed != null && base != null && toMin(parsed) <= base;

  const scrollTo = (target: number, block: ScrollLogicalPosition = "center") => {
    const near = options.reduce((best, n) => (Math.abs(n - target) < Math.abs(best - target) ? n : best), options[0] ?? 0);
    listRef.current?.querySelector<HTMLElement>(`[data-min="${near}"]`)?.scrollIntoView({ block });
  };
  useLayoutEffect(() => {
    if (open) requestAnimationFrame(() => scrollTo(value ? toMin(value) : base != null ? base + 60 : 9 * 60));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open && parsed && hi == null) scrollTo(toMin(parsed)); }, [parsed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open && hi != null) scrollTo(options[hi], "nearest"); }, [hi]); // eslint-disable-line react-hooks/exhaustive-deps

  const show = (v: string | null) => { setText(v ? to12(v) : ""); setAp(v ? periodOf(v) : null); };
  const pick = (v: string) => { if (v !== value) onChange(v); show(v); setOpen(false); setHi(null); };
  /** Apply what's typed; anything incomplete or invalid falls back to the current value. */
  const commit = () => {
    setHi(null);
    if (!text) { if (value && clearable) onChange(null); else show(value ?? null); return; }
    if (parsed && !tooEarly) { if (parsed !== value) onChange(parsed); show(parsed); }
    else show(value ?? null);
  };
  const setPeriod = (p: "AM" | "PM") => {
    setAp(p);
    const v = text ? typedTo24(text, p) : null;
    if (v && (base == null || toMin(v) > base) && v !== value) onChange(v);
  };

  return (
    <>
      <div
        ref={setWrap}
        onMouseDown={(e) => { if (e.target !== inputRef.current) { e.preventDefault(); inputRef.current?.focus(); setOpen(true); } }}
        className={cx(fieldClass, "flex cursor-text items-center gap-1.5 px-2.5 focus-within:border-accent/70 focus-within:ring-3 focus-within:ring-accent/15",
          compact && "h-8 px-2.5", invalid && "!border-danger/60", className)}
      >
        <Clock size={14} strokeWidth={1.75} className={cx("shrink-0 transition", focused ? "text-accent" : "text-subtle")} />
        <input
          ref={inputRef} inputMode="numeric" autoComplete="off" value={text} placeholder={placeholder} aria-label={ariaLabel}
          role="combobox" aria-expanded={open} aria-autocomplete="list"
          onFocus={(e) => { setFocused(true); setOpen(true); colonTyped.current = false; e.currentTarget.select(); }}
          onClick={() => setOpen(true)}
          onBlur={() => { setFocused(false); setOpen(false); commit(); onBlur?.(); }}
          onChange={(e) => {
            const raw = e.target.value;
            if (/a/i.test(raw)) setAp("AM");
            else if (/p/i.test(raw)) setAp("PM");
            const digits = (t: string) => t.replace(/\D/g, "").length;
            const colons = (t: string) => (t.match(/:/g) ?? []).length;
            if (!raw.includes(":")) colonTyped.current = false;
            else if (colons(raw) > colons(text) && digits(raw) === digits(text)) colonTyped.current = true; // they typed ":"
            let next = maskTime(raw, colonTyped.current);
            // 24-hour input: "1830" → 6:30 PM, "0015" → 12:15 AM.
            const d = raw.replace(/\D/g, "");
            if (!colonTyped.current && d.length === 4) {
              const hh = Number(d.slice(0, 2)), mm = d.slice(2);
              if (hh >= 13 && hh <= 23) { next = `${hh - 12}:${mm}`; setAp("PM"); }
              else if (hh === 0) { next = `12:${mm}`; setAp("AM"); }
            }
            setText(next);
            setHi(null); setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault(); setOpen(true);
              const cur = hi ?? Math.max(0, options.findIndex((n) => n >= (parsed ? toMin(parsed) : value ? toMin(value) : 9 * 60)));
              setHi(hi == null ? cur : Math.max(0, Math.min(options.length - 1, cur + (e.key === "ArrowDown" ? 1 : -1))));
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (hi != null && options[hi] != null) pick(fromMin(options[hi]));
              else { commit(); setOpen(false); }
            } else if (e.key === "Tab") commit();
          }}
          className="h-full min-w-[3.4em] flex-1 bg-transparent tabular-nums text-fg !outline-none placeholder:text-subtle"
        />
        {clearable && value && !focused && (
          <button type="button" tabIndex={-1} aria-label="Clear time" onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
            onClick={() => { onChange(null); show(null); }}
            className="-mr-1 grid h-5 w-5 shrink-0 place-items-center rounded text-subtle hover:bg-hover hover:text-fg"><X size={13} strokeWidth={1.75} /></button>
        )}
        <div role="radiogroup" aria-label="AM or PM" className="-mr-1 flex shrink-0 items-center text-[11px] font-semibold tracking-[.04em]">
          {(["AM", "PM"] as const).map((p) => {
            const lit = !!text && period === p;
            return (
              <button
                key={p} type="button" tabIndex={-1} role="radio" aria-checked={lit}
                onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); /* keep typing focus */ }}
                onClick={() => setPeriod(p)}
                className={cx("rounded px-1 py-0.5 transition", lit ? "text-fg" : "text-subtle/45 hover:text-subtle")}
              >{p}</button>
            );
          })}
        </div>
      </div>
      <Popover anchor={wrap} open={open} onClose={() => setOpen(false)} width="anchor" className="min-w-[168px] !p-0">
        {tooEarly && <div className="border-b border-line px-3 py-2 text-[11.5px] text-danger">Must be after {fmtTime(after!)}</div>}
        <div ref={listRef} role="listbox" className="max-h-60 overflow-y-auto p-1">
          {options.map((n, i) => {
            const v = fromMin(n);
            const sel = v === value;
            const lit = i === hi || (hi == null && v === parsed);
            return (
              <button key={n} data-min={n} type="button" role="option" aria-selected={sel} tabIndex={-1}
                onMouseDown={(e) => e.preventDefault() /* keep focus in the field */}
                onClick={() => pick(v)} onMouseEnter={() => setHi(i)}
                className={cx("flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-[13px] tabular-nums transition",
                  sel ? "bg-accent/15 font-medium text-fg" : lit ? "bg-hover text-fg" : "text-fg")}>
                <span>{fmtTime(v)}</span>
                {base != null ? <span className="text-[11.5px] text-subtle">{fmtDur(n - base)}</span>
                  : sel && <CheckIcon size={14} strokeWidth={2} className="text-accent" />}
              </button>
            );
          })}
        </div>
      </Popover>
    </>
  );
}

export type MenuItem = { label: ReactNode; icon?: ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean } | "divider";

/** Action menu attached to an anchor element. */
export function Menu({ anchor, point, open, onClose, items, align = "start" }:
  { anchor: HTMLElement | null; point?: { x: number; y: number } | null; open: boolean; onClose: () => void; items: MenuItem[]; align?: "start" | "end" }) {
  return (
    <Popover anchor={anchor} point={point} open={open} onClose={onClose} align={align} className="min-w-[180px]">
      <div role="menu">
        {items.map((it, i) => it === "divider" ? <div key={i} className="mx-1 my-1 h-px bg-line" /> : (
          <button
            key={i} type="button" role="menuitem" disabled={it.disabled}
            onClick={() => { onClose(); it.onSelect(); }}
            className={cx("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition hover:bg-hover disabled:opacity-40 [&_svg]:text-subtle",
              it.danger ? "text-danger [&_svg]:!text-danger" : "text-fg")}
          >
            {it.icon}{it.label}
          </button>
        ))}
      </div>
    </Popover>
  );
}

/* ───────────────────────── Surfaces ───────────────────────── */

export function Card({ className, children, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...p} className={cx("rounded-[14px] bg-surface shadow-card", className ?? "p-4")}>
      {children}
    </div>
  );
}

/** Page header used by every tab: title, optional description, actions on the right. */
export function PageHeader({ title, description, actions, eyebrow }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-3 animate-rise">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1.5 text-[12.5px] font-medium text-accent">{eyebrow}</div>}
        <h1 className="font-display text-[38px] leading-[1.05] text-fg">{title}</h1>
        {description && <p className="mt-2 max-w-[56ch] text-[13.5px] leading-relaxed text-muted">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  );
}

export function SectionLabel({ children, count, action }: { children: ReactNode; count?: number; action?: ReactNode }) {
  return (
    <div className="mb-2.5 mt-9 flex items-center justify-between px-0.5 first:mt-0">
      <h2 className="flex items-center gap-2 text-[14.5px] font-semibold text-fg">
        {children}
        {count != null && (
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-active px-1.5 text-[11.5px] font-semibold tabular-nums tracking-normal text-muted">{count}</span>
        )}
      </h2>
      {action}
    </div>
  );
}

export function Toggle({ checked, onChange, label, description, disabled }:
  { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; description?: ReactNode; disabled?: boolean }) {
  const id = useId();
  const sw = (
    <button
      id={id} type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
      className={cx("relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-45", checked ? "bg-ink" : "bg-line-strong")}
    >
      <span className={cx("absolute top-0.5 h-4 w-4 rounded-full bg-elevated shadow-[0_1px_3px_rgb(0_0_0/.25)] transition-[left] duration-200 ease-calm", checked ? "left-[18px]" : "left-0.5")} />
    </button>
  );
  if (!label) return sw;
  return (
    <div className={cx("flex items-center justify-between gap-4", disabled && "opacity-50")}>
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <div className="text-[13.5px] font-medium text-fg">{label}</div>
        {description && <div className="mt-0.5 text-[12.5px] text-muted">{description}</div>}
      </label>
      {sw}
    </div>
  );
}

/** Task checkbox. Rounded square, fills with the subject color when done; half-fill for partial. */
export function Check({ checked, onChange, color = "var(--accent)", partial, size = 20, disabled }:
  { checked: boolean; partial?: boolean; onChange: () => void; color?: string; size?: number; disabled?: boolean }) {
  return (
    <button
      type="button" onClick={onChange} disabled={disabled} aria-label={checked ? "Mark not done" : "Mark done"} aria-pressed={checked}
      className="group relative grid shrink-0 place-items-center rounded-full border-[1.5px] transition-[background,border-color,transform] duration-200 ease-calm active:scale-90 disabled:opacity-50"
      style={{
        width: size, height: size,
        borderColor: checked ? color : `color-mix(in srgb, ${color} 55%, var(--line-strong))`,
        background: checked ? color : partial ? `linear-gradient(135deg, color-mix(in srgb, ${color} 45%, transparent) 50%, transparent 50%)` : "transparent",
      }}
    >
      {checked
        ? <CheckIcon size={size - 7} strokeWidth={3} className="text-app" />
        : <CheckIcon size={size - 7} strokeWidth={3} className="opacity-0 transition group-hover:opacity-40" style={{ color }} />}
    </button>
  );
}

/** Segmented control (e.g. status, theme). */
export function Segmented<T extends string>({ value, onChange, options, size = "md" }:
  { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; icon?: ReactNode }[]; size?: "sm" | "md" }) {
  return (
    <div className="inline-flex w-full rounded-[10px] bg-sunken p-[3px]">
      {options.map((o) => (
        <button
          key={o.value} type="button" onClick={() => onChange(o.value)} aria-pressed={value === o.value}
          className={cx("flex flex-1 items-center justify-center gap-1.5 rounded-[8px] font-medium transition duration-200",
            size === "sm" ? "h-6.5 px-2 text-xs" : "h-7.5 px-2.5 text-[12.5px]",
            value === o.value ? "bg-elevated text-fg shadow-[0_0_0_1px_var(--line),0_1px_3px_rgb(58_46_30/.1)]" : "text-muted hover:text-fg")}
        >
          {o.icon}{o.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({ open, onClose, title, description, children, footer, wide }:
  { open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", h); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex animate-fade items-end justify-center bg-[rgb(20_16_12/.42)] backdrop-blur-[6px] sm:items-center sm:p-6" onMouseDown={onClose}>
      <div
        role="dialog" aria-modal="true"
        onMouseDown={(e) => e.stopPropagation()}
        className={cx("flex max-h-[92dvh] w-full animate-pop flex-col rounded-t-[20px] bg-elevated shadow-modal sm:rounded-[20px]", wide ? "sm:max-w-2xl" : "sm:max-w-[460px]")}
      >
        <div className="flex items-start justify-between gap-4 px-6 pb-3 pt-5">
          <div className="min-w-0">
            <h2 className="font-display text-[26px] leading-tight">{title}</h2>
            {description && <div className="mt-1 text-[12.5px] text-muted">{description}</div>}
          </div>
          <IconButton label="Close" size="sm" onClick={onClose} className="-mr-1.5 -mt-0.5"><X size={16} strokeWidth={1.75} /></IconButton>
        </div>
        {/* Phones: the buttons go on top, so the keyboard (at the bottom) can't hide them. */}
        {footer && <div className="flex items-center justify-end gap-2 border-y border-line bg-surface/60 px-5 py-2.5 sm:hidden">{footer}</div>}
        <div className="space-y-4 overflow-y-auto px-6 pb-6 pt-1 max-sm:pt-4">{children}</div>
        {footer && <div className="hidden items-center justify-end gap-2 border-t border-line bg-surface/60 px-6 py-3.5 sm:flex sm:rounded-b-[20px]">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/* ───────────────────────── Confirm dialog ───────────────────────── */

type ConfirmOpts = { title: string; body?: ReactNode; confirm?: string; danger?: boolean };
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);
/** `const confirm = useConfirm(); if (await confirm({title:"Delete topic?", danger:true})) ...` — never use window.confirm. */
export const useConfirm = () => useContext(ConfirmCtx);
function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const ask = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setState({ ...o, resolve })), []);
  const done = (v: boolean) => { state?.resolve(v); setState(null); };
  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      <Modal open={!!state} onClose={() => done(false)} title={state?.title}
        footer={<>
          <Button variant="secondary" onClick={() => done(false)}>Cancel</Button>
          <Button variant={state?.danger ? "danger" : "primary"} onClick={() => done(true)} autoFocus>{state?.confirm ?? "Confirm"}</Button>
        </>}>
        {state?.body && <div className="text-[13.5px] leading-relaxed text-muted">{state.body}</div>}
      </Modal>
    </ConfirmCtx.Provider>
  );
}

/* ───────────────────────── Misc ───────────────────────── */

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      {icon && typeof icon !== "string" && (
        <div className="mb-5 grid h-12 w-12 place-items-center rounded-full bg-surface text-subtle shadow-card">{icon}</div>
      )}
      <div className="font-display text-[24px] leading-tight text-fg">{title}</div>
      {children && <div className="mt-1 max-w-sm text-[13px] leading-relaxed text-muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Subject tag: small color square + name. */
export function SubjectTag({ name, color, className }: { name: ReactNode; color: string; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 text-[12px] font-medium text-muted", className)}>
      <span className="h-2 w-2 rounded-[3px]" style={{ background: color }} />{name}
    </span>
  );
}

/** Tinted pill with the subject's color: the main way subjects are labelled in lists. */
export function SubjectChip({ name, color, muted, className }: { name: ReactNode; color: string; muted?: boolean; className?: string }) {
  return (
    <span
      className={cx("inline-flex h-5 max-w-full items-center gap-1.5 rounded-full px-2 text-[11.5px] font-medium", className)}
      style={{
        background: `color-mix(in srgb, ${color} ${muted ? 8 : 14}%, transparent)`,
        color: muted ? "var(--subtle)" : `color-mix(in srgb, ${color} 70%, var(--fg))`,
      }}
    >
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: color, opacity: muted ? 0.5 : 1 }} />
      <span className="truncate">{name}</span>
    </span>
  );
}

/** Neutral pill. `tone` tints it. */
export function Badge({ children, color, tone }: { children: ReactNode; color?: string; tone?: "neutral" | "accent" | "success" | "warning" | "danger" }) {
  const toneVar = tone && tone !== "neutral" ? `var(--${tone})` : undefined;
  const c = color ?? toneVar;
  return (
    <span
      className={cx("inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium", !c && "bg-active text-muted")}
      style={c ? { background: `color-mix(in srgb, ${c} 12%, transparent)`, color: `color-mix(in srgb, ${c} 85%, var(--fg))` } : undefined}
    >
      {children}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line bg-sunken px-1 font-sans text-[11px] text-muted">{children}</kbd>;
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <div className="animate-spin rounded-full border-[1.5px] border-line-strong border-t-fg" style={{ width: size, height: size }} />;
}

/* ───────────────────────── Toasts ───────────────────────── */

type Toast = { id: number; msg: string; kind: "ok" | "err" };
const ToastCtx = createContext<(msg: string, kind?: "ok" | "err") => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((msg: string, kind: "ok" | "err" = "ok") => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, msg, kind }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      <ConfirmProvider>{children}</ConfirmProvider>
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[80] flex flex-col items-center gap-2 md:bottom-6">
        {items.map((t) => (
          <div key={t.id} className="flex animate-pop items-center gap-2 rounded-lg bg-elevated px-3.5 py-2 text-[13px] text-fg shadow-pop">
            <span className={cx("h-1.5 w-1.5 rounded-full", t.kind === "ok" ? "bg-success" : "bg-danger")} />{t.msg}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
