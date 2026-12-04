import { useEffect, useMemo, useState } from "react";
import { addDays, parse, weekday } from "../../shared/dates";
import { cx } from "../ui";
import { shortDate } from "../today/format";

export type DayAgg = { total: number; done: number; partial: number; skipped: number; score: number };

const useWeeks = () => {
  const q = "(min-width: 640px)";
  const [wide, setWide] = useState(() => matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q); const h = () => setWide(m.matches); m.addEventListener("change", h); return () => m.removeEventListener("change", h); }, []);
  return wide ? 26 : 16;
};
/** Accent intensity per level (share of the day's study tasks done). Level 0 = planned, nothing done. */
const LEVELS = [16, 34, 55, 77, 100];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const level = (a: DayAgg) => {
  const f = a.score / a.total;
  return f <= 0 ? 0 : f < 0.34 ? 1 : f < 0.67 ? 2 : f < 1 ? 3 : 4;
};
const fill = (l: number) => `color-mix(in srgb, var(--accent) ${LEVELS[l]}%, var(--active))`;

function describe(d: string, a: DayAgg | undefined, today: string) {
  if (d > today) return { date: shortDate(d), text: "Upcoming" };
  if (!a || !a.total) return { date: shortDate(d), text: "Nothing planned" };
  const extra = [a.partial && `${a.partial} partial`, a.skipped && `${a.skipped} skipped`].filter(Boolean).join(", ");
  return { date: shortDate(d), text: `${a.done} of ${a.total} done${extra ? ` (${extra})` : ""}` };
}

/** Last 26 weeks, Monday-first rows; intensity = share of that day's study tasks done. */
export function Heatmap({ days, today }: { days: Map<string, DayAgg>; today: string }) {
  const [focus, setFocus] = useState<string | null>(null);
  const WEEKS = useWeeks();
  const weeks = useMemo(() => {
    const thisMonday = addDays(today, -((weekday(today) + 6) % 7));
    const start = addDays(thisMonday, -7 * (WEEKS - 1));
    return Array.from({ length: WEEKS }, (_, w) => Array.from({ length: 7 }, (_, i) => addDays(start, w * 7 + i)));
  }, [today, WEEKS]);

  const shown = focus ?? today;
  const info = describe(shown, days.get(shown), today);
  return (
    <div>
      <div className="flex gap-2">
        <div className="grid shrink-0 grid-rows-[14px_repeat(7,minmax(0,1fr))] gap-[3px] text-[10px] leading-none text-subtle">
          <span />
          {["Mon", "", "Wed", "", "Fri", "", "Sun"].map((l, i) => <span key={i} className="flex items-center">{l}</span>)}
        </div>
        <div className="grid min-w-0 flex-1 gap-[3px]" style={{ gridTemplateColumns: `repeat(${WEEKS}, minmax(0, 1fr))` }}
          onMouseLeave={() => setFocus(null)}>
          {weeks.map((wk, w) => {
            const first = wk.find((d) => d.endsWith("-01"));
            return (
              <div key={w} className="grid min-w-0 grid-rows-[14px_repeat(7,minmax(0,1fr))] gap-[3px]">
                <span className="relative">
                  {first && <span className="absolute left-0 top-0 whitespace-nowrap text-[10px] leading-none text-subtle">{MONTHS[parse(first).getUTCMonth()]}</span>}
                </span>
                {wk.map((d) => {
                  const a = days.get(d);
                  const future = d > today;
                  const has = !!a && a.total > 0 && !future;
                  const label = describe(d, a, today);
                  return (
                    <button key={d} type="button" aria-label={`${label.date}: ${label.text}`}
                      onMouseEnter={() => setFocus(d)} onFocus={() => setFocus(d)} onClick={() => setFocus(d)}
                      className={cx("block aspect-square w-full min-w-0 rounded-[3px] p-0 outline-none transition-shadow",
                        future ? "border border-dashed border-line" : !has && "bg-active",
                        shown === d && "ring-[1.5px] ring-fg/70 ring-offset-1 ring-offset-surface",
                        d === today && shown !== d && "ring-1 ring-accent/70 ring-offset-1 ring-offset-surface")}
                      style={has ? { background: fill(level(a!)) } : undefined} />
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[12px] text-subtle">
        <span className="tabular-nums">
          <span className="font-medium text-fg">{info.date}</span>
          <span className="mx-1.5 text-line-strong">·</span>{info.text}
        </span>
        <span className="flex items-center gap-1">
          <span className="mr-0.5 inline-block h-2.5 w-2.5 rounded-[3px] bg-active" />
          <span className="mr-3">No study</span>
          <span className="mr-0.5">Less</span>
          {LEVELS.map((_, l) => <span key={l} className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: fill(l) }} />)}
          <span className="ml-0.5">More</span>
        </span>
      </div>
    </div>
  );
}
