package app.planner.android;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import java.util.Locale;

/**
 * Phone makers that stop background apps (and so their alarms) unless the app is allowed to "auto-start"
 * or run in the background. Opens the maker's own screen for that when it exists, else the app's settings.
 * Component names are the known screens per brand; missing ones are skipped.
 */
final class Oem {
    private static final String[][] SCREENS = {
        // Xiaomi / Redmi / POCO (MIUI, HyperOS)
        {"com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"},
        {"com.miui.powerkeeper", "com.miui.powerkeeper.ui.HiddenAppsConfigActivity"},
        // Oppo / Realme / OnePlus (ColorOS)
        {"com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"},
        {"com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"},
        {"com.oplus.safecenter", "com.oplus.safecenter.permission.startup.StartupAppListActivity"},
        {"com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"},
        {"com.coloros.oppoguardelf", "com.coloros.powermanager.fuelgaue.PowerUsageModelActivity"},
        {"com.oneplus.security", "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity"},
        // Vivo / iQOO
        {"com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"},
        {"com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager"},
        {"com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"},
        // Huawei / Honor
        {"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
        {"com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity"},
        {"com.hihonor.systemmanager", "com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
        // Samsung (Battery > Background usage limits)
        {"com.samsung.android.lool", "com.samsung.android.sm.battery.ui.BatteryActivity"},
        {"com.samsung.android.sm", "com.samsung.android.sm.battery.ui.BatteryActivity"},
        // Asus, Lenovo, Meizu, Letv, Tecno / Infinix / itel (Transsion)
        {"com.asus.mobilemanager", "com.asus.mobilemanager.powersaver.PowerSaverSettings"},
        {"com.asus.mobilemanager", "com.asus.mobilemanager.autostart.AutoStartActivity"},
        {"com.lenovo.security", "com.lenovo.security.purebackground.PureBackgroundActivity"},
        {"com.meizu.safe", "com.meizu.safe.security.SHOW_APPSEC"},
        {"com.letv.android.letvsafe", "com.letv.android.letvsafe.AutobootManageActivity"},
        {"com.transsion.phonemaster", "com.cyin.himgr.autostart.AutoStartActivity"},
    };

    private Oem() {}

    static String maker() {
        return Build.MANUFACTURER == null ? "" : Build.MANUFACTURER.toLowerCase(Locale.ROOT);
    }

    /** True for brands known to stop background apps (shown as a step in Settings). */
    static boolean aggressive() {
        String m = maker();
        for (String b : new String[]{"xiaomi", "redmi", "poco", "oppo", "realme", "oneplus", "vivo", "iqoo", "huawei",
            "honor", "samsung", "asus", "lenovo", "meizu", "letv", "tecno", "infinix", "itel", "nokia", "motorola"}) {
            if (m.contains(b)) return true;
        }
        return false;
    }

    /** Opens the maker's auto-start / background screen, or the app's settings page. */
    static void openAutostart(Activity a) {
        for (String[] s : SCREENS) {
            Intent i = new Intent().setComponent(new ComponentName(s[0], s[1])).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try { // starting it directly works even where Android 11+ hides other apps from lookups
                a.startActivity(i);
                return;
            } catch (Exception ignored) { // not on this phone / not exported: try the next one
            }
        }
        openAppSettings(a);
    }

    static void openAppSettings(Activity a) {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + a.getPackageName()));
        try { a.startActivity(i); } catch (Exception ignored) {}
    }

    /** dontkillmyapp.com has step-by-step pages per brand. */
    static String guideUrl() {
        String m = maker();
        if (m.contains("redmi") || m.contains("poco")) m = "xiaomi";
        if (m.contains("iqoo")) m = "vivo";
        if (m.contains("honor")) m = "huawei";
        return "https://dontkillmyapp.com/" + (m.isEmpty() ? "" : m);
    }
}
