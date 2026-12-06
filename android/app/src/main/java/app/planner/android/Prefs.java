package app.planner.android;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The phone's alarm settings, stored on the device (the website keeps the plan and which reminder types
 * are on; this decides how they ring on this phone).
 */
final class Prefs {
    /** The live website the app shows and syncs with. */
    static final String BASE = "https://planner.achyuta.workers.dev";

    /** Reminder kinds sent by GET /api/alarms (see shared/types.ts AlarmItem). */
    static final String[] KINDS = {"pre", "nag", "event", "checkin", "prep", "digest"};

    /** Built-in sounds in res/raw. */
    static final String[][] SOUNDS = {
        {"builtin:chime", "Chime"},
        {"builtin:beep", "Beeper"},
        {"builtin:bell", "Bell"},
        {"builtin:pulse", "Pulse"},
        {"system", "Default"},
    };

    private static final String FILE = "planner";

    private final SharedPreferences sp;

    Prefs(Context c) {
        sp = c.getApplicationContext().getSharedPreferences(FILE, Context.MODE_PRIVATE);
    }

    // ── how it rings ──
    boolean enabled() { return sp.getBoolean("enabled", true); }
    int durationSec() { return clamp(sp.getInt("durationSec", 8), 1, 60); }
    boolean vibrate() { return sp.getBoolean("vibrate", true); }
    /** Lowest alarm volume to ring at, in percent (raised just for the ring, then put back). 0 = leave as is. */
    int minVolume() { return clamp(sp.getInt("minVolume", 60), 0, 100); }
    String sound() { return sp.getString("sound", "builtin:chime"); }
    String soundName() { return sp.getString("soundName", "Chime"); }

    /** Whether reminders of this kind ring (true) or arrive as a normal notification (false). */
    boolean rings(String kind) {
        boolean def = "pre".equals(kind) || "nag".equals(kind) || "event".equals(kind);
        return sp.getBoolean("ring_" + kind, def);
    }

    void setSound(String id, String name) {
        sp.edit().putString("sound", id).putString("soundName", name).apply();
    }

    // ── sync state ──
    long lastSync() { return sp.getLong("lastSync", 0); }
    String lastError() { return sp.getString("lastError", ""); }
    boolean signedOut() { return sp.getBoolean("signedOut", false); }
    String scheduled() { return sp.getString("scheduled", "[]"); }

    void saveSync(String scheduledJson, String error, boolean signedOut) {
        SharedPreferences.Editor e = sp.edit().putString("lastError", error == null ? "" : error).putBoolean("signedOut", signedOut);
        if (scheduledJson != null) e.putString("scheduled", scheduledJson).putLong("lastSync", System.currentTimeMillis());
        e.apply();
    }

    /** Updates the scheduled list without counting it as a successful sync. */
    void saveScheduledOnly(String scheduledJson) { sp.edit().putString("scheduled", scheduledJson).apply(); }

    boolean askedNotifications() { return sp.getBoolean("askedNotif", false); }
    void setAskedNotifications() { sp.edit().putBoolean("askedNotif", true).apply(); }

    /** All settings as JSON for the website's settings screen. */
    JSONObject toJson() throws JSONException {
        JSONObject o = new JSONObject();
        o.put("enabled", enabled());
        o.put("durationSec", durationSec());
        o.put("vibrate", vibrate());
        o.put("minVolume", minVolume());
        o.put("sound", sound());
        o.put("soundName", soundName());
        JSONObject ring = new JSONObject();
        for (String k : KINDS) ring.put(k, rings(k));
        o.put("ring", ring);
        JSONArray sounds = new JSONArray();
        for (String[] s : SOUNDS) sounds.put(new JSONObject().put("id", s[0]).put("name", s[1]));
        o.put("sounds", sounds);
        return o;
    }

    /** Applies the fields present in `o` (from the website's settings screen). */
    void update(JSONObject o) {
        SharedPreferences.Editor e = sp.edit();
        if (o.has("enabled")) e.putBoolean("enabled", o.optBoolean("enabled", true));
        if (o.has("durationSec")) e.putInt("durationSec", clamp(o.optInt("durationSec", 8), 1, 60));
        if (o.has("vibrate")) e.putBoolean("vibrate", o.optBoolean("vibrate", true));
        if (o.has("minVolume")) e.putInt("minVolume", clamp(o.optInt("minVolume", 60), 0, 100));
        if (o.has("sound")) {
            String id = o.optString("sound");
            for (String[] s : SOUNDS) if (s[0].equals(id)) e.putString("sound", id).putString("soundName", s[1]);
        }
        JSONObject ring = o.optJSONObject("ring");
        if (ring != null) for (String k : KINDS) if (ring.has(k)) e.putBoolean("ring_" + k, ring.optBoolean(k));
        e.apply();
    }

    private static int clamp(int v, int lo, int hi) { return Math.max(lo, Math.min(hi, v)); }
}
