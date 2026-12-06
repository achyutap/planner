import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import type { QuickTaskInput } from "../../shared/types";
import { fromMinutes, nowIn, toMinutes } from "../../shared/dates";
import { mutate } from "../api";
import { useMe } from "../App";
import { Button, DateSelect, Field, Input, Modal, TimeSelect, useConfirm, useToast } from "../ui";

/** The quick task being edited: its id plus the fields the form changes. */
export type QuickTarget = QuickTaskInput & { id: number };

/** Next half hour from now on `date` if it's today, else 9 AM; a 30-minute slot. */
function blank(date: string, today: string, nowMin: number): QuickTaskInput {
  const start = date === today ? Math.min(23 * 60 + 30, Math.ceil((nowMin + 1) / 30) * 30) : 9 * 60;
  return { date, title: "", start_time: fromMinutes(start), end_time: fromMinutes((start + 30) % 1440), note: "" };
}

/**
 * Add / edit a quick task: a one-off task on one day with its own time slot. It may overlap anything
 * (other quick tasks, study slots). Only today or a later day can be picked.
 */
export function QuickTaskForm({ open, onClose, date, task }: {
  open: boolean; onClose: () => void;
  /** Day to start from when adding (a past day falls back to today). */
  date: string;
  task?: QuickTarget | null;
}) {
  const { me } = useMe();
  const toast = useToast();
  const confirm = useConfirm();
  const now = nowIn(me.settings.tz);
  const [f, setF] = useState<QuickTaskInput>(() => blank(date < now.date ? now.date : date, now.date, now.minutes));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setF(task ? { date: task.date, title: task.title, start_time: task.start_time, end_time: task.end_time, note: task.note }
      : blank(date < now.date ? now.date : date, now.date, now.minutes));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task?.id]);

  const set = <K extends keyof QuickTaskInput>(k: K, v: QuickTaskInput[K]) => setF((x) => ({ ...x, [k]: v }));
  // An existing task on a past day keeps its date; a new date must be today or later.
  const pastOk = !!task && f.date === task.date;
  const dateError = f.date < now.date && !pastOk ? "Pick today or a later day" : "";
  const timeError = f.start_time && f.end_time && f.start_time === f.end_time ? "End must differ from start" : "";
  const valid = f.title.trim() && f.date && f.start_time && f.end_time && !dateError && !timeError;

  const save = async () => {
    if (!valid) return;
    setBusy(true);
    const body: QuickTaskInput = { ...f, title: f.title.trim(), note: f.note.trim() };
    try {
      if (task) await mutate(`/quick/${task.id}`, "PATCH", body);
      else await mutate("/quick", "POST", body);
      toast(task ? "Saved" : "Quick task added");
      onClose();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally { setBusy(false); }
  };

  const remove = async () => {
    if (!task) return;
    const ok = await confirm({ title: `Delete ${task.title}?`, danger: true, confirm: "Delete", body: "This removes the quick task and its reminders." });
    if (!ok) return;
    setBusy(true);
    try { await mutate(`/quick/${task.id}`, "DELETE"); toast("Deleted"); onClose(); }
    catch (e) { toast((e as Error).message, "err"); }
    finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={task ? "Edit quick task" : "New quick task"}
      description="A one-off task for a single day. Its time can overlap anything else."
      footer={<>
        {task && (
          <Button variant="ghost" className="mr-auto !text-danger hover:!bg-danger/10" disabled={busy} onClick={remove}>
            <Trash2 size={14} strokeWidth={1.75} />Delete
          </Button>
        )}
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button disabled={!valid || busy} onClick={save}>{task ? "Save" : "Add"}</Button>
      </>}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-5">
        <Field label="Task">
          <Input autoFocus value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Call the bank" maxLength={200} />
        </Field>

        <Field label="Day" help={dateError || undefined}>
          <DateSelect value={f.date} onChange={(v) => v && set("date", v)} min={pastOk ? undefined : now.date} today={now.date}
            invalid={!!dateError} ariaLabel="Day" />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Start">
            <TimeSelect value={f.start_time} ariaLabel="Start time" onChange={(v) => {
              if (!v) return;
              // keep the slot's length when the start moves
              const len = ((toMinutes(f.end_time) - toMinutes(f.start_time)) % 1440 + 1440) % 1440 || 30;
              setF((x) => ({ ...x, start_time: v, end_time: fromMinutes((toMinutes(v) + len) % 1440) }));
            }} />
          </Field>
          <Field label="End" help={timeError || undefined}>
            <TimeSelect value={f.end_time} onChange={(v) => v && set("end_time", v)} after={f.start_time} invalid={!!timeError} ariaLabel="End time" />
          </Field>
        </div>

        <Field label="Note" hint="Optional">
          <Input value={f.note} onChange={(e) => set("note", e.target.value)} placeholder="Anything to remember" maxLength={500} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
