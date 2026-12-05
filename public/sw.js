/* Study Planner service worker — plain JS, no build step.
 * - App shell: network-first for navigations, cached shell as offline fallback.
 * - Hashed build assets (/assets/*) and icons: cache-first (immutable).
 * - /api/* is NEVER cached or intercepted.
 * - Web push: shows PushPayload notifications (see shared/types.ts) and handles action buttons.
 */
const VERSION = "v2"; // bump when cached files change (v2: new logo)
const CACHE = `planner-${VERSION}`;
const SHELL = "/";
const STATIC = ["/", "/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/icon-512.png"];
const MAX_ASSETS = 80;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(STATIC.map((u) => cache.add(u).catch(() => {})));
    // Precache the JS/CSS referenced by the shell so the app opens offline after the first visit.
    try {
      const res = await cache.match(SHELL);
      if (res) {
        const html = await res.text();
        const assets = [...new Set(html.match(/\/assets\/[^"'\s)]+/g) || [])];
        await Promise.all(assets.map((u) => cache.add(u).catch(() => {})));
      }
    } catch { /* ignore */ }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith("planner-") && k !== CACHE).map((k) => caches.delete(k)));
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => {});
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname === "/api") return; // never cache the API

  if (req.mode === "navigate") {
    event.respondWith(networkFirstShell(event));
    return;
  }
  if (url.pathname.startsWith("/assets/") || /^\/icon[\w-]*\.(png|svg)$/.test(url.pathname) || url.pathname === "/manifest.webmanifest") {
    event.respondWith(cacheFirst(req));
  }
  // Everything else (dev server modules, etc.) goes straight to the network.
});

async function networkFirstShell(event) {
  const cache = await caches.open(CACHE);
  try {
    const res = (await event.preloadResponse) || (await fetch(event.request));
    if (res && res.ok && res.type === "basic") cache.put(SHELL, res.clone()).catch(() => {});
    return res;
  } catch {
    const cached = (await cache.match(SHELL)) || (await cache.match("/index.html"));
    return cached || new Response(OFFLINE_HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === "basic") {
    await cache.put(req, res.clone()).catch(() => {});
    trimAssets(cache);
  }
  return res;
}

async function trimAssets(cache) {
  const keys = (await cache.keys()).filter((r) => new URL(r.url).pathname.startsWith("/assets/"));
  for (let i = 0; i < keys.length - MAX_ASSETS; i++) await cache.delete(keys[i]);
}

const OFFLINE_HTML = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Planner — offline</title><body style="margin:0;display:grid;place-items:center;height:100vh;background:#0a0a0c;color:#ececef;font:14px Inter,system-ui,sans-serif">
<div style="text-align:center;max-width:280px"><p style="font-size:15px;font-weight:600;margin:0 0 6px">You're offline</p>
<p style="color:#a0a0ab;margin:0 0 18px">Your plan will load as soon as you're back online.</p>
<button onclick="location.reload()" style="height:34px;padding:0 14px;border-radius:8px;border:0;background:#6e6ef6;color:#fff;font:500 13px Inter,system-ui">Try again</button></div></body>`;

/* ───────────────────────── push ───────────────────────── */

self.addEventListener("push", (event) => {
  let p;
  try {
    p = event.data ? event.data.json() : null;
  } catch {
    p = { title: "Study Planner", body: event.data ? event.data.text() : "" };
  }
  if (!p) p = { title: "Study Planner", body: "" };
  const tag = p.tag || "planner";
  const kind = String(p.type || tag).toLowerCase();
  const sticky = /nag|check-?in/.test(kind); // nag + check-in prompts stay until answered
  const max = (self.Notification && Notification.maxActions) || 2;
  event.waitUntil(
    self.registration.showNotification(p.title || "Study Planner", {
      body: p.body || "",
      tag,
      renotify: true,
      requireInteraction: sticky,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      vibrate: [200, 100, 200],
      actions: Array.isArray(p.actions) ? p.actions.slice(0, max) : [],
      data: { ...(p.data || {}), url: p.url || "/#today", tag },
    }),
  );
});

const ENTRY_ACTIONS = {
  done: { status: "done" },
  partial: { status: "partial" },
  skip: { status: "skipped" },
  start: { started: true },
};

self.addEventListener("notificationclick", (event) => {
  const n = event.notification;
  const d = n.data || {};
  const action = event.action;
  n.close();

  event.waitUntil((async () => {
    if (action && ENTRY_ACTIONS[action] && d.topic_id && d.date) {
      const ok = await put(`/api/entries/${d.topic_id}/${d.date}`, ENTRY_ACTIONS[action]);
      if (ok) return broadcast({ type: "invalidate" });
      return openApp(d.url); // e.g. logged out / offline: let the user do it in the app
    }
    if (action === "prep-done" && d.event_id && d.occurrence) {
      const ok = await put(`/api/events/${d.event_id}/check/${d.occurrence}`, { done: true });
      if (ok) return broadcast({ type: "invalidate" });
      return openApp(d.url);
    }
    return openApp(d.url);
  })());
});

async function put(path, body) {
  try {
    const res = await fetch(path, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "include",
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function broadcast(msg) {
  const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const c of all) c.postMessage(msg);
}

async function openApp(rawUrl) {
  const url = new URL(rawUrl || "/#today", self.location.origin).href;
  const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const client = all.find((c) => new URL(c.url).origin === self.location.origin);
  if (client) {
    try { await client.focus(); } catch { /* ignore */ }
    client.postMessage({ type: "navigate", url });
    try {
      if (client.url !== url) await client.navigate(url);
    } catch { /* uncontrolled client: the postMessage above lets the page handle it */ }
    return;
  }
  if (self.clients.openWindow) await self.clients.openWindow(url);
}

/* Keep the push subscription alive if the browser rotates it. */
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil((async () => {
    try {
      const { publicKey } = await (await fetch("/api/push/key", { credentials: "include" })).json();
      const key = Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(publicKey.length / 4) * 4, "=")), (ch) => ch.charCodeAt(0));
      const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
        credentials: "include",
      });
    } catch { /* will resubscribe next time the app opens */ }
  })());
});
