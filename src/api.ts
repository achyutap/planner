import { syncAlarmsSoon } from "./native";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

export class ApiError extends Error {
  constructor(public status: number, message: string, public body: any) { super(message); }
}

/** Global data version. Any mutation bumps it so every useApi() hook refetches (keeps all tabs in sync). */
let version = 0;
const listeners = new Set<() => void>();
export function invalidate() { version++; listeners.forEach((l) => l()); }
function subscribe(l: () => void) { listeners.add(l); return () => listeners.delete(l); }
function useVersion() { return useSyncExternalStore(subscribe, () => version); }

// Refresh data when the window regains focus (e.g. edited on laptop, open on phone).
if (typeof window !== "undefined") {
  window.addEventListener("focus", () => invalidate());
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") invalidate(); });
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: opts.method ?? "GET",
    headers: opts.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith("/auth")) window.dispatchEvent(new Event("auth:lost"));
    throw new ApiError(res.status, data?.error ?? res.statusText, data);
  }
  if ((opts.method ?? "GET") !== "GET") syncAlarmsSoon(); // the Android app re-reads its alarms
  return data as T;
}

/** Mutation helper: calls the API then invalidates all queries. */
export async function mutate<T = any>(path: string, method: string, body?: unknown): Promise<T> {
  const r = await api<T>(path, { method, body });
  invalidate();
  return r;
}

/** User-typed text fields shown with a capital first letter, whatever was typed. */
const CAP_KEYS = new Set(["title", "name", "goal", "notes", "default_note", "prep_note", "text", "topic_title", "subject_name"]);
const capFirst = (s: string) => s.replace(/^(\s*)(\p{Ll})/u, (_, sp: string, c: string) => sp + c.toUpperCase());
function capitalize(v: any): any {
  if (Array.isArray(v)) return v.map(capitalize);
  if (v && typeof v === "object") {
    const o: any = {};
    for (const k in v) o[k] = CAP_KEYS.has(k) && typeof v[k] === "string" ? capFirst(v[k]) : capitalize(v[k]);
    return o;
  }
  return v;
}

/** GET with auto-refetch on invalidate(). Keeps previous data while reloading (no flicker). */
export function useApi<T>(path: string | null) {
  const v = useVersion();
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    setLoading(true);
    api<T>(path)
      .then((d) => { if (alive) { setData(capitalize(d)); setError(null); } })
      .catch((e) => { if (alive) setError(e); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [path, v]);
  const reload = useCallback(() => invalidate(), []);
  return { data, error, loading, reload, setData };
}
