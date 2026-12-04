import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import type { Subject } from "../../shared/types";
import { SUBJECT_COLORS } from "../../shared/types";
import { mutate } from "../api";
import { Button, Field, Input, Modal, cx, useToast } from "../ui";
import { SlotInputs, slotError } from "../calendar/SubjectHeader";

/** Create / rename / recolor a subject. */
export function SubjectForm({ open, onClose, subject, usedColors = [], onCreated }: {
  open: boolean; onClose: () => void; subject?: Subject; usedColors?: string[]; onCreated?: (s: Subject) => void;
}) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [color, setColor] = useState(SUBJECT_COLORS[0]);
  const [busy, setBusy] = useState(false);
  const [ds, setDs] = useState("");
  const [de, setDe] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const timeErr = slotError(ds, de);

  useEffect(() => {
    if (!open) return;
    setName(subject?.name ?? "");
    setDs(subject?.default_start ?? "");
    setDe(subject?.default_end ?? "");
    setErr(null);
    setColor(subject?.color ?? SUBJECT_COLORS.find((c) => !usedColors.includes(c)) ?? SUBJECT_COLORS[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, subject?.id]);

  const save = async () => {
    if (!name.trim() || timeErr) return;
    setBusy(true); setErr(null);
    const body = { name: name.trim(), color, default_start: ds || null, default_end: de || null };
    try {
      if (subject) await mutate(`/subjects/${subject.id}`, "PATCH", body);
      else onCreated?.(await mutate<Subject>("/subjects", "POST", body));
      onClose();
    } catch (e) {
      // Time clashes (409) are shown inline; anything else as a toast.
      if ((e as { status?: number }).status === 409 || (e as { status?: number }).status === 400) setErr((e as Error).message);
      else toast((e as Error).message, "err");
    }
    finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={subject ? "Edit subject" : "New subject"}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button disabled={!name.trim() || busy || !!timeErr} onClick={save}>{subject ? "Save" : "Add subject"}</Button>
      </>}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-4">
        <Field label="Name">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Operating Systems" />
        </Field>
        <Field label="Color">
          <div className="flex flex-wrap gap-2">
            {SUBJECT_COLORS.map((c) => (
              <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Color ${c}`} aria-pressed={color === c}
                className={cx("grid h-7 w-7 place-items-center rounded-lg transition", color === c ? "ring-2 ring-fg/80 ring-offset-2 ring-offset-elevated" : "hover:scale-110")}
                style={{ background: c }}>
                {color === c && <Check size={14} strokeWidth={2.5} className="text-white" />}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Default time" hint="optional" help={timeErr && (ds || de) ? <span className="text-danger">{timeErr}</span> : "Topics in this subject without their own time use this slot."}>
          <SlotInputs start={ds} end={de} onStart={setDs} onEnd={setDe} />
        </Field>
        {err && <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-[12.5px] leading-relaxed text-danger">{err}</p>}
        <div className="flex items-center gap-2.5 rounded-lg border border-line bg-sunken px-3 py-2.5">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: color }} />
          <span className={cx("text-[13.5px] font-medium", !name && "text-subtle")}>{name || "Subject name"}</span>
          <span className="ml-auto text-[12px] text-subtle">Preview</span>
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
