/** /api/push — VAPID key, subscription management and a test notification. */
import { Hono } from "hono";
import { sendToUser } from "../cron";
import type { AppEnv } from "../env";
import { b64urlDecode } from "../push";
import { bad, isObject, jsonBody } from "../validate";

const MAX_SUBS_PER_USER = 20;
const push = new Hono<AppEnv>();

const decodedLength = (s: unknown) => {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]+=*$/.test(s)) return -1;
  return b64urlDecode(s.replace(/=+$/, "")).length;
};

push.get("/key", (c) => {
  if (!c.env.VAPID_PUBLIC_KEY) return c.json({ error: "Push notifications are not configured on the server" }, 503);
  return c.json({ publicKey: c.env.VAPID_PUBLIC_KEY });
});

push.post("/subscribe", async (c) => {
  const userId = c.get("userId");
  const body = await jsonBody(c);
  const endpoint = body.endpoint;
  if (typeof endpoint !== "string" || endpoint.length > 2000 || !/^https:\/\/[^\s]+$/.test(endpoint) || !URL.canParse(endpoint)) bad("endpoint must be an https URL");
  const keys = isObject(body.keys) ? body.keys : {};
  if (decodedLength(keys.p256dh) !== 65) bad("keys.p256dh must be a base64url P-256 public key");
  if (decodedLength(keys.auth) !== 16) bad("keys.auth must be a base64url 16-byte secret");
  const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM push_subs WHERE user_id = ? AND endpoint != ?").bind(userId, endpoint).first<{ n: number }>();
  if (count!.n >= MAX_SUBS_PER_USER) bad(`At most ${MAX_SUBS_PER_USER} devices can receive notifications`);
  // An endpoint belongs to one browser; if another account registered it before, it moves to this one.
  await c.env.DB.prepare(
    `INSERT INTO push_subs (endpoint, user_id, p256dh, auth) VALUES (?, ?, ?, ?)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
  ).bind(endpoint, userId, keys.p256dh, keys.auth).run();
  return c.json({ ok: true });
});

push.post("/unsubscribe", async (c) => {
  const { endpoint } = await jsonBody(c);
  if (typeof endpoint !== "string") bad("endpoint is required");
  await c.env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?").bind(endpoint, c.get("userId")).run();
  return c.json({ ok: true });
});

push.post("/test", async (c) => {
  if (!c.env.VAPID_PRIVATE_KEY) return c.json({ error: "Push notifications are not configured on the server" }, 503);
  const sent = await sendToUser(c.env, c.get("userId"), {
    title: "Test notification", body: "Notifications are working on this device.", tag: "test", url: "/#today",
  }, 300);
  return c.json({ sent });
});

export default push;
