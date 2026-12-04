import { useMemo, useState } from "react";
import {
  AlertTriangle, Archive, ArchiveRestore, ChevronLeft, ChevronRight, Layers, MoreHorizontal, NotebookPen, Pencil, Plus, Search,
  SearchX, Trash2, X,
} from "lucide-react";
import type { DayEntry, Subject, Topic } from "../../shared/types";
import { addDays, nowIn, time12 } from "../../shared/dates";
import { mutate, useApi } from "../api";
import { go, useMe, useRoute } from "../App";
import {
  Badge, Button, Card, Empty, IconButton, Input, Menu, PageHeader, SectionLabel, Spinner, SubjectTag, cx, useConfirm, useToast,
} from "../ui";
import { TopicFormModal } from "../components/TopicForm";
import { DayEntryModal } from "../components/DayEntryModal";
import { SubjectForm } from "../subjects/SubjectForm";
import { TopicCard } from "../subjects/TopicCard";
import { EntryMap, TopicStat, entryMap, pct, topicStat } from "../progress/stats";
import { fmtMinutes, plural, shortDate } from "../today/format";
import { StatusLabel, dayState } from "../today/status";

type DayTarget = { topic: Topic; subject: Subject; date: string; entry?: DayEntry };
type TopicTarget = { topic?: Topic; subjectId?: number; startDate?: string };

const PAGE = "mx-auto max-w-[760px] px-4 py-6 md:px-8 md:py-10";

export default function Subjects() {
  const { me } = useMe();
  const today = nowIn(me.settings.tz).date;
  const { param } = useRoute();
  const selectedId = param ? Number(param) : null;

  const subjects = useApi<Subject[]>("/subjects");
  const topics = useApi<Topic[]>("/topics");
  const span = useMemo(() => {
    const ts = topics.data;
    if (!ts) return null;
    if (!ts.length) return { from: today, to: today };
    let from = today, to = today;
    for (const t of ts) { if (t.start_date < from) from = t.start_date; if (t.end_date > to) to = t.end_date; }
    return { from, to };
  }, [topics.data, today]);
  const entries = useApi<DayEntry[]>(span ? `/entries?from=${span.from}&to=${span.to}` : null);

  const [q, setQ] = useState("");
  const [subjectForm, setSubjectForm] = useState<{ subject?: Subject } | null>(null);
  const [topicForm, setTopicForm] = useState<TopicTarget | null>(null);
  const [day, setDay] = useState<DayTarget | null>(null);

  const em = useMemo(() => entryMap(entries.data ?? []), [entries.data]);
  const stats = useMemo(() => {
    const by = new Map<number, TopicStat[]>();
    for (const t of topics.data ?? []) {
      const arr = by.get(t.subject_id) ?? [];
      arr.push(topicStat(t, em, today));
      by.set(t.subject_id, arr);
    }
    for (const arr of by.values()) arr.sort((a, b) => a.topic.start_date.localeCompare(b.topic.start_date));
    return by;
  }, [topics.data, em, today]);

  const all = subjects.data ?? [];
  const selected = selectedId != null ? all.find((s) => s.id === selectedId) : undefined;
  const loading = !subjects.data && !subjects.error;

  return (
    <div className={PAGE}>
      {subjects.data && selected ? (
        <SubjectDetail subject={selected} stats={stats.get(selected.id) ?? []} entries={em} today={today}
          onEdit={() => setSubjectForm({ subject: selected })}
          onAddTopic={() => {
            const ts = stats.get(selected.id) ?? [];
            const lastEnd = ts.length ? ts[ts.length - 1].topic.end_date : null;
            setTopicForm({ subjectId: selected.id, startDate: lastEnd && lastEnd >= today ? addDays(lastEnd, 1) : today });
          }}
          onEditTopic={(topic) => setTopicForm({ topic })}
          onOpenDay={(topic, date, entry) => setDay({ topic, subject: selected, date, entry })} />
      ) : (
        <>
          <PageHeader title="Subjects" description="Each subject is a column on the calendar, split into topics."
            actions={<Button onClick={() => setSubjectForm({})}><Plus size={16} strokeWidth={1.75} />New subject</Button>} />

          <div className="relative mb-6">
            <Search size={15} strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search goals and notes" className="pl-9 pr-9"
              onKeyDown={(e) => e.key === "Escape" && setQ("")} />
            {q && (
              <IconButton label="Clear search" size="sm" onClick={() => setQ("")} className="absolute right-1.5 top-1/2 -translate-y-1/2">
                <X size={14} strokeWidth={1.75} />
              </IconButton>
            )}
          </div>

          {loading && <div className="grid h-40 place-items-center"><Spinner /></div>}
          {subjects.error && <Empty icon={<AlertTriangle size={20} strokeWidth={1.75} />} title="Couldn't load subjects">{subjects.error.message}</Empty>}
          {subjects.data && (q.trim() ? (
            <SearchResults q={q.trim()} subjects={all} topics={topics.data ?? []} entries={entries.data ?? []}
              loading={!entries.data} today={today} onOpen={setDay} />
          ) : selectedId != null ? (
            <Empty icon={<Layers size={20} strokeWidth={1.75} />} title="Subject not found"
              action={<Button variant="secondary" onClick={() => go("subjects")}>All subjects</Button>}>It may have been deleted.</Empty>
          ) : (
            <SubjectList subjects={all} stats={stats} today={today} onAdd={() => setSubjectForm({})} />
          ))}
        </>
      )}

      <SubjectForm open={!!subjectForm} onClose={() => setSubjectForm(null)} subject={subjectForm?.subject}
        usedColors={all.map((s) => s.color)} onCreated={(s) => go("subjects", String(s.id))} />
      {topicForm && (
        <TopicFormModal open onClose={() => setTopicForm(null)} topic={topicForm.topic}
          subjectId={topicForm.subjectId} startDate={topicForm.startDate} />
      )}
      {day && <DayEntryModal open onClose={() => setDay(null)} topic={day.topic} subject={day.subject} date={day.date} entry={day.entry} />}
    </div>
  );
}

