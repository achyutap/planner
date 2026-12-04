/** Web Push on this device: permission, subscribe/unsubscribe, state. */
import { api } from "./api";

export type PushState =
  | "unsupported"   // browser has no Push API (or iOS Safari outside an installed home-screen app)
  | "needs-install" // iOS: must Add to Home Screen first
  | "denied"        // user blocked notifications for this site
  | "off"           // supported, not subscribed
  | "on";           // subscribed on this device

export const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export const isStandalone = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** base64url → bytes (VAPID application server key). */
function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (existing) return existing;
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return reg ? reg.pushManager.getSubscription() : null;
}

export async function isSubscribed(): Promise<boolean> {
  return !!(await currentSubscription().catch(() => null));
}

export async function getPushState(): Promise<PushState> {
  if (!pushSupported()) return isIOS() && !isStandalone() ? "needs-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  return (await isSubscribed()) ? "on" : "off";
}

/** Ask permission, subscribe with the server's VAPID key and register the subscription. */
export async function subscribe(): Promise<PushSubscription> {
  if (!pushSupported()) throw new Error("Push notifications aren't supported in this browser.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error(perm === "denied" ? "Notifications are blocked for this site in your browser settings." : "Permission wasn't granted.");
  const reg = await registration();
  const { publicKey } = await api<{ publicKey: string }>("/push/key");
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    // Re-subscribe if the server key changed.
    const cur = sub.options.applicationServerKey;
    const want = b64urlToBytes(publicKey);
    const same = cur && cur.byteLength === want.byteLength && new Uint8Array(cur).every((b, i) => b === want[i]);
    if (!same) { await sub.unsubscribe().catch(() => {}); sub = null; }
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(publicKey) });
  await api("/push/subscribe", { method: "POST", body: sub.toJSON() });
  return sub;
}

/** Remove this device's subscription (server + browser). */
export async function unsubscribe(): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) return;
  await api("/push/unsubscribe", { method: "POST", body: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

/** Re-send an existing subscription to the server (e.g. after logging in on this device again). */
export async function syncSubscription(): Promise<void> {
  const sub = await currentSubscription().catch(() => null);
  if (sub) await api("/push/subscribe", { method: "POST", body: sub.toJSON() }).catch(() => {});
}

export async function sendTest(): Promise<number> {
  const r = await api<{ sent: number }>("/push/test", { method: "POST" });
  return r.sent;
}
