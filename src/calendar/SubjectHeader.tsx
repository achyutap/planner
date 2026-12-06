import { memo, useEffect, useState } from "react";
import { Archive, ArrowLeft, ArrowRight, Clock, Ellipsis, Palette, Pencil, Plus, Trash2 } from "lucide-react";
import type { Subject } from "../../shared/types";
import { SUBJECT_COLORS } from "../../shared/types";
import { mutate } from "../api";
import { Button, Input, Menu, Popover, TimeSelect, cx, useConfirm, useToast } from "../ui";
import { plural } from "./format";
import { time12, toMinutes } from "../../shared/dates";

const ICON = { size: 15, strokeWidth: 1.75 } as const;

export function ColorSwatches({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Color">
      {SUBJECT_COLORS.map((c) => (
        <button
          key={c} type="button" role="radio" aria-checked={value === c} aria-label={`Color ${c}`} onClick={() => onChange(c)}
          className={cx(
            "grid h-7 w-full place-items-center rounded-lg transition hover:bg-hover",
            value === c && "bg-active",
          )}
        >
          <span
            className="h-4 w-4 rounded-[5px] transition"
            style={{ background: c, boxShadow: value === c ? `0 0 0 2px var(--elevated), 0 0 0 3.5px ${c}` : undefined }}
          />
        </button>
      ))}
    </div>
  );
}

/** Start/end inputs for a subject's default slot. Returns an error string when invalid (both or neither, end after start). */
export function slotError(a: string, b: string): string | null {
  if (!a && !b) return null;
  if (!a || !b) return "Set both a start and an end time";
  return toMinutes(b) <= toMinutes(a) ? "End must be after start" : null;
}

export function SlotInputs({ start, end, onStart, onEnd }: { start: string; end: string; onStart: (v: string) => void; onEnd: (v: string) => void }) {
  const shiftEnd = (v: string | null) => {
    // Keep the slot length when the start moves (1 hour for a fresh slot).
    const len = start && end ? toMinutes(end) - toMinutes(start) : 60;
    onStart(v ?? "");
    if (v) { const e = toMinutes(v) + len; onEnd(e < 1440 ? `${String(Math.floor(e / 60)).padStart(2, "0")}:${String(e % 60).padStart(2, "0")}` : ""); }
  };
  return (
    <div className="grid grid-cols-2 gap-2">
      <div>
        <div className="mb-1 text-[12px] font-medium text-muted">Start</div>
        <TimeSelect value={start} ariaLabel="Default start time" onChange={shiftEnd} />
      </div>
      <div>
        <div className="mb-1 text-[12px] font-medium text-muted">End</div>
        <TimeSelect value={end} ariaLabel="Default end time" after={start || null} onChange={(v) => onEnd(v ?? "")} />
      </div>
    </div>
  );
}

