package app.planner.android;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Insets;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * The app window: the live website (same account, same data as on the laptop) plus a bridge
 * (window.PlannerNative, see NativeBridge) for the alarm settings in the website's Settings page.
 */
public class MainActivity extends Activity {
    static final int REQ_FILE = 10, REQ_RINGTONE = 11, REQ_SOUND_FILE = 12, REQ_SAVE = 13, REQ_NOTIF = 14;
    private static final int BG = 0xFF0F1115;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private String pendingSave; // backup text waiting for the user to pick where to save it

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Notifs.ensureChannels(this);
        AlarmScheduler.ensurePeriodicSync(this);

        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        web = new WebView(this);
        web.setBackgroundColor(BG);
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        // Android 15 draws apps edge to edge: keep the page clear of the status bar, nav bar and keyboard.
        if (Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener((View v, WindowInsets insets) -> {
                Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }

        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setSupportZoom(false);
        ws.setUserAgentString(ws.getUserAgentString() + " PlannerApp/" + versionName());
        CookieManager.getInstance().setAcceptCookie(true);

        web.addJavascriptInterface(new NativeBridge(this), "PlannerNative");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());

        if (state != null) web.restoreState(state);
        else web.loadUrl(startUrl(getIntent()));

        askForNotifications();
    }

    private String startUrl(Intent intent) {
        String path = intent == null ? null : intent.getStringExtra("url");
        if (path == null || !path.startsWith("/")) path = "/";
        return Prefs.BASE + path;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent.getStringExtra("url") != null) web.loadUrl(startUrl(intent)); // tapped a notification
    }

    @Override
    protected void onResume() {
        super.onResume();
        AlarmScheduler.syncAsync(this);
        notifyWeb();
    }

    @Override
    protected void onPause() {
        super.onPause();
        Sounds.stopPreview(); // don't keep previewing after leaving the app
        CookieManager.getInstance().flush(); // keep the login for the background sync
        // A change made just before leaving that hasn't reached the alarms yet: finish it in the background.
        if (AlarmScheduler.hasUnsyncedChange()) AlarmScheduler.syncSoonEvenIfClosed(this);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    /** Tells the website that alarm status may have changed (it re-reads PlannerNative.status()). */
    void notifyWeb() {
        if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('planner:native'))", null);
    }

    void askForNotifications() {
        if (Build.VERSION.SDK_INT < 33) return;
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
        Prefs p = new Prefs(this);
        if (p.askedNotifications()) return;
        p.setAskedNotifications();
        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
    }

    /** From Settings: ask again, or open the app's notification settings once Android stops asking. */
    void requestNotifications() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            && shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
            return;
        }
        startSafely(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName()));
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        notifyWeb();
    }

    /* ───────────── sound picking + saving files ───────────── */

    void pickRingtone() {
        Intent i = new Intent(RingtoneManager.ACTION_RINGTONE_PICKER)
            .putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, RingtoneManager.TYPE_ALARM | RingtoneManager.TYPE_NOTIFICATION | RingtoneManager.TYPE_RINGTONE)
            .putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, "Alarm sound")
            .putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false)
            .putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, false);
        startForResultSafely(i, REQ_RINGTONE);
    }

    void pickSoundFile() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*");
        startForResultSafely(i, REQ_SOUND_FILE);
    }

    void saveFile(String name, String mime, String text) {
        pendingSave = text;
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime)
            .putExtra(Intent.EXTRA_TITLE, name);
        startForResultSafely(i, REQ_SAVE);
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        Prefs p = new Prefs(this);
        if (code == REQ_FILE) {
            if (fileCallback != null) fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            fileCallback = null;
        } else if (code == REQ_RINGTONE && result == RESULT_OK && data != null) {
            Uri uri = data.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI);
            if (uri != null) {
                String name = "Phone sound";
                try { name = RingtoneManager.getRingtone(this, uri).getTitle(this); } catch (Exception ignored) {}
                p.setSound("uri:" + uri, name, "ringtone");
                Sounds.preview(this, p.sound());
            }
        } else if (code == REQ_SOUND_FILE && result == RESULT_OK && data != null && data.getData() != null) {
            Uri uri = data.getData();
            try { // keep access to the file after a restart
                getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception ignored) {}
            p.setSound("uri:" + uri, displayName(uri), "file");
            Sounds.preview(this, p.sound());
        } else if (code == REQ_SAVE) {
            if (result == RESULT_OK && data != null && data.getData() != null && pendingSave != null) {
                try (OutputStream os = getContentResolver().openOutputStream(data.getData())) {
                    os.write(pendingSave.getBytes(StandardCharsets.UTF_8));
                    Toast.makeText(this, "Saved", Toast.LENGTH_SHORT).show();
                } catch (Exception e) {
                    Toast.makeText(this, "Couldn't save the file", Toast.LENGTH_LONG).show();
                }
            }
            pendingSave = null;
        }
        notifyWeb();
    }

    private String displayName(Uri uri) {
        try (Cursor c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                String n = c.getString(0);
                if (n != null) return n.replaceFirst("\\.[A-Za-z0-9]{2,4}$", "");
            }
        } catch (Exception ignored) {}
        return "My sound";
    }

    void startSafely(Intent i) {
        try { startActivity(i); } catch (Exception e) {
            Toast.makeText(this, "Couldn't open that screen on this phone", Toast.LENGTH_LONG).show();
        }
    }

    @SuppressWarnings("deprecation")
    private void startForResultSafely(Intent i, int code) {
        try { startActivityForResult(i, code); } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "No app on this phone can do that", Toast.LENGTH_LONG).show();
            if (code == REQ_FILE && fileCallback != null) { fileCallback.onReceiveValue(null); fileCallback = null; }
        }
    }

    void openExternal(String url) {
        startSafely(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
    }

    String versionName() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; }
        catch (Exception e) { return "2"; }
    }

    /* ───────────── web view ───────────── */

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            boolean ours = Uri.parse(Prefs.BASE).getHost().equals(u.getHost());
            String path = u.getPath() == null ? "" : u.getPath();
            if (ours && !path.endsWith(".pdf")) return false; // stay in the app
            openExternal(u.toString()); // other sites and the PDF guide open in the browser
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            CookieManager.getInstance().flush();
            AlarmScheduler.syncAsync(MainActivity.this); // e.g. just signed in
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
            if (req.isForMainFrame()) view.loadDataWithBaseURL(Prefs.BASE, OFFLINE, "text/html", "utf-8", null);
        }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = cb;
            startForResultSafely(params.createIntent(), REQ_FILE);
            return true;
        }
    }

    private static final String OFFLINE = "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'>"
        + "<body style='margin:0;display:grid;place-items:center;height:100vh;background:#0f1115;color:#e9ecf2;font:15px system-ui,sans-serif'>"
        + "<div style='text-align:center;max-width:290px;padding:24px'><p style='font-weight:600;margin:0 0 6px'>You're offline</p>"
        + "<p style='color:#9097a4;margin:0 0 18px;font-size:14px'>Your plan loads when you're back online. Alarms already set still ring.</p>"
        + "<button onclick=\"location.href='" + Prefs.BASE + "/'\" style='height:38px;padding:0 18px;border-radius:10px;border:0;"
        + "background:#9fb1ff;color:#0f1115;font:600 14px system-ui'>Try again</button></div></body>";
}
