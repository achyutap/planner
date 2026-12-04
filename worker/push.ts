/**
 * Web Push with WebCrypto only:
 *   RFC 8291 — message encryption (aes128gcm content coding, RFC 8188)
 *   RFC 8292 — VAPID (ES256 JWT in the Authorization header)
 * Self-contained (no imports besides types) so scripts/test-push.mjs can load it directly in Node.
 */
import type { PushPayload } from "../shared/types";

const enc = new TextEncoder();

export function b64urlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}

/** HKDF (RFC 5869) with a single expand block, which is all RFC 8291 needs (L <= 32). */
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const prk = await hmac(salt, ikm);
  return (await hmac(prk, concat(info, new Uint8Array([1])))).slice(0, length);
}

/** Imports a P-256 key pair from raw uncompressed public point (65 bytes) + private scalar d (32 bytes). */
export async function importP256KeyPair(publicRaw: Uint8Array, d: Uint8Array, alg: "ECDH" | "ECDSA"): Promise<CryptoKeyPair> {
  if (publicRaw.length !== 65 || publicRaw[0] !== 4 || d.length !== 32) throw new Error("Invalid P-256 key");
  const jwk = { kty: "EC", crv: "P-256", x: b64urlEncode(publicRaw.slice(1, 33)), y: b64urlEncode(publicRaw.slice(33, 65)) };
  const params = { name: alg, namedCurve: "P-256" };
  const privateKey = await crypto.subtle.importKey("jwk", { ...jwk, d: b64urlEncode(d) }, params, false, alg === "ECDH" ? ["deriveBits"] : ["sign"]);
  const publicKey = await crypto.subtle.importKey("jwk", jwk, params, true, alg === "ECDH" ? [] : ["verify"]);
  return { privateKey, publicKey };
}

const RECORD_SIZE = 4096;
const HEADER_LEN = 16 + 4 + 1 + 65; // salt, rs, idlen, keyid
/** Largest plaintext that fits one record and a 4096-byte push message (minus 16-byte GCM tag and delimiter). */
const MAX_PLAINTEXT = RECORD_SIZE - HEADER_LEN - 16 - 1;

/**
 * Encrypts `plaintext` for a subscription (RFC 8291 §3-4). The salt and the application server's
 * ephemeral key pair are random unless injected (only the RFC test vector should inject them).
 */
export async function encryptPayload(
  plaintext: Uint8Array, uaPublic: Uint8Array, authSecret: Uint8Array,
  inject?: { salt: Uint8Array; asKeys: CryptoKeyPair },
): Promise<Uint8Array> {
  if (plaintext.length > MAX_PLAINTEXT) throw new Error(`Push payload too large (${plaintext.length} bytes)`);
  const salt = inject?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const asKeys = inject?.asKeys ?? (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", asKeys.publicKey) as ArrayBuffer);

  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  // Passed via a variable: @cloudflare/workers-types misnames the standard `public` member as `$public`.
  const ecdhParams = { name: "ECDH", public: uaKey };
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits(ecdhParams, asKeys.privateKey, 256));

  // IKM = HKDF(auth_secret, ecdh_secret, "WebPush: info" || 0x00 || ua_public || as_public, 32)
  const keyInfo = concat(enc.encode("WebPush: info\0"), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);

  // Single record: plaintext || 0x02 (last-record delimiter), no padding.
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, concat(plaintext, new Uint8Array([2]))));

  const header = new Uint8Array(HEADER_LEN);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, ciphertext);
}

export interface VapidKeys { publicKey: string; privateKey: string; subject: string }

const signingKeys = new Map<string, Promise<CryptoKeyPair>>();

/** RFC 8292 Authorization header value: `vapid t=<ES256 JWT>, k=<public key>`. */
export async function vapidAuthorization(endpoint: string, vapid: VapidKeys, nowSec = Math.floor(Date.now() / 1000)): Promise<string> {
  let keys = signingKeys.get(vapid.privateKey);
  if (!keys) {
    keys = importP256KeyPair(b64urlDecode(vapid.publicKey), b64urlDecode(vapid.privateKey), "ECDSA");
    signingKeys.set(vapid.privateKey, keys);
  }
  const json = (o: object) => b64urlEncode(enc.encode(JSON.stringify(o)));
  const unsigned = `${json({ typ: "JWT", alg: "ES256" })}.${json({ aud: new URL(endpoint).origin, exp: nowSec + 12 * 3600, sub: vapid.subject })}`;
  // WebCrypto ECDSA returns the raw r||s signature, which is exactly JWS ES256's format.
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, (await keys).privateKey, enc.encode(unsigned)));
  return `vapid t=${unsigned}.${b64urlEncode(sig)}, k=${vapid.publicKey}`;
}

export interface StoredSubscription { endpoint: string; p256dh: string; auth: string }

/**
 * Sends one notification. Returns the push service's HTTP status; 404/410 mean the subscription is gone
 * and the caller should delete it.
 */
export async function sendPush(sub: StoredSubscription, payload: PushPayload, vapid: VapidKeys, ttlSeconds: number): Promise<number> {
  const body = await encryptPayload(enc.encode(JSON.stringify(payload)), b64urlDecode(sub.p256dh), b64urlDecode(sub.auth));
  const res = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: await vapidAuthorization(sub.endpoint, vapid),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(ttlSeconds),
      Urgency: "high",
    },
    body,
  });
  return res.status;
}
