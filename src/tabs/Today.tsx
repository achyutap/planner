import { Fragment, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowUpRight, CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, CircleCheck, Plus } from "lucide-react";
import type { DayEntryFields, ExtraItem, PrepItem, TaskItem, TodayResponse } from "../../shared/types";
import { addDays, diffDays, nowIn, toMinutes, weekday } from "../../shared/dates";
import { invalidate, mutate, useApi } from "../api";
import { go, useMe, useRoute } from "../App";
import { Button, Card, DatePopover, Empty, IconButton, SectionLabel, Spinner, cx, useToast } from "../ui";
import { DayProgress, ExtraRow, PrepRow, Resolution } from "../today/cards";
import { Timeline } from "../today/Timeline";
import { EntryEditor, EntryTarget } from "../today/EntryEditor";
import { QuickTaskForm, type QuickTarget } from "../components/QuickTaskForm";
import { WEEKDAYS, dayMonthLong, entryKey, fmtMinutes, isDate, relDay, relDayCap, shortDate, slotMinutes } from "../today/format";

/** Ticks every 30 s so "Now / Next" and the default date stay current. */
function useNow(tz: string) {
  const [now, setNow] = useState(() => nowIn(tz));
  useEffect(() => {
    setNow(nowIn(tz));
    const id = setInterval(() => setNow(nowIn(tz)), 30_000);
    return () => clearInterval(id);
  }, [tz]);
  return now;
}

