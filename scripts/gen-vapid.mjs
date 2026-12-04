// Generates a VAPID (P-256) key pair and stores it in .dev.vars for local dev.
//   node scripts/gen-vapid.mjs          -> creates keys only if .dev.vars has none
//   node scripts/gen-vapid.mjs --force  -> replaces existing keys (existing push subscriptions stop working)
// Then prints the commands to install the same keys as production secrets.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const file = fileURLToPath(new URL("../.dev.vars", import.meta.url));
const force = process.argv.includes("--force");
const lines = existsSync(file) ? readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim() !== "") : [];
const get = (k) => lines.find((l) => l.startsWith(`${k}=`))?.slice(k.length + 1);
const set = (k, v) => {
  const i = lines.findIndex((l) => l.startsWith(`${k}=`));
  if (i >= 0) lines[i] = `${k}=${v}`;
  else lines.push(`${k}=${v}`);
};

let publicKey = get("VAPID_PUBLIC_KEY");
let privateKey = get("VAPID_PRIVATE_KEY");
if (!publicKey || !privateKey || force) {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)); // 0x04 || x || y
  publicKey = Buffer.from(raw).toString("base64url");
  privateKey = jwk.d; // already base64url
  set("VAPID_PUBLIC_KEY", publicKey);
  set("VAPID_PRIVATE_KEY", privateKey);
  console.log(`Wrote new VAPID keys to ${file}`);
} else {
  console.log(`${file} already has VAPID keys (use --force to replace them)`);
}
if (get("DEV") === undefined) set("DEV", "1"); // enables /api/dev/* locally; never set DEV in production
writeFileSync(file, lines.join("\n") + "\n");

console.log("\nInstall the keys in production with:");
console.log(`  echo ${publicKey} | npx wrangler secret put VAPID_PUBLIC_KEY`);
console.log(`  echo ${privateKey} | npx wrangler secret put VAPID_PRIVATE_KEY`);
console.log("and set VAPID_SUBJECT (mailto: or https: contact) in wrangler.jsonc vars.");
