/** Request validation helpers. Every failure throws HttpError, which index.ts turns into `{error}` JSON. */
import type { Context } from "hono";
import { fmt, parse } from "../shared/dates";

export class HttpError extends Error {
  constructor(public status: 400 | 401 | 404 | 409 | 413, message: string, public extra: Record<string, unknown> = {}) {
    super(message);
  }
}

export function bad(msg: string): never {
  throw new HttpError(400, msg);
}
export function notFound(what: string): never {
  throw new HttpError(404, `${what} not found`);
}

/** Parses the JSON body; must be a plain object. */
export async function jsonBody(c: Context): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    bad("Request body must be valid JSON");
  }
  if (!isObject(body)) bad("Request body must be a JSON object");
  return body as Record<string, unknown>;
}

export function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function str(v: unknown, name: string, min = 0, max = 500): string {
  if (typeof v !== "string") bad(`${name} must be a string`);
  const s = (v as string).trim();
  if (s.length < min) bad(min === 1 ? `${name} is required` : `${name} must be at least ${min} characters`);
  if (s.length > max) bad(`${name} must be at most ${max} characters`);
  return s;
}

export function int(v: unknown, name: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) bad(`${name} must be a whole number from ${min} to ${max}`);
  return v as number;
}

export function bool(v: unknown, name: string): boolean {
  if (typeof v !== "boolean") bad(`${name} must be true or false`);
  return v as boolean;
}

export function oneOf<T extends string>(v: unknown, name: string, options: readonly T[]): T {
  if (!options.includes(v as T)) bad(`${name} must be one of: ${options.join(", ")}`);
  return v as T;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export function isDate(v: unknown): v is string {
  return typeof v === "string" && DATE_RE.test(v) && fmt(parse(v)) === v;
}
export function date(v: unknown, name: string): string {
  if (!isDate(v)) bad(`${name} must be a valid date (YYYY-MM-DD)`);
  return v as string;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export function isTime(v: unknown): v is string {
  return typeof v === "string" && TIME_RE.test(v);
}
export function time(v: unknown, name: string): string {
  if (!isTime(v)) bad(`${name} must be a time in HH:MM (24h) format`);
  return v as string;
}

export function nullable<T>(v: unknown, fn: (v: unknown) => T): T | null {
  return v === null || v === undefined || v === "" ? null : fn(v);
}

export function color(v: unknown, name: string): string {
  if (typeof v !== "string" || !/^#[0-9a-fA-F]{6}$/.test(v)) bad(`${name} must be a hex color like #6366f1`);
  return (v as string).toLowerCase();
}

/** Positive integer id from a path segment. */
export function idParam(v: string | undefined, name = "id"): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) bad(`Invalid ${name}`);
  return n;
}

/** Optional ?from&to date range; both or neither. */
export function rangeQuery(c: Context): { from: string; to: string } | null {
  const from = c.req.query("from");
  const to = c.req.query("to");
  if (!from && !to) return null;
  const r = { from: date(from, "from"), to: date(to, "to") };
  if (r.from > r.to) bad("from must not be after to");
  return r;
}

/** A subject's default daily slot: both times or neither, end after start. */
export function defaultSlot(start: unknown, end: unknown): { default_start: string | null; default_end: string | null } {
  const a = nullable(start, (x) => time(x, "default_start"));
  const b = nullable(end, (x) => time(x, "default_end"));
  if (!a !== !b) bad("Set both a start and an end time for the subject's default slot (or neither)");
  if (a && b && b <= a) bad("The default end time must be after the start time");
  return { default_start: a, default_end: b };
}
