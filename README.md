# Planner

A study planner: calendar, timetable, to-do list and study journal in one. Plan subjects split into topics,
see your day as a timeline, get reminders, and track what you actually did.

- **Laptop:** the website, for planning and editing.
- **Phone:** the Android app (or the website installed as an app), for reminders and ticking tasks off.
- One account, one database: everything syncs.

**Live:** https://planner.achyuta.workers.dev

## Features

- **Today:** the day as a timeline with start/end times, a live "now" marker, carried-over tasks, deadlines and weekly items.
- **Calendar, Subjects, Deadlines, Progress** tabs; topics spread over days with skip-days and time slots.
- **Reminders:** daily task list, heads-up before a slot, nudge if not started, check-in when it ends, deadline prep.
  Done / Partial / Skip right from the notification.
- **Android app alarms:** reminders ring on the alarm sound for a few seconds, even on silent or Do Not Disturb,
  then stop by themselves. Built-in or your own sounds; nothing is added to the Clock app.
- Backup / restore (JSON), light and dark themes, guided tour, PDF user guide.

## Stack

| Part | Tech |
|---|---|
| Web app | React 19, TypeScript, Tailwind v4, Vite (installable PWA) |
| API + scheduler | Cloudflare Worker (Hono), cron trigger every minute |
| Database | Cloudflare D1 (SQLite) |
| Web notifications | Web Push (VAPID), sent by the cron |
| Android app | Plain Java: WebView of the live site + exact alarms (`android/`), built by GitHub Actions |

```
src/         React app (tabs: Today, Calendar, Subjects, Deadlines, Progress, Settings)
worker/      Cloudflare Worker: /api/* routes, auth, push, cron, /api/alarms for the Android app
shared/      API types + date helpers used by both sides
migrations/  D1 schema
public/      service worker, manifest, icons, PDF guide, /logo-test.html
android/     Android app (v2): alarms that ring through silent + DND
scripts/     API tests, demo data, VAPID keys, push test, old-URL redirect worker
docs/        source of the PDF user guide
```

## Run locally

```bash
npm install
node scripts/gen-vapid.mjs     # once: creates .dev.vars with push keys
npm run db:local               # create local database tables
npm run dev                    # http://localhost:5173
```

Useful scripts:

```bash
node scripts/api-test.mjs http://localhost:5173   # API test suite (creates and deletes qa_* users)
node scripts/seed-demo.mjs                        # local demo account: demo / demo-pass-123
```

## Deploy the website (Cloudflare, free plan)

One-time:

```bash
npx wrangler login
npx wrangler d1 create planner-db           # put the printed database_id in wrangler.jsonc
npm run db:remote                           # create tables in the cloud database
npx wrangler secret put VAPID_PUBLIC_KEY    # values from .dev.vars
npx wrangler secret put VAPID_PRIVATE_KEY
```

Every deploy:

```bash
npm run db:remote    # only when migrations/ changed
npm run deploy
```

The old address `study-planner.achyuta.workers.dev` redirects to the new one
(`scripts/old-url-redirect`, deploy with `npx wrangler deploy -c scripts/old-url-redirect/wrangler.jsonc`).

## Android app

Built on GitHub, so nothing has to be installed locally.

- Push a change under `android/` to `main` (or run **Actions → Android app → Run workflow**).
- The workflow (`.github/workflows/android.yml`) builds a signed APK and publishes it under **Releases**.
- On the phone: download the `.apk` from the latest release and open it (allow "install unknown apps" once).
  Then open **Settings → Phone alarms** in the app, fix anything marked ⚠, and tap **Test alarm**.

Signing: the workflow reads these repository secrets (Settings → Secrets and variables → Actions):

| Secret | Value |
|---|---|
| `PLANNER_KEYSTORE_B64` | the release keystore (`.jks`), base64-encoded |
| `PLANNER_KEYSTORE_PASSWORD` | keystore password |
| `PLANNER_KEY_ALIAS` | key alias |
| `PLANNER_KEY_PASSWORD` | key password |

Every release must be signed with the same keystore, or phones refuse the update. Keep it out of the repo
and backed up.

How the alarms work: the app fetches the next 48 hours of reminders from `GET /api/alarms`, schedules
each with `AlarmManager.setAlarmClock` (exact, works in Doze), and re-syncs every 15 minutes, after every
change in the app, and after a reboot. A due reminder plays on the **alarm** audio stream, which silent
mode doesn't mute and Do Not Disturb lets through by default, raises the alarm volume to a minimum if needed,
then stops after the set duration.

## Phone setup without the app (web push)

1. Open the site in **Chrome** → ⋮ menu → **Install app**.
2. In the installed app: **Settings → Notifications → Enable on this device**.
3. Android Settings → Apps → Planner → Battery → **Unrestricted**.

Web push notifications follow silent mode and Do Not Disturb; use the Android app for reminders that ring.
