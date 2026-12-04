import { useEffect, useState } from "react";
import { Flag, Repeat, Trash2, X } from "lucide-react";
import type { Event, EventInput, Subject } from "../../shared/types";
import { mutate, useApi } from "../api";
import { Button, Dropdown, Field, IconButton, Input, Modal, Segmented, useConfirm, useToast, TimeSelect, DateSelect } from "../ui";
import { WEEKDAYS } from "../today/format";

function blank(defaults?: Partial<EventInput>): EventInput {
  return {
    subject_id: null, title: "", kind: "deadline", date: null, weekday: null, time: null,
    prep_days: 1, prep_note: "", until_date: null, ...defaults,
  };
}

const PREP_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({
  value: n, label: n === 0 ? "On the day" : n === 1 ? "1 day before" : `${n} days before`,
}));
const WEEKDAY_OPTIONS = [1, 2, 3, 4, 5, 6, 0].map((i) => ({ value: i, label: WEEKDAYS[i] }));

/** Create / edit a deadline or weekly item. */
export function EventForm({ open, onClose, event, defaults }: {
  open: boolean; onClose: () => void; event?: Event; defaults?: Partial<EventInput>;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const subjects = useApi<Subject[]>(open ? "/subjects" : null);
  const [f, setF] = useState<EventInput>(() => blank(defaults));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setF(event ? { ...event } : blank(defaults));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, event?.id]);

  const set = <K extends keyof EventInput>(k: K, v: EventInput[K]) => setF((x) => ({ ...x, [k]: v }));
  const weekly = f.kind === "weekly";
  const valid = f.title.trim() && (weekly ? f.weekday != null : !!f.date);

  const save = async () => {
    if (!valid) return;
    setBusy(true);
    const body: EventInput = {
      ...f,
      title: f.title.trim(),
      prep_note: f.prep_note.trim(),
      date: weekly ? null : f.date,
      weekday: weekly ? f.weekday : null,
      until_date: weekly ? f.until_date || null : null,
      time: f.time || null,
    };
    try {
      if (event) await mutate(`/events/${event.id}`, "PATCH", body);
      else await mutate("/events", "POST", body);
      toast(event ? "Saved" : weekly ? "Weekly item added" : "Deadline added");
      onClose();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally { setBusy(false); }
  };

  const remove = async () => {
    if (!event) return;
    const ok = await confirm({
      title: `Delete ${event.title}?`, danger: true, confirm: "Delete",
      body: event.kind === "weekly" ? "This removes every occurrence and its prep tasks." : "This removes the deadline and its prep task.",
    });
    if (!ok) return;
    setBusy(true);
    try { await mutate(`/events/${event.id}`, "DELETE"); toast("Deleted"); onClose(); }
    catch (e) { toast((e as Error).message, "err"); }
    finally { setBusy(false); }
  };

  const subjectOptions = [
    { value: 0, label: <span className="text-muted">No subject</span> },
    ...(subjects.data ?? []).filter((s) => !s.archived || s.id === f.subject_id).map((s) => ({ value: s.id, label: s.name, color: s.color })),
  ];

  return (
    <Modal open={open} onClose={onClose} title={event ? (weekly ? "Edit weekly item" : "Edit deadline") : weekly ? "New weekly item" : "New deadline"}
      description={weekly ? "Something that happens every week, like a lab or tutorial." : "A one-time due date, like an assignment or exam."}
      footer={<>
        {event && (
          <Button variant="ghost" className="mr-auto !text-danger hover:!bg-danger/10" disabled={busy} onClick={remove}>
            <Trash2 size={14} strokeWidth={1.75} />Delete
          </Button>
        )}
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button disabled={!valid || busy} onClick={save}>{event ? "Save" : "Add"}</Button>
      </>}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-4">
        {(
          <Segmented value={f.kind} onChange={(k) => set("kind", k)} options={[
            { value: "deadline", label: "Deadline", icon: <Flag size={14} strokeWidth={1.75} /> },
            { value: "weekly", label: "Weekly", icon: <Repeat size={14} strokeWidth={1.75} /> },
          ]} />
        )}

        <Field label="Title">
          <Input autoFocus value={f.title} onChange={(e) => set("title", e.target.value)}
            placeholder={weekly ? "e.g. DBMS lab" : "e.g. OS assignment 3"} />
        </Field>

        <Field label="Subject" hint="Optional">
          <Dropdown value={f.subject_id ?? 0} onChange={(v) => set("subject_id", v || null)} options={subjectOptions} />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          {weekly ? (
            <Field label="Every">
              <Dropdown value={f.weekday} onChange={(v) => set("weekday", v)} options={WEEKDAY_OPTIONS} placeholder="Pick a day" />
            </Field>
          ) : (
            <Field label="Due date">
              <DateSelect value={f.date} onChange={(v) => set("date", v)} ariaLabel="Due date" />
            </Field>
          )}
          <Field label="Time" hint="Optional">
            <TimeSelect value={f.time} onChange={(v) => set("time", v)} clearable placeholder="Any time" ariaLabel="Event time" />
          </Field>
          {weekly && (
            <Field label="Until" hint="Optional" className="col-span-2 sm:col-span-1">
              <DateSelect value={f.until_date} onChange={(v) => set("until_date", v)} clearable placeholder="No end" ariaLabel="Until" />
            </Field>
          )}
        </div>

        <div className="rounded-xl border border-line bg-sunken/60 p-3.5">
          <div className="text-[13px] font-medium text-fg">Prep task</div>
          <p className="mt-0.5 text-[12px] text-subtle">Appears in Today ahead of the {weekly ? "class" : "deadline"}.</p>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_160px]">
            <Field label="What to do">
              <Input value={f.prep_note} onChange={(e) => set("prep_note", e.target.value)}
                placeholder={weekly ? "e.g. Write lab record" : "e.g. Finish and submit"} />
            </Field>
            <Field label="Show from">
              <Dropdown value={f.prep_days} onChange={(v) => set("prep_days", v)} options={PREP_OPTIONS} />
            </Field>
          </div>
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