/* ───────────────────────── list ───────────────────────── */

function SubjectList({ subjects, stats, today, onAdd }: {
  subjects: Subject[]; stats: Map<number, TopicStat[]>; today: string; onAdd: () => void;
}) {
  const [showArchived, setShowArchived] = useState(false);
  const active = subjects.filter((s) => !s.archived);
  const archived = subjects.filter((s) => s.archived);
  return (
    <>
      {active.length === 0 ? (
        <Card className="p-0">
          <Empty icon={<Layers size={20} strokeWidth={1.75} />} title="No subjects yet"
            action={<Button onClick={onAdd}><Plus size={16} strokeWidth={1.75} />Add a subject</Button>}>
            Add a subject, then split it into topics with a few study days each.
          </Empty>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {active.map((s) => <SubjectCard key={s.id} subject={s} stats={stats.get(s.id) ?? []} today={today} />)}
        </div>
      )}
      {archived.length > 0 && (
        <div className="mt-8">
          <button onClick={() => setShowArchived((v) => !v)}
            className="-ml-1 inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[12px] font-medium uppercase tracking-[.06em] text-subtle transition hover:text-fg">
            <ChevronRight size={14} strokeWidth={1.75} className={cx("transition", showArchived && "rotate-90")} />
            Archived <span className="rounded-md bg-active px-1.5 py-px text-[11px] tracking-normal text-muted">{archived.length}</span>
          </button>
          {showArchived && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {archived.map((s) => <SubjectCard key={s.id} subject={s} stats={stats.get(s.id) ?? []} today={today} />)}
            </div>
          )}
        </div>
      )}
    </>
  );
}

function SubjectCard({ subject, stats, today }: { subject: Subject; stats: TopicStat[]; today: string }) {
  const current = stats.find((s) => s.phase === "current");
  const next = stats.find((s) => s.phase === "upcoming");
  const elapsed = stats.reduce((n, s) => n + s.elapsed, 0);
  const score = stats.reduce((n, s) => n + s.score, 0);
  const total = stats.reduce((n, s) => n + s.dates.length, 0);
  const dayIdx = current ? current.dates.filter((d) => d <= today).length : 0;
  return (
    <button onClick={() => go("subjects", String(subject.id))}
      className={cx("group relative overflow-hidden rounded-xl border border-line bg-surface p-4 text-left shadow-[0_1px_2px_rgb(0_0_0/.04)] transition hover:border-line-strong hover:shadow-[0_6px_20px_-8px_rgb(0_0_0/.35)]",
        subject.archived && "opacity-70")}>
      {/* soft color wash in the corner */}
      <span aria-hidden className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full opacity-[.10] blur-2xl transition group-hover:opacity-[.16]" style={{ background: subject.color }} />
      <div className="relative flex items-center gap-3">
        <SubjectIcon name={subject.name} color={subject.color} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-semibold tracking-tight">{subject.name}</div>
          <div className="mt-0.5 text-[12px] text-subtle">
            {plural(stats.length, "topic")}
            {elapsed > 0 && <> · <span className="tabular-nums">{pct(score, elapsed)}%</span> on track</>}
          </div>
        </div>
        <ChevronRight size={15} strokeWidth={1.75} className="shrink-0 text-subtle transition group-hover:translate-x-0.5 group-hover:text-muted" />
      </div>
      <div className="mt-3 h-1 overflow-hidden rounded-full bg-active">
        <div className="relative h-full">
          <div className="absolute inset-y-0 left-0 rounded-full bg-line-strong" style={{ width: `${total ? (elapsed / total) * 100 : 0}%` }} />
          <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${total ? (score / total) * 100 : 0}%`, background: subject.color }} />
        </div>
      </div>
      <div className="mt-3 truncate text-[13px]">
        {current ? (
          <><span className="text-subtle">Now:</span> <span className="font-medium text-fg">{current.topic.title}</span>
            <span className="text-subtle tabular-nums"> · Day {dayIdx}/{current.dates.length}</span></>
        ) : next ? (
          <><span className="text-subtle">Next:</span> <span className="text-muted">{next.topic.title}</span>
            <span className="text-subtle"> · {shortDate(next.topic.start_date)}</span></>
        ) : <span className="text-subtle">No active topic</span>}
      </div>
    </button>
  );
}

/** Rounded tile with the subject's initial, tinted with its color (like project icons in Linear/Notion). */
export function SubjectIcon({ name, color, size = 34 }: { name: string; color: string; size?: number }) {
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-[10px] font-semibold"
      style={{
        width: size, height: size, fontSize: size * 0.42,
        background: `color-mix(in srgb, ${color} 16%, transparent)`,
        color: `color-mix(in srgb, ${color} 80%, var(--fg))`,
        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 22%, transparent)`,
      }}
    >
      {name.trim().slice(0, 1).toUpperCase() || "?"}
    </span>
  );
}

