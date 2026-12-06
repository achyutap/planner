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
  open: (what: Parameters<Bridge["open"]>[0]) => bridge()?.open(what),
  saveFile: (name: string, mime: string, text: string) => bridge()?.saveFile(name, mime, text),
  openExternal: (url: string) => bridge()?.openExternal(url),
};

let syncTimer: ReturnType<typeof setTimeout> | undefined;
/**
 * After a change, ask the app to re-read the plan so its alarms match. Right away (the phone may be locked or the
 * app left a moment later, when a timer might never fire), plus once more shortly after to catch the last of
 * several quick changes. The app runs overlapping requests once.
 */
export function syncAlarmsSoon() {
  const b = bridge();
  if (!b) return;
  try { b.sync(); } catch { /* app updating */ }
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { try { b.sync(); } catch { /* app updating */ } }, 3000);
}