/** Edit a subject's default time slot (used by the calendar header menu and the Subjects tab). */
export function DefaultTimeForm({ subject, onDone }: { subject: Subject; onDone?: () => void }) {
  const toast = useToast();
  const [a, setA] = useState(subject.default_start ?? "");
  const [b, setB] = useState(subject.default_end ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save(start: string | null, end: string | null) {
    const e = slotError(start ?? "", end ?? "");
    if (e) return setErr(e);
    setBusy(true); setErr(null);
    try {
      await mutate(`/subjects/${subject.id}`, "PATCH", { default_start: start, default_end: end });
      toast(start ? `${subject.name} defaults to ${time12(start)}–${time12(end)}` : `Removed ${subject.name}'s default time`);
      onDone?.();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save");
    } finally { setBusy(false); }
  }
  return (
    <form className="space-y-2.5" onSubmit={(e) => { e.preventDefault(); save(a || null, b || null); }}>
      <p className="text-[12px] leading-relaxed text-muted">Topics in {subject.name} without their own time use this slot.</p>
      <SlotInputs start={a} end={b} onStart={setA} onEnd={setB} />
      {err && <p role="alert" className="text-[12px] leading-relaxed text-danger">{err}</p>}
      <div className="flex gap-2">
        {subject.default_start && <Button variant="ghost" onClick={() => save(null, null)} disabled={busy}>Remove</Button>}
        <Button type="submit" className="flex-1" disabled={busy || (!a && !b)}>{busy ? "Saving…" : "Save"}</Button>
      </div>
    </form>
  );
}

/** "New subject" form: name + color + Add. */
export function AddSubjectForm({ subjects, onDone, autoFocus = true }: { subjects: Subject[]; onDone?: () => void; autoFocus?: boolean }) {
  const toast = useToast();
  const used = new Set(subjects.map((s) => s.color));
  const [name, setName] = useState("");
  const [color, setColor] = useState(SUBJECT_COLORS.find((c) => !used.has(c)) ?? SUBJECT_COLORS[subjects.length % SUBJECT_COLORS.length]);
  const [busy, setBusy] = useState(false);
  const [ds, setDs] = useState("");
  const [de, setDe] = useState("");
  const timeErr = slotError(ds, de);
  async function add() {
    if (!name.trim() || busy || timeErr) return;
    setBusy(true);
    try {
      await mutate("/subjects", "POST", { name: name.trim(), color, default_start: ds || null, default_end: de || null });
      setName(""); setDs(""); setDe("");
      onDone?.();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not add subject", "err");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); add(); }}>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-[3px]" style={{ background: color }} />
        <Input autoFocus={autoFocus} value={name} onChange={(e) => setName(e.target.value)} placeholder="Subject name, e.g. Physics" maxLength={60} className="pl-8" aria-label="Subject name" />
      </div>
      <ColorSwatches value={color} onChange={setColor} />
      <div className="space-y-1.5">
        <div className="text-[12px] font-medium text-muted">Default time <span className="font-normal text-subtle">· optional</span></div>
        <SlotInputs start={ds} end={de} onStart={setDs} onEnd={setDe} />
        {timeErr && (ds || de) && <p className="text-[12px] text-danger">{timeErr}</p>}
      </div>
      <Button type="submit" className="w-full" disabled={!name.trim() || busy || !!timeErr}>{busy ? "Adding…" : "Add subject"}</Button>
    </form>
  );
}

/** "+ Subject" header cell. */
export function AddSubjectHeader({ subjects }: { subjects: Subject[] }) {
  const [btn, setBtn] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        ref={setBtn} type="button" data-tour="add-subject" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className={cx("flex h-8 w-full max-w-[150px] items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-medium text-muted transition hover:bg-hover hover:text-fg", open && "bg-hover text-fg")}
      >
        <Plus size={14} strokeWidth={2} />Subject
      </button>
      <Popover anchor={btn} open={open} onClose={() => setOpen(false)} align="start" width={316} className="!p-3">
        <div className="mb-2.5 text-[12px] font-medium text-subtle">New subject</div>
        <AddSubjectForm subjects={subjects} onDone={() => setOpen(false)} />
      </Popover>
    </>
  );
}

type HeaderProps = {
  subject: Subject;
  /** Topic that continues from above the visible area (its title bar is scrolled out of view). */
  current?: string | null;
  index: number;
  ordered: Subject[];
  topicCount: number;
  onResizeStart: (e: React.PointerEvent, id: number, cell: HTMLElement) => void;
  onResetWidth: (id: number) => void;
  /** Hold-and-drag to reorder (see useColumnDrag). */
  onDragStart?: (e: React.PointerEvent, id: number, name: string) => void;
  dragFlags?: { justDragged: { current: boolean }; pressing: { current: boolean } };
  dragging?: boolean;
};

/** Sticky column header: color square, name, "…" menu, and a resize handle on the right edge. */
export const SubjectHeader = memo(function SubjectHeader({ subject, current, index, ordered, topicCount, onResizeStart, onResetWidth, onDragStart, dragFlags, dragging }: HeaderProps) {
  const toast = useToast();
  const confirm = useConfirm();
  const [cell, setCell] = useState<HTMLDivElement | null>(null);
  const [btn, setBtn] = useState<HTMLButtonElement | null>(null);
  const [panel, setPanel] = useState<"menu" | "rename" | "color" | "time" | null>(null);
  const [name, setName] = useState(subject.name);
  /** Where the menu opens: the cursor point (header click / right-click in the column), or null = under the "…" button. */
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = () => setPanel(null);
  const openAt = (x: number, y: number) => { setAt({ x, y }); setPanel("menu"); };

  // Right-click anywhere in this subject's column (see SubjectColumn) opens the menu at the cursor.
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<{ id: number; x: number; y: number }>).detail;
      if (d.id === subject.id) openAt(d.x, d.y);
    };
    addEventListener("planner:subject-menu", h);
    return () => removeEventListener("planner:subject-menu", h);
  }, [subject.id]);

  const run = async (fn: () => Promise<unknown>, msg?: string) => {
    try { await fn(); if (msg) toast(msg); }
    catch (e) { toast(e instanceof Error ? e.message : "Something went wrong", "err"); }
  };
  const move = (dir: -1 | 1) => {
    const ids = ordered.map((s) => s.id);
    const j = index + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    run(() => mutate("/subjects/reorder", "POST", { ids }));
  };
  const rename = () => {
    const n = name.trim();
    close();
    if (n && n !== subject.name) run(() => mutate(`/subjects/${subject.id}`, "PATCH", { name: n }));
  };
  const remove = async () => {
    const ok = await confirm({
      title: `Delete ${subject.name}?`,
      body: <>This deletes the subject{topicCount ? <> and its <b className="font-medium text-fg">{plural(topicCount, "topic")}</b> with all their notes</> : ""}. This can't be undone. Archive it instead to hide it but keep its history.</>,
      confirm: "Delete subject", danger: true,
    });
    if (ok) run(() => mutate(`/subjects/${subject.id}`, "DELETE"), `Deleted ${subject.name}`);
  };

  return (
    <div ref={setCell} data-subject-head={subject.id}
      className={cx("group/head relative flex h-full items-center gap-2 pl-3 pr-1.5 transition-opacity", dragging && "opacity-40")}
      onContextMenu={(e) => { e.preventDefault(); if (!dragFlags?.pressing.current) openAt(e.clientX, e.clientY); }}>
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: subject.color }} />
      <button
        type="button" onDoubleClick={() => { setName(subject.name); setPanel("rename"); }}
        onPointerDown={(e) => onDragStart?.(e, subject.id, subject.name)}
        onClick={(e) => {
          if (dragFlags?.justDragged.current) return; // that press was a drag
          if (panel) return setPanel(null);
          // Mouse/touch: open where you clicked. Keyboard (no pointer position): under the "…" button.
          if (e.detail === 0) { setAt(null); setPanel("menu"); } else openAt(e.clientX, e.clientY);
        }}
        className="flex min-w-0 flex-1 cursor-pointer select-none flex-col justify-center self-stretch text-left [-webkit-touch-callout:none]"
        title={current ? `${subject.name} · ${current} · hold and drag to move` : `${subject.name} · hold and drag to move`}
      >
        <span className="block truncate text-[13px] font-medium text-fg">{subject.name}</span>
        {current
          ? <span className="block truncate text-[11px] leading-[14px] text-subtle">{current}</span>
          : subject.default_start && (
            <span className="flex items-center gap-1 truncate text-[11px] leading-[14px] tabular-nums text-subtle">
              <Clock size={10} strokeWidth={1.6} className="shrink-0" />{time12(subject.default_start)}–{time12(subject.default_end)}
            </span>
          )}
      </button>
      <button
        ref={setBtn} type="button" aria-label={`${subject.name} options`} title="Subject options" aria-haspopup="menu" aria-expanded={panel === "menu"}
        onClick={() => { setAt(null); setPanel(panel === "menu" ? null : "menu"); }}
        className={cx("grid h-6.5 w-6.5 shrink-0 place-items-center rounded-md text-subtle transition hover:bg-hover hover:text-fg md:opacity-0 md:group-hover/head:opacity-100 md:focus-visible:opacity-100",
          panel && "bg-active text-fg md:opacity-100")}
      >
        <Ellipsis size={15} strokeWidth={1.75} />
      </button>

      <Menu anchor={at ? null : btn} point={at} open={panel === "menu"} onClose={() => setPanel((p) => (p === "menu" ? null : p))} align={at ? "start" : "end"} items={[
        { label: "Rename", icon: <Pencil {...ICON} />, onSelect: () => { setName(subject.name); setTimeout(() => setPanel("rename")); } },
        { label: "Color", icon: <Palette {...ICON} />, onSelect: () => setTimeout(() => setPanel("color")) },
        { label: subject.default_start ? `Default time · ${time12(subject.default_start)}` : "Default time…", icon: <Clock {...ICON} />, onSelect: () => setTimeout(() => setPanel("time")) },
        "divider",
        { label: "Move left", icon: <ArrowLeft {...ICON} />, onSelect: () => move(-1), disabled: index === 0 },
        { label: "Move right", icon: <ArrowRight {...ICON} />, onSelect: () => move(1), disabled: index === ordered.length - 1 },
        "divider",
        { label: "Archive", icon: <Archive {...ICON} />, onSelect: () => run(() => mutate(`/subjects/${subject.id}`, "PATCH", { archived: true }), `Archived ${subject.name} — restore it from Subjects`) },
        { label: "Delete…", icon: <Trash2 {...ICON} />, danger: true, onSelect: remove },
      ]} />

      <Popover anchor={at ? null : cell} point={at} open={panel === "rename"} onClose={close} width={260} className="!p-2">
        <form onSubmit={(e) => { e.preventDefault(); rename(); }} className="flex gap-1.5">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Subject name" onFocus={(e) => e.target.select()} />
          <Button type="submit" disabled={!name.trim()}>Save</Button>
        </form>
      </Popover>

      <Popover anchor={at ? null : cell} point={at} open={panel === "color"} onClose={close} width={212} className="!p-2">
        <div className="mb-1.5 px-1 text-[12px] font-medium text-subtle">Color</div>
        <ColorSwatches value={subject.color} onChange={(c) => { close(); if (c !== subject.color) run(() => mutate(`/subjects/${subject.id}`, "PATCH", { color: c })); }} />
      </Popover>

      <Popover anchor={at ? null : cell} point={at} open={panel === "time"} onClose={close} width={316} className="!p-3">
        <div className="mb-1.5 text-[12px] font-medium text-subtle">Default time</div>
        <DefaultTimeForm subject={subject} onDone={close} />
      </Popover>

      {/* Resize handle (pointer events: mouse, touch, pen). Double-click resets. */}
      <div
        role="separator" aria-orientation="vertical" aria-label={`Resize ${subject.name} column`} title="Drag to resize · double-click to reset"
        onPointerDown={(e) => cell && onResizeStart(e, subject.id, cell)}
        onDoubleClick={() => onResetWidth(subject.id)}
        className="group/rz absolute right-0 top-0 z-[6] flex h-full w-2.5 cursor-col-resize touch-none justify-end"
      >
        <div className="h-full w-[2px] bg-transparent transition-colors group-hover/rz:bg-accent group-data-[active]/rz:bg-accent" />
      </div>
    </div>
  );
});
