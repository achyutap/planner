/** Worker entry: the JSON API under /api/* (Hono) and the every-minute notification cron. */
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { requireAuth } from "./auth";
import { runCron } from "./cron";
import type { AppEnv, Env } from "./env";
import alarmRoutes from "./routes/alarms";
import authRoutes from "./routes/auth";
import backupRoutes from "./routes/backup";
import devRoutes from "./routes/dev";
import entryRoutes from "./routes/entries";
import eventRoutes from "./routes/events";
import pushRoutes from "./routes/push";
import quickRoutes from "./routes/quick";
import settingsRoutes from "./routes/settings";
import subjectRoutes from "./routes/subjects";
import topicRoutes from "./routes/topics";
import viewRoutes from "./routes/views";
import { HttpError } from "./validate";

const app = new Hono<AppEnv>().basePath("/api");

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message, ...err.extra }, err.status);
  console.error(err);
  return c.json({ error: "Something went wrong on the server" }, 500);
});
app.notFound((c) => c.json({ error: "Not found" }, 404));

// Dev tools exist only when DEV=1 (set in .dev.vars, never in production).
app.use("/dev/*", async (c, next) => (c.env.DEV === "1" ? next() : c.json({ error: "Not found" }, 404)));
app.route("/dev", devRoutes);

app.route("/auth", authRoutes);

// Everything below requires a session.
app.use("*", requireAuth);
app.use("/import", bodyLimit({
  maxSize: 10 * 1024 * 1024,
  onError: () => { throw new HttpError(413, "Backup file is too large (max 10 MB)"); },
}));
app.route("/settings", settingsRoutes);
app.route("/subjects", subjectRoutes);
app.route("/topics", topicRoutes);
app.route("/entries", entryRoutes);
app.route("/events", eventRoutes);
app.route("/quick", quickRoutes);
app.route("/push", pushRoutes);
app.route("/alarms", alarmRoutes);
app.route("/", viewRoutes);
app.route("/", backupRoutes);

export default {
  fetch: app.fetch,
  scheduled(controller, env, ctx) {
    ctx.waitUntil(runCron(env, new Date(controller.scheduledTime)));
  },
} satisfies ExportedHandler<Env>;
