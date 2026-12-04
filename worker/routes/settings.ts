/** /api/settings */
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { applySettingsPatch, getSettings, saveSettings } from "../settings";
import { jsonBody } from "../validate";

const settings = new Hono<AppEnv>();

settings.get("/", async (c) => c.json(await getSettings(c.env.DB, c.get("userId"))));

settings.put("/", async (c) => {
  const userId = c.get("userId");
  const next = applySettingsPatch(await getSettings(c.env.DB, userId), await jsonBody(c));
  await saveSettings(c.env.DB, userId, next);
  return c.json(next);
});

export default settings;
