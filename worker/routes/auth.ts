/** /api/auth/* — register, login, logout, me, and account changes (username, password, delete). */
import { Hono } from "hono";
import { deleteCookie } from "hono/cookie";
import type { Me } from "../../shared/types";
import { endSession, hashPassword, requireAuth, safeEqual, startSession } from "../auth";
import type { AppEnv } from "../env";
import { getSettings, parseSettings } from "../settings";
import { HttpError, bad, jsonBody, str } from "../validate";

const auth = new Hono<AppEnv>();

function validUsername(v: unknown): string {
  const username = str(v, "Username", 3, 32);
  if (!/^[A-Za-z0-9_.-]+$/.test(username)) bad("Username may only contain letters, digits, '.', '_' and '-'");
  return username;
}

function validPassword(v: unknown, name = "Password"): string {
  if (typeof v !== "string" || !v) bad(`${name} is required`);
  const password = v as string;
  if (password.length < 8) bad(`${name} must be at least 8 characters`);
  if (password.length > 200) bad(`${name} must be at most 200 characters`);
  return password;
}

function credentials(body: Record<string, unknown>) {
  return { username: validUsername(body.username), password: validPassword(body.password) };
}

/** Account changes need the current password, so a borrowed logged-in device can't take the account over. */
async function checkPassword(db: D1Database, userId: number, password: unknown): Promise<void> {
  const u = await db.prepare("SELECT pass_hash, salt FROM users WHERE id = ?").bind(userId).first<{ pass_hash: string; salt: string }>();
  if (!u) throw new HttpError(401, "Not logged in");
  const { hash } = await hashPassword(typeof password === "string" ? password : "", u.salt);
  if (!safeEqual(hash, u.pass_hash)) throw new HttpError(400, "Current password is wrong") // not 401: the client treats 401 as "signed out";
}

auth.post("/register", async (c) => {
  const { username, password } = credentials(await jsonBody(c));
  const exists = await c.env.DB.prepare("SELECT 1 FROM users WHERE username = ?").bind(username).first();
  if (exists) throw new HttpError(409, "That username is already taken");
  const { hash, salt } = await hashPassword(password);
  const row = await c.env.DB.prepare("INSERT INTO users (username, pass_hash, salt) VALUES (?, ?, ?) RETURNING id")
    .bind(username, hash, salt).first<{ id: number }>();
  await startSession(c, row!.id);
  return c.json<Me>({ user: { id: row!.id, username }, settings: parseSettings("{}") });
});

auth.post("/login", async (c) => {
  const body = await jsonBody(c);
  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const user = await c.env.DB.prepare("SELECT id, username, pass_hash, salt, settings FROM users WHERE username = ?")
    .bind(username).first<{ id: number; username: string; pass_hash: string; salt: string; settings: string }>();
  // Hash even for unknown users so response time doesn't reveal which usernames exist.
  const { hash } = await hashPassword(password, user?.salt ?? "00".repeat(16));
  if (!user || !safeEqual(hash, user.pass_hash)) throw new HttpError(401, "Wrong username or password");
  await startSession(c, user.id);
  return c.json<Me>({ user: { id: user.id, username: user.username }, settings: parseSettings(user.settings) });
});

auth.post("/logout", async (c) => {
  await endSession(c);
  return c.json({ ok: true });
});

auth.get("/me", requireAuth, async (c) => {
  const userId = c.get("userId");
  const u = await c.env.DB.prepare("SELECT username FROM users WHERE id = ?").bind(userId).first<{ username: string }>();
  if (!u) throw new HttpError(401, "Not logged in");
  return c.json<Me>({ user: { id: userId, username: u.username }, settings: await getSettings(c.env.DB, userId) });
});

/** Change username: {username, password} -> Me */
auth.put("/username", requireAuth, async (c) => {
  const userId = c.get("userId");
  const body = await jsonBody(c);
  const username = validUsername(body.username);
  await checkPassword(c.env.DB, userId, body.password);
  const taken = await c.env.DB.prepare("SELECT 1 FROM users WHERE username = ? AND id != ?").bind(username, userId).first();
  if (taken) throw new HttpError(409, "That username is already taken");
  await c.env.DB.prepare("UPDATE users SET username = ? WHERE id = ?").bind(username, userId).run();
  return c.json<Me>({ user: { id: userId, username }, settings: await getSettings(c.env.DB, userId) });
});

/** Change password: {current, next} -> {ok}. Signs out every other device; this one stays signed in. */
auth.put("/password", requireAuth, async (c) => {
  const userId = c.get("userId");
  const body = await jsonBody(c);
  const next = validPassword(body.next, "New password");
  await checkPassword(c.env.DB, userId, body.current);
  const { hash, salt } = await hashPassword(next);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET pass_hash = ?, salt = ? WHERE id = ?").bind(hash, salt, userId),
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId),
  ]);
  await startSession(c, userId);
  return c.json({ ok: true });
});

/** Delete account: {password} -> {ok}. Removes the user and everything they own, then clears the cookie. */
auth.delete("/account", requireAuth, async (c) => {
  const userId = c.get("userId");
  await checkPassword(c.env.DB, userId, (await jsonBody(c)).password);
  const db = c.env.DB;
  // Explicit child-first deletes (doesn't depend on foreign-key cascades being enforced).
  await db.batch([
    db.prepare("DELETE FROM day_entries WHERE topic_id IN (SELECT id FROM topics WHERE user_id = ?)").bind(userId),
    db.prepare("DELETE FROM event_checks WHERE event_id IN (SELECT id FROM events WHERE user_id = ?)").bind(userId),
    db.prepare("DELETE FROM topics WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM events WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM subjects WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM quick_tasks WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM push_subs WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM users WHERE id = ?").bind(userId),
  ]);
  deleteCookie(c, "sid", { path: "/" });
  return c.json({ ok: true });
});

export default auth;
