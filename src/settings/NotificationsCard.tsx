import { useEffect, useMemo, useState } from "react";
import { Bell, BellOff, Plus, RotateCw, Send, X } from "lucide-react";
import type { NotifyToggles, Settings } from "../../shared/types";
import { nowIn, time12 } from "../../shared/dates";
import { Button, Card, IconButton, Select, Spinner, Toggle, cx, useToast, TimeSelect } from "../ui";
import { PushState, getPushState, isIOS, sendTest, subscribe, syncSubscription, unsubscribe } from "../push";
import { NumberInput, SettingRow } from "./Row";

type Save = (p: Partial<Settings>) => Promise<void>;

const STATE: Record<PushState, { dot: string; title: string; body: string }> = {
  on: { dot: "bg-success", title: "On for this device", body: "This browser will receive reminders, even when the app is closed." },
  off: { dot: "bg-warning", title: "Off on this device", body: "Turn on reminders here. Do this once on each device you use." },
  denied: { dot: "bg-danger", title: "Blocked by the browser", body: "Allow notifications for this site in the browser's site settings (the lock icon in the address bar), then check again." },
  "needs-install": { dot: "bg-warning", title: "Install the app first", body: "On iPhone or iPad (iOS 16.4+), tap Share, then Add to Home Screen. Open the app from its icon and come back here." },
  unsupported: { dot: "bg-subtle", title: "Not supported in this browser", body: "Try Chrome on Android, or the installed Home Screen app on iPhone." },
};

/** This device's push status + the notification type toggles. */
/** `app`: inside the Android app, which rings its own alarms (web push doesn't work there), so no device block. */
export function NotificationsCard({ s, save, app }: { s: Settings; save: Save; app?: boolean }) {
  const toast = useToast();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = () => getPushState().then(setState).catch(() => setState("unsupported"));
  useEffect(() => { refresh(); syncSubscription(); }, []);

  const enable = async () => {
    setBusy(true);
    try { await subscribe(); toast("Notifications on for this device"); }
    catch (e) { toast((e as Error).message, "err"); }
    finally { setBusy(false); refresh(); }
  };
  const disable = async () => {
    setBusy(true);
    try { await unsubscribe(); toast("Notifications off for this device"); }
    finally { setBusy(false); refresh(); }
  };
  const test = async () => {
    setBusy(true);
    try {
      const n = await sendTest();
      toast(n ? `Test sent to ${n} device${n === 1 ? "" : "s"}` : "No devices are subscribed yet", n ? "ok" : "err");
    } catch (e) { toast((e as Error).message, "err"); }
    finally { setBusy(false); }
  };

  const setNotify = (k: keyof NotifyToggles, v: boolean) => save({ notify: { ...s.notify, [k]: v } });
  const off = !s.notify.master;
  const meta = state ? STATE[state] : null;

  const types: { k: keyof NotifyToggles; label: string; desc: string }[] = [
    { k: "digest", label: "Daily task list", desc: "Everything planned for the day, at the times you choose below." },
    { k: "preTask", label: "Before a task starts", desc: "A short heads-up before each study slot." },
    { k: "nag", label: "Nudge if not started", desc: "A reminder after a slot begins if you haven't tapped Start or Done." },
    { k: "checkin", label: "Check-in when a slot ends", desc: "Mark the task Done or Partial straight from the notification." },
    { k: "events", label: "Deadlines and weekly items", desc: "Prep reminders, like writing the lab record the day before." },
  ];

  return (
    <Card className="divide-y divide-line p-0">
      {/* this device */}
      {!app && <div className="px-5 py-4" data-tour="reminders">
        {!meta ? <div className="flex h-10 items-center"><Spinner size={16} /></div> : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  {state === "on" && <span className="absolute inset-0 animate-ping rounded-full bg-success/50 [animation-duration:2.4s]" />}
                  <span className={cx("relative h-2 w-2 rounded-full", meta.dot)} />
                </span>
                <span className="text-[13.5px] font-medium">{meta.title}</span>
              </div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{meta.body}</p>
              {state === "on" && isIOS() && <p className="mt-1 text-[12px] text-subtle">iOS only shows notifications for the Home Screen app.</p>}
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              {state === "off" && <Button disabled={busy} onClick={enable}><Bell size={15} strokeWidth={1.75} />Enable on this device</Button>}
              {state === "on" && <Button variant="secondary" disabled={busy} onClick={test}><Send size={14} strokeWidth={1.75} />Send test</Button>}
              {state === "on" && <Button variant="ghost" disabled={busy} onClick={disable}><BellOff size={15} strokeWidth={1.75} />Turn off here</Button>}
              {state === "denied" && <Button variant="secondary" onClick={refresh}><RotateCw size={14} strokeWidth={1.75} />Check again</Button>}
            </div>
          </div>
        )}
      </div>}

      <div className="px-5 py-4">
        <Toggle checked={s.notify.master} onChange={(v) => setNotify("master", v)}
          label="All notifications" description="Master switch for every device you've enabled." />
      </div>

      {types.map((t) => (
        <div key={t.k} className="px-5 py-4">
          <Toggle checked={s.notify[t.k]} disabled={off} onChange={(v) => setNotify(t.k, v)} label={t.label} description={t.desc} />
        </div>
      ))}
    </Card>
  );
}

/* ───────────────────────── schedule ───────────────────────── */

