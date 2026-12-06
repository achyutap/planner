/** User settings: stored as JSON in users.settings, always served merged over DEFAULT_SETTINGS. */
import { DEFAULT_SETTINGS, type NotifyToggles, type Settings } from "../shared/types";
import { bad, bool, int, isObject, isTime, oneOf } from "./validate";

/** Merges a stored/imported (possibly partial or stale) object over the defaults, keeping only known keys. */
export function mergeSettings(stored: unknown): Settings {
  const s = isObject(stored) ? stored : {};
  const notify = isObject(s.notify) ? s.notify : {};
  const out: Settings = { ...DEFAULT_SETTINGS, notify: { ...DEFAULT_SETTINGS.notify } };
  for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    if (k !== "notify" && s[k] !== undefined) (out as unknown as Record<string, unknown>)[k] = s[k];
  }
  for (const k of Object.keys(DEFAULT_SETTINGS.notify) as (keyof NotifyToggles)[]) {
    if (typeof notify[k] === "boolean") out.notify[k] = notify[k] as boolean;
  }
  return out;
}

export function parseSettings(json: string | null | undefined): Settings {
  try {
    return mergeSettings(JSON.parse(json || "{}"));
  } catch {
    return mergeSettings({});
  }
}

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Applies a validated Partial<Settings> patch to `current` (notify is deep-merged). */
export function applySettingsPatch(current: Settings, patch: Record<string, unknown>): Settings {
  const next: Settings = { ...current, notify: { ...current.notify } };
  if (patch.tz !== undefined) {
    if (!isValidTimeZone(patch.tz)) bad("tz must be a valid IANA time zone like Asia/Kolkata");
    next.tz = patch.tz as string;
  }
  if (patch.digestTimes !== undefined) {
    if (!Array.isArray(patch.digestTimes) || !patch.digestTimes.every(isTime)) bad("digestTimes must be a list of HH:MM times");
    const times = [...new Set(patch.digestTimes as string[])].sort();
    if (times.length > 6) bad("At most 6 digest times are allowed");
    next.digestTimes = times;
  }
  if (patch.leadMinutes !== undefined) next.leadMinutes = int(patch.leadMinutes, "leadMinutes", 0, 120);
  if (patch.nagAfterMinutes !== undefined) next.nagAfterMinutes = int(patch.nagAfterMinutes, "nagAfterMinutes", 1, 120);
  if (patch.theme !== undefined) next.theme = oneOf(patch.theme, "theme", ["dark", "light", "system"] as const);
  if (patch.tourDone !== undefined) next.tourDone = bool(patch.tourDone, "tourDone");
  if (patch.dragHintDone !== undefined) next.dragHintDone = bool(patch.dragHintDone, "dragHintDone");
  if (patch.style !== undefined) next.style = oneOf(patch.style, "style", ["mono", "satin"] as const);
  if (patch.notify !== undefined) {
    if (!isObject(patch.notify)) bad("notify must be an object");
    const n = patch.notify as Record<string, unknown>;
    for (const k of Object.keys(DEFAULT_SETTINGS.notify) as (keyof NotifyToggles)[]) {
      if (n[k] !== undefined) next.notify[k] = bool(n[k], `notify.${k}`);
    }
  }
  return next;
}

export async function getSettings(db: D1Database, userId: number): Promise<Settings> {
  const r = await db.prepare("SELECT settings FROM users WHERE id = ?").bind(userId).first<{ settings: string }>();
  return parseSettings(r?.settings);
}

export async function saveSettings(db: D1Database, userId: number, s: Settings): Promise<void> {
  await db.prepare("UPDATE users SET settings = ? WHERE id = ?").bind(JSON.stringify(s), userId).run();
}