/* ───────────────────────── detail ───────────────────────── */

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <div className="text-[12px] text-subtle">{label}</div>
      <div className="mt-0.5 truncate text-[17px] font-semibold tracking-tight tabular-nums">{value}</div>
    </div>
  );
}

function SubjectDetail({ subject, stats, entries, today, onEdit, onAddTopic, onEditTopic, onOpenDay }: {
  subject: Subject; stats: TopicStat[]; entries: EntryMap; today: string;
  onEdit: () => void; onAddTopic: () => void; onEditTopic: (t: Topic) => void;
  onOpenDay: (t: Topic, date: string, entry: DayEntry) => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [menuAnchor, setMenuAnchor] = useState<HTMLDivElement | null>(null);
  const [menu, setMenu] = useState(false);
  const done = stats.reduce((n, s) => n + s.done, 0);
  const total = stats.reduce((n, s) => n + s.dates.length, 0);
  const elapsed = stats.reduce((n, s) => n + s.elapsed, 0);
  const score = stats.reduce((n, s) => n + s.score, 0);
  const minutes = stats.reduce((n, s) => n + s.minutes, 0);

  const archive = async () => {
    try {
      await mutate(`/subjects/${subject.id}`, "PATCH", { archived: !subject.archived });
      toast(subject.archived ? "Subject restored" : "Archived and hidden from the calendar");
    } catch (e) { toast((e as Error).message, "err"); }
  };
  const remove = async () => {
    const ok = await confirm({
      title: `Delete ${subject.name}?`, danger: true, confirm: "Delete subject",
      body: <>This removes the subject, its {plural(stats.length, "topic")} and every journal note in them. It can't be undone.
        {!subject.archived && " To just hide it, archive it instead."}</>,
    });
    if (!ok) return;
    try { await mutate(`/subjects/${subject.id}`, "DELETE"); toast("Subject deleted"); go("subjects"); }
    catch (e) { toast((e as Error).message, "err"); }
  };

  return (
    <>
      <button onClick={() => go("subjects")}
        className="-ml-1.5 mb-4 inline-flex h-7 items-center gap-1 rounded-md pl-1 pr-2 text-[13px] text-muted transition hover:bg-hover hover:text-fg">
        <ChevronLeft size={16} strokeWidth={1.75} />Subjects
      </button>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <SubjectIcon name={subject.name} color={subject.color} size={44} />
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h1 className="truncate text-[22px] font-semibold tracking-tight">{subject.name}</h1>
              {subject.archived && <Badge>Archived</Badge>}
            </div>
            <p className="mt-0.5 text-[13px] text-muted">{plural(stats.length, "topic")}{total > 0 && <> · {plural(total, "study day")}</>}
              {subject.default_start && <> · <span className="tabular-nums">default {time12(subject.default_start)}–{time12(subject.default_end)}</span></>}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={onEdit}><Pencil size={14} strokeWidth={1.75} />Edit</Button>
          <Button onClick={onAddTopic}><Plus size={16} strokeWidth={1.75} />Add topic</Button>
          <div ref={setMenuAnchor}>
            <IconButton label="More" onClick={() => setMenu((m) => !m)} active={menu}><MoreHorizontal size={16} strokeWidth={1.75} /></IconButton>
          </div>
          <Menu anchor={menuAnchor} open={menu} onClose={() => setMenu(false)} align="end" items={[
            subject.archived
              ? { label: "Unarchive", icon: <ArchiveRestore size={15} strokeWidth={1.75} />, onSelect: archive }
              : { label: "Archive", icon: <Archive size={15} strokeWidth={1.75} />, onSelect: archive },
            "divider",
            { label: "Delete subject", icon: <Trash2 size={15} strokeWidth={1.75} />, danger: true, onSelect: remove },
          ]} />
        </div>
      </header>

      {total > 0 && (
        <Card className="mb-2 grid grid-cols-3 divide-x divide-line p-0">
          <Stat label="Days done" value={`${done}/${total}`} />
          <Stat label="On track" value={elapsed ? `${pct(score, elapsed)}%` : "—"} />
          <Stat label="Time logged" value={minutes ? fmtMinutes(minutes) : "—"} />
        </Card>
      )}

      <SectionLabel count={stats.length || undefined}>Topics</SectionLabel>
      {stats.length === 0 ? (
        <Card className="p-0">
          <Empty icon={<NotebookPen size={20} strokeWidth={1.75} />} title="No topics yet"
            action={<Button onClick={onAddTopic}><Plus size={16} strokeWidth={1.75} />Add topic</Button>}>
            Break {subject.name} into topics, e.g. "Normalization, 4 days, 6–8 PM".
          </Empty>
        </Card>
      ) : (
        <div className="space-y-3">
          {stats.map((s, i) => (
            <TopicCard key={s.topic.id} stat={s} subject={subject} entries={entries} today={today} last={i === stats.length - 1}
              onEdit={() => onEditTopic(s.topic)} onOpenDay={(d, e) => onOpenDay(s.topic, d, e)} />
          ))}
        </div>
      )}
    </>
  );
}

/* ───────────────────────── search ───────────────────────── */

function Highlight({ text, q }: { text: string; q: string }) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return <>{text}</>;
  const start = Math.max(0, i - 60);
  return (
    <>
      {start > 0 && "…"}{text.slice(start, i)}
      <mark className="rounded-[3px] bg-accent/20 px-0.5 text-fg">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length, i + q.length + 160)}{i + q.length + 160 < text.length && "…"}
    </>
  );
}

