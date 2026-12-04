# Study Planner

A calendar + timetable + to-do + study journal app. Plan subjects (calendar columns) split into topics,
get phone reminders, track what you did each day.

- **Laptop:** use it as a website (planning, editing).
- **Phone:** install it as an app (reminders, ticking tasks off).
- Everything syncs through one Cloudflare backend.

## Stack

| Part | Tech |
|---|---|
| App | React 19, TypeScript, Tailwind v4, Vite (installable PWA) |
| API + scheduler | Cloudflare Worker (Hono) with a cron trigger every minute |
| Database | Cloudflare D1 (SQLite) |
| Notifications | Web Push (VAPID), sent by the cron |

```
shared/      API contract (types.ts) + date helpers used by both sides
worker/      Cloudflare Worker: /api/* routes, auth, push, cron
migrations/  D1 schema
src/         React app (tabs: Today, Calendar, Subjects, Deadlines, Progress, Settings)
public/      service worker, manifest, icons
scripts/     helper scripts (VAPID key generation, push self-test)
```

## Run locally

```bash
npm install
node scripts/gen-vapid.mjs     # once: creates .dev.vars with push keys
npm run db:local               # create local database tables
npm run dev                    # http://localhost:5173
```

## Deploy to Cloudflare (free)

One-time:

```bash
npx wrangler login                          # opens browser → click Allow
npx wrangler d1 create planner-db           # copy the printed database_id into wrangler.jsonc
npm run db:remote                           # create tables in the cloud database
npx wrangler secret put VAPID_PUBLIC_KEY    # paste values from .dev.vars
npx wrangler secret put VAPID_PRIVATE_KEY
```

Every deploy:

```bash
npm run deploy
```

The app is then live at `https://study-planner.<your-subdomain>.workers.dev`.

## Phone setup (Android)

1. Open the site in **Chrome** → ⋮ menu → **Install app**.
2. Open the installed app → **Settings** tab → **Enable notifications** → Allow.
3. Android Settings → Apps → Planner (or Chrome) → Battery → **Unrestricted** (prevents delayed reminders).
4. Optional: Do Not Disturb → Apps → add Planner so reminders show during DND.
