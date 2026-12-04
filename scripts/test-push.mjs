// Self-test for worker/push.ts (run: node scripts/test-push.mjs; Node >= 22.18 loads .ts directly).
//  1. RFC 8291 Appendix A test vector: fixed keys + salt must give the exact published ciphertext.
//  2. Round trip: encrypt with worker/push.ts, decrypt with an independent node:crypto implementation.
//  3. VAPID: the JWT signature verifies with node:crypto against the public key.
import nodeCrypto from "node:crypto";
import { b64urlDecode, b64urlEncode, encryptPayload, importP256KeyPair, vapidAuthorization } from "../worker/push.ts";

let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "\n      " + detail}`);
  if (!ok) failed++;
};

// ── 1. RFC 8291 Appendix A ──
const V = {
  plaintext: "When I grow up, I want to be a watermelon",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  asPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  expected:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" +
    "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" +
    "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};
const asKeys = await importP256KeyPair(b64urlDecode(V.asPublic), b64urlDecode(V.asPrivate), "ECDH");
const vectorOut = await encryptPayload(new TextEncoder().encode(V.plaintext), b64urlDecode(V.uaPublic), b64urlDecode(V.auth), {
  salt: b64urlDecode(V.salt), asKeys,
});
check("RFC 8291 Appendix A ciphertext matches", b64urlEncode(vectorOut) === V.expected, b64urlEncode(vectorOut));

// ── 2. Independent decrypt (node:crypto ECDH/HKDF/AES-GCM) ──
function decrypt(body, uaEcdh, authSecret) {
  const salt = body.subarray(0, 16);
  const rs = body.readUInt32BE(16);
  const idlen = body[20];
  const asPublic = body.subarray(21, 21 + idlen);
  const ct = body.subarray(21 + idlen);
  if (rs !== 4096 || ct.length > rs) throw new Error("bad header");
  const secret = uaEcdh.computeSecret(asPublic);
  const uaPublic = uaEcdh.getPublicKey();
  const ikm = Buffer.from(nodeCrypto.hkdfSync("sha256", secret, authSecret, Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]), 32));
  const cek = Buffer.from(nodeCrypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(nodeCrypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const d = nodeCrypto.createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(ct.subarray(ct.length - 16));
  const padded = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  let end = padded.length - 1;
  while (end >= 0 && padded[end] === 0) end--;
  if (padded[end] !== 2) throw new Error("missing last-record delimiter");
  return padded.subarray(0, end).toString("utf8");
}
const ua = nodeCrypto.createECDH("prime256v1");
ua.generateKeys();
const authSecret = nodeCrypto.randomBytes(16);
const message = JSON.stringify({ title: "📋 Today's plan", body: "⬜ OS · Deadlocks — 6:00 PM\n".repeat(40), tag: "t" });
const body = await encryptPayload(new TextEncoder().encode(message), new Uint8Array(ua.getPublicKey()), new Uint8Array(authSecret));
let roundTrip = "";
try { roundTrip = decrypt(Buffer.from(body), ua, authSecret); } catch (e) { roundTrip = String(e); }
check("Round trip decrypts with independent implementation", roundTrip === message, roundTrip.slice(0, 120));
check("Encrypted message fits in 4096 bytes", body.length <= 4096, `${body.length} bytes`);

// ── 3. VAPID JWT ──
const vapidEcdh = nodeCrypto.createECDH("prime256v1");
vapidEcdh.generateKeys();
const vapid = { publicKey: b64urlEncode(vapidEcdh.getPublicKey()), privateKey: b64urlEncode(vapidEcdh.getPrivateKey()), subject: "mailto:test@example.com" };
const header = await vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc", vapid, 1_700_000_000);
const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
check("Authorization header shape", !!m && m[4] === vapid.publicKey, header);
if (m) {
  const claims = JSON.parse(Buffer.from(m[2], "base64url").toString());
  check("JWT claims", claims.aud === "https://fcm.googleapis.com" && claims.exp === 1_700_000_000 + 43200 && claims.sub === vapid.subject, JSON.stringify(claims));
  const pub = vapidEcdh.getPublicKey();
  const key = nodeCrypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x: b64urlEncode(pub.subarray(1, 33)), y: b64urlEncode(pub.subarray(33)) }, format: "jwk" });
  const ok = nodeCrypto.verify("sha256", Buffer.from(`${m[1]}.${m[2]}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(m[3], "base64url"));
  check("JWT ES256 signature verifies", ok);
}

console.log(failed ? `\n${failed} check(s) failed` : "\nAll push checks passed");
process.exit(failed ? 1 : 0);
