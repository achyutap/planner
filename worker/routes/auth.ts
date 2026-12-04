/** /api/auth/* — register, login, logout, me. */
import { Hono } from "hono";
import type { Me } from "../../shared/types";
import { endSession, hashPassword, requireAuth, safeEqual, startSession } from "../auth";
import type { AppEnv } from "../env";
import { getSettings, parseSettings } from "../settings";
import { HttpError, bad, jsonBody, str } from "../validate";

const auth = new Hono<AppEnv>();

function credentials(body: Record<string, unknown>) {
  const username = str(body.username, "Username", 3, 32);
  if (!/^[A-Za-z0-9_.-]+$/.test(username)) bad("Username may only contain letters, digits, '.', '_' and '-'");
  if (typeof body.password !== "string") bad("Password is required");
  const password = body.password as string;
  if (password.length < 8) bad("Password must be at least 8 characters");
  if (password.length > 200) bad("Password must be at most 200 characters");
  return { username, password };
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

export default auth;
