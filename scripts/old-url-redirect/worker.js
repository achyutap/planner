/**
 * Replaces the old "study-planner" worker after the rename to "planner".
 * - Every URL redirects to the same path on https://planner.achyuta.workers.dev.
 * - /sw.js is a kill switch: browsers that installed the old web app update to it, and it unsubscribes the old
 *   push subscription (the new worker then gets 410 and deletes it, so no duplicate notifications), clears the
 *   old caches and unregisters itself.
 * No cron here: only the new worker sends reminders. Deploy: npx wrangler deploy -c scripts/old-url-redirect/wrangler.jsonc
 */
const NEW = "https://planner.achyuta.workers.dev";

const KILL_SW = `
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  try { const s = await self.registration.pushManager.getSubscription(); if (s) await s.unsubscribe(); } catch {}
  try { for (const k of await caches.keys()) await caches.delete(k); } catch {}
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: "window" })) c.navigate(c.url);
})()));
`;

export default {
  fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/sw.js") {
      return new Response(KILL_SW, { headers: { "content-type": "text/javascript", "cache-control": "no-store" } });
    }
    return Response.redirect(NEW + url.pathname + url.search, req.method === "GET" || req.method === "HEAD" ? 301 : 308);
  },
};