const COMMON_TZ = [
  "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "Asia/Shanghai", "Asia/Karachi", "Asia/Dhaka", "Asia/Kathmandu",
  "Europe/London", "Europe/Berlin", "Europe/Paris", "Africa/Lagos", "Africa/Nairobi",
  "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Toronto", "America/Sao_Paulo",
  "Australia/Sydney", "Pacific/Auckland", "UTC",
];
/** Two zone names that behave identically (e.g. Asia/Calcutta and Asia/Kolkata). */
function sameZone(a: string, b: string) {
  if (a === b) return true;
  try {
    return ["2026-01-15T12:00:00Z", "2026-07-15T12:00:00Z"].every((t) => {
      const d = new Date(t);
      return nowIn(a, d).time === nowIn(b, d).time && nowIn(a, d).date === nowIn(b, d).date;
    });
  } catch { return false; }
}
function allZones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  try { return intl.supportedValuesOf?.("timeZone") ?? []; } catch { return []; }
}

/** When reminders fire: digest times, lead / nag minutes, timezone. */
export function ScheduleCard({ s, save }: { s: Settings; save: Save }) {
  const off = !s.notify.master;
  const setTimes = (times: string[]) => save({ digestTimes: [...new Set(times.filter(Boolean))].sort() });
  /** "Add time" opens an empty time field; the time is added once one is picked or typed. */
  const [adding, setAdding] = useState(false);

  const rawDevice = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const device = rawDevice && sameZone(rawDevice, s.tz) ? s.tz : rawDevice;
  const [showAll, setShowAll] = useState(false);
  const zones = useMemo(() => {
    const base = showAll ? allZones() : COMMON_TZ;
    return [...new Set([s.tz, device, ...base].filter(Boolean))].sort((a, b) => (a === s.tz ? -1 : b === s.tz ? 1 : a.localeCompare(b)));
  }, [showAll, s.tz, device]);
  const now = nowIn(s.tz);

  return (
    <Card className="divide-y divide-line p-0">
      <div className={cx("px-5 py-4", (off || !s.notify.digest) && "opacity-50")}>
        <div className="text-[13.5px] font-medium">Daily list times</div>
        <div className="mt-0.5 text-[12.5px] text-muted">
          {s.notify.digest ? "When to send the day's task list." : "Turn on Daily task list to use these."}
        </div>
        <div className={cx("mt-3 flex flex-wrap items-center gap-2", (off || !s.notify.digest) && "pointer-events-none")}>
          {s.digestTimes.map((tm, i) => (
            <span key={i} className="inline-flex items-center gap-0.5">
              <TimeSelect compact value={tm} ariaLabel={`List time ${time12(tm)}`} className="!w-[142px]"
                onChange={(v) => v && setTimes(s.digestTimes.map((x, j) => (j === i ? v : x)))} />
              <IconButton label={`Remove ${time12(tm)}`} size="sm" onClick={() => setTimes(s.digestTimes.filter((_, j) => j !== i))}>
                <X size={13} strokeWidth={1.75} />
              </IconButton>
            </span>
          ))}
          {adding ? (
            <span className="inline-flex items-center gap-0.5">
              <TimeSelect compact autoFocus value={null} ariaLabel="New list time" className="!w-[142px]"
                onChange={(v) => { if (v) setTimes([...s.digestTimes, v]); setAdding(false); }}
                onBlur={() => setAdding(false)} />
              <IconButton label="Cancel" size="sm" onClick={() => setAdding(false)}><X size={13} strokeWidth={1.75} /></IconButton>
            </span>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setAdding(true)} className="h-8"><Plus size={14} strokeWidth={1.75} />Add time</Button>
          )}
          {s.digestTimes.length === 0 && !adding && <span className="text-[12px] text-warning">Add a time to get the daily list.</span>}
        </div>
      </div>

      <SettingRow title="Heads-up before a task" description="How early the before-task reminder arrives." disabled={off || !s.notify.preTask}>
        <NumberInput label="Minutes before a task" value={s.leadMinutes} min={0} max={120} unit="min before" onSave={(n) => save({ leadMinutes: n })} />
      </SettingRow>
      <SettingRow title="Nudge delay" description="How long into a slot before the not-started nudge." disabled={off || !s.notify.nag}>
        <NumberInput label="Minutes after start" value={s.nagAfterMinutes} min={1} max={180} unit="min after" onSave={(n) => save({ nagAfterMinutes: n })} />
      </SettingRow>

      <div className="px-5 py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium">Time zone</div>
            <div className="mt-0.5 text-[12.5px] text-muted">Reminders and "today" follow this zone. It's {time12(now.time)} there now.</div>
          </div>
          <Select value={s.tz} onChange={(e) => save({ tz: e.target.value })} className="sm:w-60">
            {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}{z === device ? " (this device)" : ""}</option>)}
          </Select>
        </div>
        {((device && device !== s.tz) || (!showAll && allZones().length > 0)) && (
          <div className="mt-2 flex flex-wrap justify-end gap-x-3 text-[12px]">
            {device && device !== s.tz && (
              <button className="text-accent hover:underline" onClick={() => save({ tz: device })}>Use this device's zone ({device.replace(/_/g, " ")})</button>
            )}
            {!showAll && allZones().length > 0 && (
              <button className="text-subtle hover:text-fg" onClick={() => setShowAll(true)}>Show all zones</button>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
