import { memo } from "react";
import { Flag, Repeat } from "lucide-react";
import { addDays, parse, time12, weekday } from "../../shared/dates";
import { go } from "../App";
import { cx } from "../ui";
import { ROW_H, isWeekend, type EventMarker } from "./model";
import { WEEKDAY_SHORT, fmtLong, fmtMonthShort, tint } from "./format";

const WEEKEND_BG = "bg-[color-mix(in_srgb,var(--fg)_2.2%,transparent)]";
const TODAY_BG = "bg-[color-mix(in_srgb,var(--accent)_6%,transparent)]";

/** Full-width row backgrounds behind the columns: hairlines, weekend tint, today tint, month boundary. */
export const RowLayer = memo(function RowLayer({ rows, from, today, flash }: { rows: number[]; from: string; today: string; flash: string | null }) {
  return (
    <div className="pointer-events-none relative z-0" style={{ gridRow: 2, gridColumn: "1 / -1" }}>
      {rows.map((i) => {
        const d = addDays(from, i);
        return (
          <div
            key={d}
            className={cx(
              "absolute inset-x-0 border-b border-line transition-colors duration-700",
              isWeekend(weekday(d)) && WEEKEND_BG,
              d === today && TODAY_BG,
              d === flash && "!bg-[color-mix(in_srgb,var(--accent)_16%,transparent)]",
              d.endsWith("-01") && "border-t border-t-line-strong",
            )}
            style={{ top: i * ROW_H, height: ROW_H }}
          />
        );
      })}
    </div>
  );
});

/** Sticky left column: weekday + date number, plus event markers (deadlines, weekly items). */
export const DateGutter = memo(function DateGutter({ rows, from, today, events, narrow, rowCount }:
  { rows: number[]; from: string; today: string; events: Map<string, EventMarker[]>; narrow: boolean; rowCount: number }) {
  return (
    <div className="sticky left-0 z-[3] border-r border-line bg-app" style={{ gridRow: 2, gridColumn: 1, height: rowCount * ROW_H }}>
      {rows.map((i) => {
        const d = addDays(from, i);
        const wd = weekday(d);
        const isToday = d === today;
        const past = d < today;
        const monthStart = d.endsWith("-01");
        const evs = events.get(d);
        const max = 2;
        const shown = evs ? (evs.length > max ? evs.slice(0, max - 1) : evs) : [];
        const more = evs ? evs.length - shown.length : 0;
        return (
          <div
            key={d} title={fmtLong(d)}
            className={cx(
              "absolute inset-x-0 flex items-center border-b border-line",
              narrow ? "gap-1 pl-1.5 pr-1" : "gap-2 pl-2.5 pr-2",
              isWeekend(wd) && WEEKEND_BG,
              isToday && TODAY_BG,
              monthStart && "border-t border-t-line-strong",
            )}
            style={{ top: i * ROW_H, height: ROW_H }}
          >
            {isToday && <span className="absolute inset-y-2 left-0 w-[2px] rounded-r-full bg-accent" />}
            <div className="flex w-[30px] shrink-0 flex-col items-center gap-0.5">
              <span className={cx(
                "text-[10.5px] font-medium uppercase leading-none tracking-[.06em]",
                monthStart ? "font-semibold text-accent" : isToday ? "text-accent" : "text-subtle",
              )}>
                {monthStart ? fmtMonthShort(d) : WEEKDAY_SHORT[wd]}
              </span>
              <span className={cx(
                "grid h-6 min-w-6 place-items-center rounded-full px-1 text-[13px] font-semibold leading-none tabular-nums",
                isToday ? "bg-accent text-accent-fg shadow-[0_1px_2px_rgb(0_0_0/.25)]" : past ? "text-subtle" : "text-fg",
              )}>
                {parse(d).getUTCDate()}
              </span>
            </div>
            {evs && (
              <div className={cx("flex min-w-0 flex-1 flex-col gap-[3px]", narrow && "items-start", past && "opacity-60")}>
                {shown.map((m) => <EventPill key={`${m.event.id}-${m.date}`} m={m} compact={narrow} />)}
                {more > 0 && (
                  <button
                    type="button" onClick={() => go("deadlines")} title={evs.slice(shown.length).map((m) => m.event.title).join("\n")}
                    className="h-4 rounded px-1 text-left text-[10.5px] font-medium leading-4 text-subtle transition hover:bg-hover hover:text-fg"
                  >
                    +{more} more
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
});

function EventPill({ m, compact }: { m: EventMarker; compact: boolean }) {
  const { event, color } = m;
  const Icon = event.kind === "deadline" ? Flag : Repeat;
  const tip = `${event.kind === "deadline" ? "Deadline" : "Weekly"} · ${event.title}${event.time ? ` · ${time12(event.time)}` : ""}${event.prep_note ? `\nPrep: ${event.prep_note}` : ""}`;
  return (
    <button
      type="button" onClick={() => go("deadlines")} title={tip} aria-label={tip}
      className={cx(
        "flex h-[18px] min-w-0 max-w-full items-center gap-1 rounded-[5px] text-[11px] font-medium leading-none text-fg transition hover:brightness-110",
        compact ? "w-[18px] justify-center" : "px-1.5",
      )}
      style={{ background: tint(color, 16), boxShadow: `inset 0 0 0 1px ${tint(color, 22)}` }}
    >
      <Icon size={11} strokeWidth={2} className="shrink-0" style={{ color }} />
      {!compact && <span className="truncate">{event.title}</span>}
    </button>
  );
}
