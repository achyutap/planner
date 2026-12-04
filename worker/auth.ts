/** Password hashing (PBKDF2-SHA256) and cookie sessions. */
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "./env";
import { HttpError } from "./validate";

const PBKDF2_ITERATIONS = 100_000; // also the Workers runtime maximum
const SESSION_MS = 60 * 86_400_000; // 60 days
const REFRESH_AFTER_MS = 86_400_000; // slide the expiry at most once a day
const COOKIE = "sid";

const enc = new TextEncoder();

const toHex = (b: ArrayBuffer | Uint8Array) =>
  [...(b instanceof Uint8Array ? b : new Uint8Array(b))].map((x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)));

export async function hashPassword(password: string, saltHex?: string): Promise<{ hash: string; salt: string }> {
  const salt = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS }, key, 256);
  return { hash: toHex(bits), salt: toHex(salt) };
}

/** Constant-time comparison of two equal-length hex strings. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const sha256Hex = async (s: string) => toHex(await crypto.subtle.digest("SHA-256", enc.encode(s)));

/** Plain-http localhost (dev) can't use Secure cookies; everything else gets them. */
function cookieOpts(c: Context, expires: Date) {
  const url = new URL(c.req.url);
  const local = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  return { httpOnly: true, secure: !local, sameSite: "Lax" as const, path: "/", expires };
}

/** Creates a session row (only the token's hash is stored) and sets the cookie. */
export async function startSession(c: Context<AppEnv>, userId: number): Promise<void> {
  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const expires = Date.now() + SESSION_MS;
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND expires_at < ?").bind(userId, Date.now()),
    c.env.DB.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)").bind(await sha256Hex(token), userId, expires),
  ]);
  setCookie(c, COOKIE, token, cookieOpts(c, new Date(expires)));
}

export async function endSession(c: Context<AppEnv>): Promise<void> {
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE token = ?").bind(await sha256Hex(token)).run();
  deleteCookie(c, COOKIE, { path: "/" });
}

/** Requires a valid session; sets c.var.userId and slides the expiry forward. */
export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, COOKIE);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) throw new HttpError(401, "Not logged in");
  const key = await sha256Hex(token);
  const now = Date.now();
  const s = await c.env.DB.prepare("SELECT user_id, expires_at FROM sessions WHERE token = ? AND expires_at > ?")
    .bind(key, now).first<{ user_id: number; expires_at: number }>();
  if (!s) throw new HttpError(401, "Session expired, please log in again");
  if (s.expires_at - now < SESSION_MS - REFRESH_AFTER_MS) {
    const expires = now + SESSION_MS;
    await c.env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE token = ?").bind(expires, key).run();
    setCookie(c, COOKIE, token, cookieOpts(c, new Date(expires)));
  }
  c.set("userId", s.user_id);
  await next();
};
