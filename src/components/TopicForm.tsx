import { useEffect, useMemo, useRef, useState } from "react";
import { CircleAlert, Trash2 } from "lucide-react";
import type { Subject, Topic, TopicInput } from "../../shared/types";
import { addDays, diffDays, nowIn, slotShort, topicDates, toMinutes } from "../../shared/dates";
import { ApiError, mutate, useApi } from "../api";
import { Button, Dropdown, Field, Input, Modal, Segmented, Textarea, TimeSelect, cx, useConfirm, useToast, DateSelect } from "../ui";
import { useMe } from "../App";
import { WEEKDAY_SHORT, fmtDay, fmtLong, plural, weekdayList } from "../calendar/format";
import { countStudyDays, keptExtras } from "../calendar/model";

type Props = {
  open: boolean;
  onClose: () => void;
  /** Edit this topic (shows Delete). Omit to create. */
  topic?: Topic;
  /** Preselected subject when creating. */
  subjectId?: number;
  /** Prefilled start date when creating. */
  startDate?: string;
  /** Prefilled number of study days when creating (used when no endDate is given). */
  days?: number;
  /** Prefilled end date when creating (e.g. from a drag on the calendar). */
  endDate?: string;
};

const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const MAX_DAYS = 366;

/** Create or edit a topic (a segment of a subject column). */
export function TopicFormModal(props: Props): React.JSX.Element {
  if (!props.open) return <></>;
  // Remount on every open so the form state starts from the props.
  return <TopicFormInner key={props.topic?.id ?? `new-${props.subjectId}-${props.startDate}-${props.endDate}-${props.days}`} {...props} />;
}

