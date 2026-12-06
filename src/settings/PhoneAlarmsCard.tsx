import { useCallback, useEffect, useState } from "react";
import { AlarmClock, Check as CheckIcon, FileAudio, Play, RotateCw, Smartphone, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Button, Card, Toggle, cx, useToast } from "../ui";
import { native, type AlarmKind, type AlarmPrefs, type AlarmStatus } from "../native";
import { NumberInput, SettingRow } from "./Row";

/** Shown only inside the Android app: makes reminders ring through silent mode and Do Not Disturb. */
export function PhoneAlarmsCard() {
  const toast = useToast();
  const [st, setSt] = useState<AlarmStatus | null>(native.status());
  const [p, setP] = useState<AlarmPrefs | null>(native.prefs());

  const refresh = useCallback(() => { setSt(native.status()); setP(native.prefs()); }, []);
  useEffect(() => {
    const t = setInterval(refresh, 4000); // the app may have synced / the user changed a phone setting
    window.addEventListener("planner:native", refresh);
    window.addEventListener("focus", refresh);
    return () => { clearInterval(t); window.removeEventListener("planner:native", refresh); window.removeEventListener("focus", refresh); };
  }, [refresh]);

  if (!st || !p) return null;
  const set = (patch: Partial<AlarmPrefs>) => { native.setPrefs(patch); setP({ ...p, ...patch }); };
  const off = !p.enabled;

  const checks: { ok: boolean; label: string; desc: string; fix: Parameters<typeof native.open>[0]; show?: boolean }[] = [
    { ok: st.notifications, label: "Notifications allowed", desc: "Needed to show reminders at all.", fix: "notifications" },
    { ok: st.ringChannel, label: "Alarm reminders channel on", desc: "It was turned off in the phone's notification settings.", fix: "channel", show: !st.ringChannel },
    { ok: st.exact, label: "Exact alarms allowed", desc: "So reminders arrive on the minute, not minutes late.", fix: "exact" },
    { ok: st.battery, label: "Battery: not restricted", desc: "So the phone doesn't hold back alarms to save battery.", fix: "battery" },
    { ok: st.alarmVolume > 0 || p.minVolume > 0, label: "Alarm volume up", desc: "Alarm volume is 0 — raise it, or set a minimum volume below.", fix: "volume" },
  ];
  const problems = checks.filter((c) => (c.show ?? true) && !c.ok).length;

  const kinds: { k: AlarmKind; label: string; desc: string }[] = [
    { k: "pre", label: "Before a task starts", desc: "The heads-up before each study slot." },
    { k: "nag", label: "Nudge if not started", desc: "After a slot begins and you haven't tapped Start." },
    { k: "event", label: "Deadlines and weekly items", desc: "When a deadline or weekly item is due." },
    { k: "prep", label: "Prep reminders", desc: "Like writing the lab record the day before." },
    { k: "checkin", label: "Check-in when a slot ends", desc: "Done or Partial?" },
    { k: "digest", label: "Daily task list", desc: "The morning / evening list." },
  ];
  const preset = p.sounds.some((s) => s.id === p.sound);
  // older app versions don't say where a custom sound came from: phone sounds live in the media store
  const from = preset ? "preset" : p.soundFrom ?? (/content:\/\/(media|settings)\//.test(p.sound) ? "ringtone" : "file");
  const pickPreset = (id: string) => {
    set({ sound: id, soundName: p.sounds.find((s) => s.id === id)?.name ?? "" });
    native.preview(id);
  };
  const synced = st.lastSync ? new Date(st.lastSync).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : null;
  const next = st.next ? new Date(st.next.at) : null;

  return (
    <Card className="divide-y divide-line p-0">
      {/* status */}
      <div className="px-5 py-4" data-tour="reminders">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[13.5px] font-medium">
              <span className={cx("h-2 w-2 rounded-full", off ? "bg-line-strong" : st.signedOut || problems ? "bg-warning" : "bg-success")} />
              {off ? "Phone alarms are off" : st.signedOut ? "Sign in to set alarms" : problems ? `${problems} thing${problems === 1 ? "" : "s"} to fix` : "Alarms will ring"}
            </div>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
              Reminders ring for a few seconds on the alarm sound, even on silent or Do Not Disturb, then stop by themselves.
              Nothing is added to your Clock app.
            </p>
            {!off && !st.signedOut && (
              <p className="mt-1.5 text-[12px] text-subtle">
                {st.scheduled ? `${st.scheduled} set for the next 2 days` : "Nothing coming up in the next 2 days"}
                {next && st.next && ` · next ${next.toLocaleDateString([], { weekday: "short" })} ${next.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}${st.next.rings ? "" : " (silent)"}`}
                {synced && ` · updated ${synced}`}
                {st.lastError && <span className="text-warning"> · {st.lastError}</span>}
              </p>
            )}
          </div>
          <Toggle checked={p.enabled} onChange={(v) => set({ enabled: v })} />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button disabled={off} onClick={() => { native.test(); toast("Ringing a test alarm"); }}><Play size={14} strokeWidth={1.75} />Test alarm</Button>
          <Button variant="secondary" disabled={off} onClick={() => { native.sync(); setTimeout(refresh, 2500); }}><RotateCw size={14} strokeWidth={1.75} />Sync now</Button>
        </div>
      </div>

      {/* checklist */}
      {!off && (
        <div className="px-5 py-4">
          <div className="mb-2 text-[12.5px] font-medium text-muted">Phone setup</div>
          <ul className="space-y-2.5">
            {checks.filter((c) => c.show ?? true).map((c) => (
              <li key={c.label} className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-start gap-2.5">
                  {c.ok
                    ? <CheckIcon size={16} strokeWidth={2.25} className="mt-0.5 shrink-0 text-success" />
                    : <TriangleAlert size={16} strokeWidth={2} className="mt-0.5 shrink-0 text-warning" />}
                  <div className="min-w-0">
                    <div className="text-[13px] text-fg">{c.label}</div>
                    {!c.ok && <div className="text-[12px] text-muted">{c.desc}</div>}
                  </div>
                </div>
                {!c.ok && <Button size="sm" variant="secondary" onClick={() => native.open(c.fix)}>Fix</Button>}
              </li>
            ))}
            {st.aggressiveMaker && (
              <li className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-start gap-2.5">
                  <AlarmClock size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-muted" />
                  <div className="min-w-0">
                    <div className="text-[13px] text-fg">Allow auto-start / background ({st.maker})</div>
                    <div className="text-[12px] text-muted">This brand can stop apps in the background. Turn on auto-start or “no restrictions” for Planner.</div>
                  </div>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Button size="sm" variant="secondary" onClick={() => native.open("autostart")}>Open</Button>
                  <Button size="sm" variant="ghost" onClick={() => native.open("guide")}>Guide</Button>
                </div>
              </li>
            )}
          </ul>
        </div>
      )}

      {/* sound */}
      <SettingRow title="Sound" description="Tap one to hear it. Plays on the alarm volume; Default is your phone's own alarm tone." stack disabled={off}>
        <div className="flex w-full flex-col gap-2 sm:w-[340px]">
          <div className="flex gap-1.5">
            {p.sounds.map((s) => (
              <SoundButton key={s.id} active={p.sound === s.id} onClick={() => pickPreset(s.id)} label={s.name} />
            ))}
          </div>
          <div className="flex gap-2">
            <SoundButton active={from === "ringtone"} onClick={() => native.pickSound("ringtone")}
              icon={<Smartphone size={13} strokeWidth={1.75} />} label="Phone sound" sub={from === "ringtone" ? p.soundName : undefined} />
            <SoundButton active={from === "file"} onClick={() => native.pickSound("file")}
              icon={<FileAudio size={13} strokeWidth={1.75} />} label="My own file" sub={from === "file" ? p.soundName : undefined} />
          </div>
        </div>
      </SettingRow>
      <SettingRow title="Ring for" description="Then it stops by itself (or tap Stop)." disabled={off}>
        <NumberInput value={p.durationSec} min={1} max={60} unit="sec" label="Ring length" onSave={(durationSec) => set({ durationSec })} />
      </SettingRow>
      <SettingRow title="Minimum volume" description="If the alarm volume is lower, it's raised just for the ring." disabled={off}>
        <NumberInput value={p.minVolume} min={0} max={100} unit="%" label="Minimum volume" onSave={(minVolume) => set({ minVolume })} />
      </SettingRow>
      <div className={cx("px-5 py-4", off && "pointer-events-none opacity-50")}>
        <Toggle checked={p.vibrate} onChange={(vibrate) => set({ vibrate })} label="Vibrate" description="Vibrate while it rings." />
      </div>

      {/* which ring */}
      <div className={cx("px-5 py-4", off && "pointer-events-none opacity-50")}>
        <div className="mb-1 text-[13.5px] font-medium text-fg">Which reminders ring</div>
        <p className="mb-3 text-[12.5px] text-muted">The rest arrive as normal notifications (silent on silent mode).</p>
        <div className="space-y-3.5">
          {kinds.map((k) => (
            <Toggle key={k.k} checked={p.ring[k.k]} onChange={(v) => set({ ring: { ...p.ring, [k.k]: v } })} label={k.label} description={k.desc} />
          ))}
        </div>
      </div>
    </Card>
  );
}

/** One choice in the alarm sound grid; the chosen one is highlighted. */
function SoundButton({ active, onClick, label, sub, icon }: { active: boolean; onClick: () => void; label: string; sub?: string; icon?: ReactNode }) {
  return (
    <button
      type="button" onClick={onClick} aria-pressed={active}
      className={cx("flex min-h-9 min-w-0 flex-1 flex-col items-center justify-center rounded-[10px] border px-1.5 py-1.5 text-center transition duration-200",
        active ? "border-accent/60 bg-accent/10 text-accent" : "border-line bg-sunken text-muted hover:border-line-strong hover:text-fg")}
    >
      <span className="flex items-center gap-1.5 text-xs font-medium">
        {active && !icon ? null : active ? <CheckIcon size={13} strokeWidth={2.25} /> : icon}
        {label}
      </span>
      {sub && <span className="mt-0.5 w-full truncate text-[11px] opacity-80">{sub}</span>}
    </button>
  );
}