function SearchResults({ q, subjects, topics, entries, loading, today, onOpen }: {
  q: string; subjects: Subject[]; topics: Topic[]; entries: DayEntry[]; loading: boolean; today: string; onOpen: (t: DayTarget) => void;
}) {
  const results = useMemo(() => {
    const needle = q.toLowerCase();
    const tMap = new Map(topics.map((t) => [t.id, t]));
    const sMap = new Map(subjects.map((s) => [s.id, s]));
    return entries
      .filter((e) => e.notes.toLowerCase().includes(needle) || e.goal.toLowerCase().includes(needle))
      .map((e) => {
        const topic = tMap.get(e.topic_id);
        const subject = topic && sMap.get(topic.subject_id);
        return topic && subject ? { e, topic, subject } : null;
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
      .sort((a, b) => b.e.date.localeCompare(a.e.date));
  }, [q, subjects, topics, entries]);

  if (loading) return <div className="grid h-40 place-items-center"><Spinner /></div>;
  return (
    <>
      <SectionLabel count={results.length}>Results</SectionLabel>
      {results.length === 0 ? (
        <Card className="p-0">
          <Empty icon={<SearchX size={20} strokeWidth={1.75} />} title={`No matches for "${q}"`}>
            Search looks through the goals and notes of every study day.
          </Empty>
        </Card>
      ) : (
        <Card className="divide-y divide-line overflow-hidden p-0">
          {results.map(({ e, topic, subject }) => (
            <button key={`${e.topic_id}|${e.date}`} onClick={() => onOpen({ topic, subject, date: e.date, entry: e })}
              className="block w-full px-4 py-3 text-left transition hover:bg-hover">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
                <SubjectTag name={subject.name} color={subject.color} />
                <span className="text-line-strong">·</span>
                <span className="font-medium text-fg">{topic.title}</span>
                <span className="text-line-strong">·</span>
                <span className="text-subtle">{shortDate(e.date)}</span>
                <StatusLabel state={dayState(e.status, e.date, today)} className="ml-auto" />
              </div>
              {e.goal && <div className="mt-1.5 text-[13px] text-fg"><Highlight text={e.goal} q={q} /></div>}
              {e.notes && (
                <div className="mt-1 flex gap-1.5 text-[13px] text-muted">
                  <NotebookPen size={13} strokeWidth={1.75} className="mt-[3px] shrink-0 text-subtle" />
                  <span className="whitespace-pre-wrap"><Highlight text={e.notes} q={q} /></span>
                </div>
              )}
            </button>
          ))}
        </Card>
      )}
    </>
  );
}