export default function Today() {
  const { me } = useMe();
  const toast = useToast();
  const now = useNow(me.settings.tz);
  const { param } = useRoute();
  const date = isDate(param) ? param : now.date;
  const isToday = date === now.date;

  const { data, error, setData } = useApi<TodayResponse>(`/today?date=${date}`);
  const fresh = data && data.date === date ? data : undefined;
  const [pickBtn, setPickBtn] = useState<HTMLButtonElement | null>(null);
  const [pickOpen, setPickOpen] = useState(false);
  const [editing, setEditing] = useState<EntryTarget | null>(null);
  // Quick task form: open with no task = add one; with a task = edit it.
  const [quick, setQuick] = useState<{ task: QuickTarget | null } | null>(null);
  const canAddQuick = date >= now.date; // not on past days
  // Extras resolved while viewing this day stay visible (struck through) with an Undo.
  const [resolved, setResolved] = useState<{ date: string; map: Record<string, { item: ExtraItem; how: Resolution }> }>({ date, map: {} });
  const resolvedMap = resolved.date === date ? resolved.map : {};

  const setDate = (d: string) => go("today", d === now.date ? undefined : d);

  // ← / → move a day, T jumps back to today (ignored while typing or when a dialog is open).
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || t?.closest?.("input,textarea,select,[contenteditable],[role=dialog],[role=menu],[role=listbox]")) return;
      if (document.querySelector("[role=dialog]")) return;
      if (e.key === "ArrowLeft") setDate(addDays(date, -1));
      else if (e.key === "ArrowRight") setDate(addDays(date, 1));
      else if (e.key.toLowerCase() === "t" && !isToday) setDate(now.date);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  /* ── mutations (optimistic) ── */
  const fail = (e: unknown) => { toast((e as Error)?.message || "Something went wrong", "err"); invalidate(); };

  const updateEntry = (topic_id: number, d: string, fields: Partial<DayEntryFields>) => {
    const patch = <T extends TaskItem>(t: T): T =>
      t.topic_id === topic_id && t.date === d ? { ...t, entry: { ...t.entry, ...fields } } : t;
    setData((prev) => prev && { ...prev, tasks: prev.tasks.map(patch), extras: prev.extras.map(patch) });
    return mutate(`/entries/${topic_id}/${d}`, "PUT", fields).catch(fail);
  };

  const togglePrep = (p: PrepItem) => {
    const done = !p.done;
    setData((prev) => prev && {
      ...prev,
      prep: prev.prep.map((x) => (x.event_id === p.event_id && x.occurrence === p.occurrence ? { ...x, done } : x)),
    });
    mutate(`/events/${p.event_id}/check/${p.occurrence}`, "PUT", { done }).catch(fail);
  };

  const resolveExtra = (item: ExtraItem, how: Resolution) => {
    const k = entryKey(item.topic_id, item.date);
    setResolved({ date, map: { ...resolvedMap, [k]: { item, how } } });
    const body: Partial<DayEntryFields> = how === "done" ? { carry: "done" } : how === "dismissed" ? { carry: "dismissed" } : { status: "done" };
    mutate(`/entries/${item.topic_id}/${item.date}`, "PUT", body).catch((e) => {
      const { [k]: _, ...rest } = resolvedMap;
      setResolved({ date, map: rest });
      fail(e);
    });
  };

  const undoExtra = (item: ExtraItem) => {
    const k = entryKey(item.topic_id, item.date);
    const how = resolvedMap[k]?.how;
    const { [k]: _, ...rest } = resolvedMap;
    setResolved({ date, map: rest });
    const body: Partial<DayEntryFields> = how === "daydone" ? { status: item.entry.status, carry: "open" } : { carry: "open" };
    mutate(`/entries/${item.topic_id}/${item.date}`, "PUT", body).catch(fail);
  };

  /* ── derived ── */
  const tasks = fresh?.tasks ?? [];
  const prep = fresh?.prep ?? [];
  const total = tasks.length + prep.length;
  const doneCount = tasks.filter((t) => t.entry.status === "done").length + prep.filter((p) => p.done).length;
  const planned = tasks.reduce((n, t) => n + slotMinutes(t.start_time, t.end_time), 0);

  const { nextKey } = useMemo(() => {
    if (!isToday) return { nextKey: null };
    const open = tasks.filter((t) => t.entry.status !== "done" && t.entry.status !== "skipped" && t.start_time);
    const cur = open.find((t) => {
      const s = toMinutes(t.start_time!);
      const e = t.end_time ? toMinutes(t.end_time) : s + 60;
      return s <= now.minutes && now.minutes < (e > s ? e : e + 1440);
    });
    const nxt = open.filter((t) => t !== cur && toMinutes(t.start_time!) > now.minutes)
      .sort((a, b) => a.start_time!.localeCompare(b.start_time!))[0];
    return { nextKey: nxt ? entryKey(nxt.topic_id, nxt.date) : null };
  }, [tasks, isToday, now.minutes]);

  // Extras: open ones from the server + ones resolved here (kept visible), newest first.
  const extras = useMemo(() => {
    const all: { item: ExtraItem; how?: Resolution }[] = [];
    const seen = new Set<string>();
    for (const it of fresh?.extras ?? []) {
      const k = entryKey(it.topic_id, it.date);
      seen.add(k);
      all.push({ item: it, how: resolvedMap[k]?.how });
    }
    for (const [k, v] of Object.entries(resolvedMap)) if (!seen.has(k)) all.push(v);
    return all.sort((a, b) => b.item.date.localeCompare(a.item.date) || (a.item.start_time ?? "99").localeCompare(b.item.start_time ?? "99"));
  }, [fresh, resolvedMap]);
  // Carried-over work grouped by the day it came from, most recent day first.
  const carriedGroups = useMemo(() => {
    const m = new Map<string, typeof extras>();
    for (const x of extras) m.set(x.item.date, [...(m.get(x.item.date) ?? []), x]);
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [extras]);
  const nothing = tasks.length === 0 && prep.length === 0 && extras.length === 0;
  const extraOpen = extras.filter((x) => !x.how).length;
  const allDone = total > 0 && doneCount === total;

  const sameYear = date.slice(0, 4) === now.date.slice(0, 4);

  return (
    <div className="mx-auto max-w-[760px] px-5 py-8 md:px-10 md:py-12">
      {/* ── header ── */}
      <header className="mb-10 animate-rise">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-medium">
            <span className={isToday ? "text-accent" : "text-muted"}>{relDayCap(date, now.date)}</span>
            <span className="text-subtle">·</span>
            <span className="text-muted">{WEEKDAYS[weekday(date)]}</span>
            {!isToday && (
              <button onClick={() => setDate(now.date)} className="ml-1.5 rounded px-1 normal-case tracking-normal text-accent transition hover:bg-accent/10">
                Back to today
              </button>
            )}
          </div>
          <div className="flex shrink-0 items-center rounded-[10px] bg-surface shadow-card">
            <IconButton label="Previous day (←)" onClick={() => setDate(addDays(date, -1))} className="rounded-r-none">
              <ChevronLeft size={16} strokeWidth={1.6} />
            </IconButton>
            <button ref={setPickBtn} type="button" onClick={() => setPickOpen((o) => !o)} aria-label="Pick a date" title="Pick a date"
              className={cx("grid h-8 w-8 place-items-center text-muted transition hover:bg-hover hover:text-fg", pickOpen && "bg-hover text-fg")}>
              <CalendarDays size={15} strokeWidth={1.6} />
            </button>
            <DatePopover anchor={pickBtn} open={pickOpen} onClose={() => setPickOpen(false)} value={date} today={now.date} align="end" onPick={setDate} />
            <IconButton label="Next day (→)" onClick={() => setDate(addDays(date, 1))} className="rounded-l-none">
              <ChevronRight size={16} strokeWidth={1.6} />
            </IconButton>
          </div>
        </div>
        <h1 className="mt-3 font-display text-[44px] leading-[1.04] text-fg md:text-[48px]">
          {dayMonthLong(date)}{!sameYear && <span className="text-subtle"> {date.slice(0, 4)}</span>}
        </h1>
        <div className="mt-3 flex h-5 items-center gap-3">
          {fresh ? (
            total > 0 ? (
              <DayProgress done={doneCount} total={total}
                extra={planned > 0 && <span className="text-subtle">· {fmtMinutes(planned)} planned</span>} />
            ) : <span className="text-[13px] text-subtle">Nothing scheduled</span>
          ) : data ? <Spinner size={14} /> : null}
        </div>
      </header>

      {error && !data && (
        <Empty icon={<AlertTriangle size={20} strokeWidth={1.6} />} title="Couldn't load this day"
          action={<Button variant="secondary" onClick={() => invalidate()}>Try again</Button>}>{error.message}</Empty>
      )}
      {!data && !error && <Skeleton />}

      {fresh && nothing && (
        <Card className="animate-rise p-0">
          <Empty icon={<CalendarPlus size={20} strokeWidth={1.6} />} title={isToday ? "Nothing planned for today" : "Nothing planned for this day"}
            action={<div className="flex flex-wrap justify-center gap-2">
              {canAddQuick && <Button onClick={() => setQuick({ task: null })}><Plus size={15} strokeWidth={1.75} />Quick task</Button>}
              <Button variant="secondary" onClick={() => go("calendar", date)}><CalendarDays size={15} strokeWidth={1.6} />Open calendar</Button>
            </div>}>
            No study, prep or carried-over work. Plan topics on the calendar and they'll show up here.
          </Empty>
        </Card>
      )}

      {fresh && !nothing && (
        <div>
          <SectionLabel count={tasks.length || undefined}
            action={
              <span className="flex items-center gap-1">
                {canAddQuick && (
                  <button onClick={() => setQuick({ task: null })}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] font-medium text-accent transition hover:bg-accent/10">
                    <Plus size={13} strokeWidth={2} />Quick task
                  </button>
                )}
                <button onClick={() => go("calendar", date)}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] text-subtle transition hover:bg-hover hover:text-fg">
                  Open in calendar<ArrowUpRight size={13} strokeWidth={1.6} />
                </button>
              </span>
            }>
            {isToday ? "Today's tasks" : `Tasks for ${relDay(date, now.date) === "tomorrow" || relDay(date, now.date) === "yesterday" ? relDay(date, now.date) : dayMonthLong(date)}`}
          </SectionLabel>
          {tasks.length === 0 ? (
            <Card className="flex animate-rise flex-wrap items-center justify-between gap-2 px-5 py-4" style={{ animationDelay: "40ms" }}>
              <span className="text-[13px] text-muted">No study planned {isToday ? "today" : "this day"}.</span>
              <Button size="sm" variant="ghost" onClick={() => go("calendar", date)}>Plan on calendar</Button>
            </Card>
          ) : (
            <div className="animate-rise" style={{ animationDelay: "40ms" }}>
              <Timeline tasks={tasks} nowMin={isToday ? now.minutes : null} progress={isToday ? now.minutes : date < now.date ? 1e6 : -1} nextKey={nextKey}
                onUpdate={(t, f) => updateEntry(t.topic_id, t.date, f)}
                onOpen={(t) => t.quick_id
                  ? setQuick({ task: { id: t.quick_id, date: t.date, title: t.topic_title, start_time: t.start_time!, end_time: t.end_time!, note: t.text } })
                  : setEditing({ topic_id: t.topic_id, date: t.date, entry: t.entry })} />
            </div>
          )}

          {carriedGroups.map(([from, group], gi) => (
            <Fragment key={from}>
              <SectionLabel count={group.filter((x) => !x.how).length || undefined}>
                Carried from {diffDays(date, from) === 1 ? "yesterday" : shortDate(from)}
              </SectionLabel>
              {gi === 0 && (
                <p className="-mt-1 mb-3 px-0.5 text-[12.5px] text-subtle">
                  Unfinished work from earlier days. Clearing it doesn't change a topic's schedule.
                </p>
              )}
              <div className="animate-rise space-y-2.5" style={{ animationDelay: "80ms" }}>
                {group.map(({ item, how }) => (
                  <ExtraRow key={entryKey(item.topic_id, item.date)} item={item} resolved={how}
                    onDone={() => resolveExtra(item, "done")}
                    onDismiss={() => resolveExtra(item, "dismissed")}
                    onDayDone={() => resolveExtra(item, "daydone")}
                    onUndo={() => undoExtra(item)}
                    onOpen={() => setEditing({ topic_id: item.topic_id, date: item.date, entry: item.entry })} />
                ))}
              </div>
            </Fragment>
          ))}

          {([["deadline", "Deadlines"], ["weekly", "Weekly tasks"]] as const).map(([kind, title]) => {
            const list = prep.filter((p) => p.kind === kind);
            if (!list.length) return null;
            return (
              <Fragment key={kind}>
                <SectionLabel count={list.filter((p) => !p.done).length || undefined}>{title}</SectionLabel>
                <div className="animate-rise space-y-2.5" style={{ animationDelay: "120ms" }}>
                  {list.map((p) => <PrepRow key={`${p.event_id}|${p.occurrence}`} item={p} onToggle={() => togglePrep(p)} />)}
                </div>
              </Fragment>
            );
          })}

          {allDone && (
            <div className="mt-8 flex items-center justify-center gap-2 text-[13px] text-muted">
              <CircleCheck size={15} strokeWidth={1.6} className="text-success" />
              Everything for {isToday ? "today" : "this day"} is done.
            </div>
          )}
        </div>
      )}

      <EntryEditor target={editing} onClose={() => setEditing(null)} />
      <QuickTaskForm open={!!quick} task={quick?.task} date={date} onClose={() => setQuick(null)} />
    </div>
  );
}

function Skeleton() {
  return (
    <div aria-busy className="animate-pulse">
      <div className="mb-3 h-3 w-16 rounded bg-active" />
      <Card className="divide-y divide-line p-0">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex gap-3 px-5 py-4">
            <div className="h-5 w-5 rounded-full bg-active" />
            <div className="flex-1 space-y-2">
              <div className={cx("h-3.5 rounded bg-active", i === 1 ? "w-1/2" : "w-2/3")} />
              <div className="h-3 w-1/3 rounded bg-active/70" />
            </div>
          </div>
        ))}
      </Card>
    </div>
  );
}
