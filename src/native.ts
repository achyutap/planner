/**
 * Bridge to the Android app (android/, NativeBridge.java). `window.PlannerNative` exists only when the
 * website runs inside the app; on the laptop / in a browser everything here is a no-op.
 */

export interface AlarmStatus {
  version: string;
  maker: string;
  model: string;
  android: string;
  notifications: boolean;   // app may post notifications
  ringChannel: boolean;     // the "Alarm reminders" channel isn't turned off
  exact: boolean;           // exact alarms allowed
  battery: boolean;         // not battery-optimised
  aggressiveMaker: boolean; // brand known to stop background apps
  alarmVolume: number;
  alarmVolumeMax: number;
  dndOn: boolean;
  ringerMode: number;       // 0 silent, 1 vibrate, 2 normal
  lastSync: number;
  lastError: string;
  signedOut: boolean;
  scheduled: number;
  next: { at: number; title: string; rings: boolean } | null;
}

export type AlarmKind = "pre" | "nag" | "event" | "checkin" | "prep" | "digest";

export interface AlarmPrefs {
  enabled: boolean;
  durationSec: number;
  vibrate: boolean;
  minVolume: number; // %
  sound: string;
  soundName: string;
  /** Where the sound came from (missing on app versions before 2026-12-06). */
  soundFrom?: "preset" | "ringtone" | "file";
  ring: Record<AlarmKind, boolean>;
  sounds: { id: string; name: string }[];
}

interface Bridge {
  status(): string;
  prefs(): string;
  setPrefs(json: string): void;
  sync(): void;
  test(): void;
  pickSound(how: "ringtone" | "file"): void;
  preview?(sound: string): void; // newer app versions only
  stopPreview?(): void;
  open(what: "notifications" | "channel" | "exact" | "battery" | "autostart" | "volume" | "dnd" | "guide" | "app"): void;
  saveFile(name: string, mime: string, text: string): void;
  openExternal(url: string): void;
}

const bridge = (): Bridge | undefined => (typeof window !== "undefined" ? (window as unknown as { PlannerNative?: Bridge }).PlannerNative : undefined);

/** True inside the Android app. */
export const isApp = () => !!bridge();

const parse = <T>(s: string | undefined): T | null => {
  try { return s ? (JSON.parse(s) as T) : null; } catch { return null; }
};

export const native = {
  status: () => parse<AlarmStatus>(bridge()?.status()),
  prefs: () => parse<AlarmPrefs>(bridge()?.prefs()),
  setPrefs: (p: Partial<AlarmPrefs>) => bridge()?.setPrefs(JSON.stringify(p)),
  sync: () => bridge()?.sync(),
  test: () => bridge()?.test(),
  pickSound: (how: "ringtone" | "file") => bridge()?.pickSound(how),
  /** Plays a sound for a few seconds ("" = the chosen one). Does nothing on older app versions. */
  preview: (sound = "") => {
    const b = bridge();
    try { b?.preview?.(sound); } catch { return; /* old app */ }
    // a tap anywhere else stops it (a tap on another sound stops it, then plays that one)
    const stop = () => { try { b?.stopPreview?.(); } catch { /* old app */ } };
    setTimeout(() => document.addEventListener("pointerdown", stop, { once: true, capture: true }), 0);
  },
  open: (what: Parameters<Bridge["open"]>[0]) => bridge()?.open(what),
  saveFile: (name: string, mime: string, text: string) => bridge()?.saveFile(name, mime, text),
  openExternal: (url: string) => bridge()?.openExternal(url),
};

let syncTimer: ReturnType<typeof setTimeout> | undefined;
let lastSync = 0;
const GAP = 3000;
/**
 * After a change, ask the app to re-read the plan so its alarms match. Only called when something was changed.
 * One change → one sync, right away (the phone may be locked a moment later). Several changes in a row → one more
 * sync after the last of them, at most one per 3 seconds; nothing runs while nothing changes.
 */
export function syncAlarmsSoon() {
  const b = bridge();
  if (!b) return;
  const run = () => { lastSync = Date.now(); syncTimer = undefined; try { b.sync(); } catch { /* app updating */ } };
  const since = Date.now() - lastSync;
  if (since >= GAP && !syncTimer) run();
  else if (!syncTimer) syncTimer = setTimeout(run, GAP - Math.max(0, since));
}