function TopicFormInner({ onClose, topic, subjectId, startDate, days, endDate }: Props) {
  const { me } = useMe();
  const toast = useToast();
  const confirm = useConfirm();
  const today = nowIn(me.settings.tz).date;
  const { data: allSubjects } = useApi<Subject[]>("/subjects");
  const subjects = useMemo(
    () => (allSubjects ?? []).filter((s) => !s.archived || s.id === topic?.subject_id).sort((a, b) => a.position - b.position || a.id - b.id),
    [allSubjects, topic?.subject_id],
  );

  const initStart = topic?.start_date ?? (startDate && startDate >= today ? startDate : today);
  // New topics: only the start is prefilled (the clicked day); the end is left for the user to pick.
  // A drag-selected range on the calendar passes endDate, which is kept since the user chose it.
  const initEnd = topic ? topic.end_date : endDate && endDate >= initStart ? endDate : "";

  const [subject, setSubject] = useState<number | null>(topic?.subject_id ?? subjectId ?? null);
  const effectiveSubject = subject ?? subjects[0]?.id ?? null;
  const [title, setTitle] = useState(topic?.title ?? "");
  const [start, setStart] = useState(initStart);
  const [end, setEnd] = useState(initEnd);
  const [skip, setSkip] = useState<number[]>(topic?.skip_weekdays ?? []);
  // Own (custom) time only; an inherited slot shows as "Subject default" instead.
  const [startTime, setStartTime] = useState(topic && !topic.time_inherited ? topic.start_time ?? "" : "");
  const [endTime, setEndTime] = useState(topic && !topic.time_inherited ? topic.end_time ?? "" : "");
  /** null = not chosen yet → follow the subject default whenever the subject has one. */
  const [timeMode, setTimeMode] = useState<"default" | "custom" | null>(
    topic ? (topic.time_inherited ? "default" : topic.start_time ? "custom" : null) : null);
  const [note, setNote] = useState(topic?.default_note ?? "");
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Topic | null>(null);
  const [clashDate, setClashDate] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  // Bring a save error into view (the form scrolls; the message sits next to the field that caused it).
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [error]);

  /** Earliest allowed start: today for new topics; editing may keep (but not extend) past days. */
  const minStart = topic && topic.start_date < today ? topic.start_date : today;
  const extras = useMemo(() => (topic ? keptExtras(topic.extra_skips, start, skip) : []), [topic, start, skip]);
  const studyDays = useMemo(() => (start && end ? countStudyDays(start, end, skip, extras) : 0), [start, end, skip, extras]);
  const dates = useMemo(
    () => (studyDays >= 1 ? topicDates({ start_date: start, days: studyDays, skip_weekdays: skip, extra_skips: extras }) : []),
    [start, studyDays, skip, extras],
  );
  const firstStudy = dates[0];
  const lastStudy = dates[dates.length - 1];

  const startError = !start ? "Pick a start date"
    : start < minStart ? (topic ? `The start can't move earlier than ${fmtDay(minStart)}` : "Topics can't start in the past — pick today or later")
      : null;
  const endError = !end ? (tried ? "Pick an end date" : null) : end < start ? "End date must be on or after the start date" : null;
  const rangeError = startError || endError || !end ? null
    : skip.length >= 7 ? "Pick at least one study weekday"
      : studyDays < 1 ? "No study days in this range — every day is a rest day"
        : studyDays > MAX_DAYS ? `A topic can have at most ${MAX_DAYS} study days`
          : null;
  const subjDefault = subjects.find((x) => x.id === effectiveSubject);
  const hasDefault = !!subjDefault?.default_start;
  const mode: "default" | "custom" = hasDefault ? (timeMode ?? "default") : "custom";
  const usesDefault = mode === "default";
  const timeError = usesDefault ? null : endTime && !startTime ? "Set a start time too"
    : startTime && endTime && toMinutes(endTime) <= toMinutes(startTime) ? "End time must be after the start time" : null;
  const titleError = tried && !title.trim() ? "Give the topic a title" : null;
  const valid = !!effectiveSubject && !!title.trim() && !!end && !startError && !endError && !rangeError && !timeError;

  const changeStart = (v: string) => {
    if (!v) return;
    // Keep the span when the start moves (like a calendar event).
    if (start && end && end >= start) setEnd(addDays(v, diffDays(end, start)));
    setStart(v);
  };
  const toggleSkip = (w: number) => setSkip((s) => (s.includes(w) ? s.filter((x) => x !== w) : [...s, w].sort()));

  async function save() {
    setTried(true);
    if (!valid || busy) return;
    setBusy(true); setError(null); setConflict(null);
    const body: TopicInput = {
      subject_id: effectiveSubject!,
      title: title.trim(),
      start_date: start,
      days: studyDays,
      skip_weekdays: skip,
      start_time: usesDefault ? null : startTime || null,
      end_time: usesDefault ? null : endTime || null,
      default_note: note.trim(),
    };
    try {
      if (topic) await mutate(`/topics/${topic.id}`, "PATCH", body);
      else await mutate("/topics", "POST", body);
      if (!topic) toast("Topic added");
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setConflict((e.body?.conflict as Topic) ?? null);
        setClashDate(typeof e.body?.date === "string" ? e.body.date : null);
        setError(e.message || "This topic overlaps another topic in the same subject.");
      } else setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!topic) return;
    const ok = await confirm({
      title: "Delete this topic?",
      body: <>“{topic.title}” and the goals and notes of its {plural(topic.days, "day")} will be removed. This can't be undone.</>,
      confirm: "Delete topic", danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await mutate(`/topics/${topic.id}`, "DELETE");
      toast("Topic deleted");
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete");
      setBusy(false);
    }
  }

  // The clash message is about the old values: clear it as soon as the dates, days or time change.
  useEffect(() => { setError(null); setConflict(null); }, [start, end, skip, startTime, endTime, usesDefault, effectiveSubject]);

  /** Show a save error next to what caused it: a time clash under Time, a date overlap under the dates. */
  const errorAt: "time" | "dates" | "other" | null = !error ? null
    : conflict && conflict.subject_id !== effectiveSubject ? "time" : conflict ? "dates" : "other";
  const errorBox = error && (
          <div ref={errorRef} role="alert" className="flex gap-2.5 rounded-[10px] bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] px-3.5 py-3 text-[13px] ring-1 ring-inset ring-[color-mix(in_srgb,var(--danger)_22%,transparent)]">
            <CircleAlert size={16} strokeWidth={1.75} className="mt-px shrink-0 text-danger" />
            <div className="min-w-0">
              {conflict && conflict.subject_id !== effectiveSubject ? (
                <>
                  <div className="font-medium text-fg">Time clash with “{conflict.title}”</div>
                  <div className="mt-0.5 text-[12.5px] leading-relaxed text-muted">
                    {subjects.find((x) => x.id === conflict.subject_id)?.name ?? "Another subject"} is scheduled{" "}
                    <span className="tabular-nums text-fg">{slotShort(conflict.start_time, conflict.end_time)}</span>
                    {clashDate && <> on {fmtLong(clashDate)}</>}. Topics can't share a time slot on the same day — pick another time.
                  </div>
                </>
              ) : conflict ? (
                <>
                  <div className="font-medium text-fg">Overlaps “{conflict.title}”</div>
                  <div className="mt-0.5 text-[12.5px] text-muted">
                    It runs {fmtLong(conflict.start_date)} → {fmtLong(conflict.end_date)} in the same subject. Topics in one subject can't overlap — adjust the dates.
                  </div>
                </>
              ) : <div className="text-fg">{error}</div>}
            </div>
          </div>
  );

  const subj = subjects.find((s) => s.id === effectiveSubject);
  const description = topic
    ? <>Editing in <span className="font-medium text-fg">{subj?.name ?? "—"}</span></>
    : "Plan a block of study days in one subject.";

  return (
    <Modal
      open onClose={onClose} title={topic ? "Edit topic" : "New topic"} description={description}
      footer={
        <>
          {topic && (
            <Button variant="ghost" className="mr-auto -ml-2 !text-danger hover:!bg-[color-mix(in_srgb,var(--danger)_10%,transparent)]" onClick={remove} disabled={busy}>
              <Trash2 size={15} strokeWidth={1.75} />Delete
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={busy || (tried && !valid)}>{busy ? "Saving…" : topic ? "Save changes" : "Add topic"}</Button>
        </>
      }
    >
      <form className="space-y-5" noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
          <Field label="Subject">
            <Dropdown<number>
              value={effectiveSubject} onChange={setSubject} placeholder="No subjects yet"
              options={subjects.map((s) => ({ value: s.id, label: s.name, color: s.color }))}
            />
          </Field>
          <Field label="Title">
            <Input autoFocus={!topic} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Thermodynamics, ch. 4" maxLength={120}
              aria-invalid={!!titleError} className={cx(titleError && "!border-danger/60")} />
            {titleError && <FieldError>{titleError}</FieldError>}
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Start date">
            <DateSelect value={start} min={minStart} today={today} onChange={(v) => v && changeStart(v)}
              ariaLabel="Start date" invalid={!!startError} />
          </Field>
          <Field label="End date">
            <DateSelect value={end || null} min={start || minStart} today={today} rangeStart={start || null} onChange={(v) => v && setEnd(v)}
              placeholder="Pick end date" ariaLabel="End date" invalid={!!endError} />
          </Field>
        </div>
        {(startError || endError) && <FieldError className="-mt-2">{startError ?? endError}</FieldError>}

        <Field label="Study days" hint="tap a day to make it a rest day">
          <div className="grid grid-cols-7 gap-1">
            {WEEK_ORDER.map((w) => {
              const rest = skip.includes(w);
              return (
                <button
                  key={w} type="button" aria-pressed={!rest} title={rest ? `Study on ${WEEKDAY_SHORT[w]}` : `Rest on ${WEEKDAY_SHORT[w]}`}
                  onClick={() => toggleSkip(w)}
                  className={cx(
                    "h-8 rounded-lg text-[12px] font-medium transition",
                    rest
                      ? "border border-dashed border-line-strong text-subtle line-through decoration-subtle/60 hover:bg-hover"
                      : "border border-transparent bg-ink font-medium text-ink-fg hover:bg-ink-hover",
                  )}
                >{WEEKDAY_SHORT[w]}</button>
              );
            })}
          </div>
        </Field>

        <div className={cx("rounded-[10px] px-3.5 py-2.5 text-[13px]", rangeError ? "bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] ring-1 ring-inset ring-[color-mix(in_srgb,var(--danger)_22%,transparent)]" : "bg-sunken")}>
          {startError || endError || !end ? (
            <span className="text-subtle">{!end && !startError ? "Pick an end date to see how many study days this is." : "Pick a start and end date to see the plan."}</span>
          ) : rangeError ? (
            <span className="text-danger">{rangeError}</span>
          ) : (
            <>
              <div className="tabular-nums">
                <span className="font-medium text-fg">{plural(studyDays, "study day")}</span>
                <span className="text-muted"> · {fmtDay(firstStudy)} → {fmtDay(lastStudy)}</span>
                {skip.length > 0 && <span className="text-subtle"> · skips {weekdayList(skip)}</span>}
                {extras.length > 0 && <span className="text-subtle"> · {plural(extras.length, "shifted day")}</span>}
              </div>
              {(lastStudy !== end || firstStudy !== start) && (
                <div className="mt-0.5 text-[12px] text-subtle">
                  {firstStudy !== start && <>{fmtDay(start)} is a rest day, so study starts {fmtDay(firstStudy)}. </>}
                  {lastStudy !== end && <>{fmtDay(end)} is a rest day, so the last study day is {fmtDay(lastStudy)}.</>}
                </div>
              )}
            </>
          )}
        </div>

        {errorAt === "dates" && errorBox}

        <div>
          <div className="mb-1.5 flex items-baseline justify-between gap-2">
            <span className="text-[12.5px] font-medium text-muted">Time</span>
            {!hasDefault && subjDefault && <span className="text-[11.5px] text-subtle">Tip: give {subjDefault.name} a default time from its menu</span>}
          </div>
          {hasDefault && (
            <div className="mb-2.5">
              <Segmented value={mode} onChange={(v) => {
                setTimeMode(v);
                if (v === "custom" && !startTime) { setStartTime(subjDefault!.default_start ?? ""); setEndTime(subjDefault!.default_end ?? ""); }
              }} options={[
                { value: "default", label: <>Subject default <span className="tabular-nums text-subtle">{slotShort(subjDefault!.default_start, subjDefault!.default_end)}</span></> },
                { value: "custom", label: "Custom" },
              ]} />
            </div>
          )}
          {usesDefault ? (
            <p className="text-[12px] text-subtle">Follows {subjDefault!.name}'s default slot, and updates if you change it.</p>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Start" hint={hasDefault ? undefined : "optional"}>
                <TimeSelect value={startTime} onChange={(v) => {
                  // Keep the slot length when the start moves (default 1 hour for a fresh slot).
                  const len = startTime && endTime ? toMinutes(endTime) - toMinutes(startTime) : 60;
                  setStartTime(v ?? "");
                  if (v) { const e = toMinutes(v) + len; setEndTime(e < 1440 ? `${String(Math.floor(e / 60)).padStart(2, "0")}:${String(e % 60).padStart(2, "0")}` : ""); }
                  else setEndTime("");
                }} clearable={!hasDefault} ariaLabel="Start time" />
              </Field>
              <Field label="End" hint={hasDefault ? undefined : "optional"}>
                <TimeSelect value={endTime} onChange={(v) => setEndTime(v ?? "")} after={startTime || null} clearable ariaLabel="End time" invalid={!!timeError} />
              </Field>
            </div>
          )}
        </div>
        {timeError && <FieldError className="-mt-2">{timeError}</FieldError>}
        {errorAt === "time" && errorBox}

        <Field label="Default note" help="Shown as the day's goal when you haven't set a specific one.">
          <Textarea
            rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Solve 10 problems from the exercise set"
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } }}
          />
        </Field>

        {errorAt === "other" && errorBox}
        {/* lets Enter submit the form */}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function FieldError({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cx("mt-1.5 flex items-center gap-1.5 text-[12px] text-danger", className)}><CircleAlert size={13} strokeWidth={2} />{children}</p>;
}

export default TopicFormModal;
