import { useMemo, useState } from "react";
import { Check, CircleAlert, CircleDashed, Contrast, MoveDown, X } from "lucide-react";
import type { DayEntry, Status, Subject, Topic } from "../../shared/types";
import { nowIn, topicDates } from "../../shared/dates";
import { mutate } from "../api";
import { Button, Field, Input, Kbd, Modal, Segmented, SubjectTag, Textarea, cx, useToast } from "../ui";
import { useMe } from "../App";
import { fmtDay, slotCompact } from "../calendar/format";

type Props = {
  open: boolean;
  onClose: () => void;
  topic: Topic;
  subject: Subject;
  date: string;
  /** Existing entry (missing = default pending entry). */
  entry?: DayEntry;
};

const ICON = { size: 14, strokeWidth: 2 } as const;
const STATUS_OPTIONS: { value: Status; label: string; icon: React.ReactNode }[] = [
  { value: "pending", label: "Pending", icon: <CircleDashed {...ICON} /> },
  { value: "done", label: "Done", icon: <Check {...ICON} /> },
  { value: "partial", label: "Partial", icon: <Contrast {...ICON} /> },
  { value: "skipped", label: "Skipped", icon: <X {...ICON} /> },
];

/** Edit one topic-day: goal, status, minutes studied, notes. */
export function DayEntryModal(props: Props): React.JSX.Element {
  if (!props.open) return <></>;
  return <DayEntryInner key={`${props.topic.id}|${props.date}`} {...props} />;
}

function DayEntryInner({ onClose, topic, subject, date, entry }: Props) {
  const { me } = useMe();
  const toast = useToast();
  const today = nowIn(me.settings.tz).date;
  const [goal, setGoal] = useState(entry?.goal ?? "");
  const [status, setStatus] = useState<Status>(entry?.status ?? "pending");
  const [minutes, setMinutes] = useState(entry?.minutes ? String(entry.minutes) : "");
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { index, count } = useMemo(() => {
    const ds = topicDates(topic);
    return { index: ds.indexOf(date) + 1, count: ds.length };
  }, [topic, date]);
  const slot = slotCompact(topic.start_time, topic.end_time);
  const future = date > today;
  const missed = !future && date < today && status === "pending";

  async function save() {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      await mutate(`/entries/${topic.id}/${date}`, "PUT", {
        goal: goal.trim(),
        status,
        minutes: Math.max(0, Math.round(Number(minutes) || 0)),
        notes: notes.trim(),
      });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
      setBusy(false);
    }
  }

  async function shift() {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      // Save what was written first so nothing is lost, then move the remaining days.
      await mutate(`/entries/${topic.id}/${date}`, "PUT", { goal: goal.trim(), notes: notes.trim(), status: "skipped" });
      const changed = await mutate<Topic[]>(`/topics/${topic.id}/shift`, "POST", { from: date });
      toast(changed.length > 1 ? `Shifted — ${changed.length} topics moved later` : "Remaining days moved one study day later");
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not shift");
      setBusy(false);
    }
  }

  const addMinutes = (n: number) => setMinutes((m) => String(Math.max(0, (Number(m) || 0) + n)));
  const enterSaves = (e: React.KeyboardEvent) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); save(); } };

  return (
    <Modal
      open onClose={onClose}
      title={<span className="block truncate">{topic.title}</span>}
      description={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
          <SubjectTag name={subject.name} color={subject.color} />
          <span className="text-subtle">·</span>
          <span>{index > 0 ? `Day ${index} of ${count} · ` : ""}{fmtDay(date)}{slot && ` · ${slot}`}</span>
        </span>
      }
      footer={
        <>
          <span className="mr-auto hidden items-center gap-1 text-[12px] text-subtle sm:flex"><Kbd>Enter</Kbd> to save</span>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
        </>
      }
    >
      <Field label="Goal for this day" help={!goal && topic.default_note ? "Leave empty to use the topic's default note." : undefined}>
        <Input
          autoFocus value={goal} onChange={(e) => setGoal(e.target.value)} onKeyDown={enterSaves} maxLength={500}
          placeholder={topic.default_note || "What do you want to get done?"}
        />
      </Field>

      {!future && (
        <Field label="Status" hint={missed ? <span className="font-medium text-warning">Missed — not marked yet</span> : undefined}>
          <Segmented<Status> value={status} onChange={setStatus} options={STATUS_OPTIONS} />
        </Field>
      )}

      {!future && status === "skipped" && (
        <div className="rounded-lg border border-line bg-sunken p-3">
          <p className="text-[12.5px] leading-relaxed text-muted">
            Skipped work shows up on the next days as <span className="font-medium text-fg">extra work</span> — the plan itself stays the same.
            If you'd rather push the plan back instead, shift this and the remaining days one study day later.
            Later topics in {subject.name} move too if they'd overlap.
          </p>
          <Button size="sm" variant="secondary" className="mt-2.5" onClick={shift} disabled={busy}>
            <MoveDown size={14} strokeWidth={1.75} />Shift remaining days
          </Button>
        </div>
      )}

      {!future && (
        <Field label="Minutes studied">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative w-28">
              <Input
                type="number" inputMode="numeric" min={0} value={minutes} onChange={(e) => setMinutes(e.target.value)} onKeyDown={enterSaves}
                placeholder="0" className="pr-11 tabular-nums" aria-label="Minutes studied"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-subtle">min</span>
            </div>
            {[15, 30, 60].map((n) => (
              <Button key={n} size="sm" variant="secondary" className="tabular-nums" onClick={() => addMinutes(n)}>+{n}</Button>
            ))}
            {Number(minutes) > 0 && <Button size="sm" variant="ghost" onClick={() => setMinutes("")}>Clear</Button>}
          </div>
        </Field>
      )}

      <Field label={future ? "Notes" : "What I did"}>
        <Textarea
          rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000}
          placeholder={future ? "Anything to prepare or remember…" : "Progress, what's left, questions…"}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } }}
        />
      </Field>

      {error && (
        <div role="alert" className={cx("flex items-start gap-2 rounded-lg border px-3 py-2.5 text-[13px] text-fg",
          "border-[color-mix(in_srgb,var(--danger)_30%,transparent)] bg-[color-mix(in_srgb,var(--danger)_8%,transparent)]")}>
          <CircleAlert size={16} strokeWidth={1.75} className="mt-px shrink-0 text-danger" />{error}
        </div>
      )}
    </Modal>
  );
}

export default DayEntryModal;
