/** Worker bindings (wrangler.jsonc vars/secrets + D1) and the Hono app type. */
export interface Env {
  DB: D1Database;
  VAPID_PUBLIC_KEY: string;  // base64url uncompressed P-256 point (65 bytes)
  VAPID_PRIVATE_KEY: string; // base64url private scalar d (32 bytes)
  VAPID_SUBJECT: string;     // "mailto:..." or "https://..."
  DEV?: string;              // "1" enables /api/dev/* (set in .dev.vars only)
}

export type AppEnv = { Bindings: Env; Variables: { userId: number } };
