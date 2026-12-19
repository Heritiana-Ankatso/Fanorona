package mg.fanorona.app;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.IOException;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;

/**
 * In-app updates for the sideloaded APK. The web code finds a newer GitHub release and asks the
 * person; this plugin downloads that release's APK into the app's cache and hands it to the
 * system installer, which shows its own confirmation. Nothing is installed without the person.
 *
 * Partial updates: when a release changes only web code (its web-manifest.json has the same native
 * fingerprint as this APK), webPlan / webDownload / webApply fetch just the changed files of the web
 * app into a new folder, keep the unchanged ones, and switch the app to it (see WebBundle, WebUpdates).
 */
@CapacitorPlugin(name = "Updater")
public class UpdaterPlugin extends Plugin {
    private static final String APK_NAME = "Fanorona-update.apk";
    private static final String ALLOWED_PREFIX = "https://github.com/Heritiana-Ankatso/Fanorona/releases/download/";

    private File apkFile() {
        File dir = new File(getContext().getCacheDir(), "updates");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        return new File(dir, APK_NAME);
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            PackageInfo p = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            ret.put("versionName", p.versionName);
            ret.put("versionCode", Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode);
        } catch (Exception e) {
            ret.put("versionName", "");
            ret.put("versionCode", 0);
        }
        ret.put("canInstall", canInstall());
        WebUpdates.Manifest own = WebUpdates.builtIn(getContext());
        ret.put("native", own != null ? own.nativeHash : "");
        File live = WebUpdates.current(getContext());
        WebUpdates.Manifest run = live != null ? WebUpdates.running(getContext()) : null;
        ret.put("webVersion", run != null ? run.version : "");
        call.resolve(ret);
    }

    private boolean canInstall() {
        return Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls();
    }

    /** Downloads { url } (a release asset of this repository only) and reports "progress" events. */
    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith(ALLOWED_PREFIX) || !url.endsWith(".apk")) {
            call.reject("Not a Fanorona release download");
            return;
        }
        call.setKeepAlive(true);
        new Thread(() -> {
            File out = apkFile();
            File part = new File(out.getPath() + ".part");
            HttpURLConnection conn = null;
            try {
                conn = connect(url);
                long total = conn.getContentLengthLong();
                long done = 0;
                long lastReport = 0;
                try (InputStream in = conn.getInputStream(); OutputStream os = new FileOutputStream(part)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        os.write(buf, 0, n);
                        done += n;
                        if (done - lastReport > 128 * 1024 || done == total) {
                            lastReport = done;
                            JSObject ev = new JSObject();
                            ev.put("done", done);
                            ev.put("total", total);
                            notifyListeners("progress", ev);
                        }
                    }
                }
                if (total > 0 && done != total) throw new Exception("Download incomplete");
                //noinspection ResultOfMethodCallIgnored
                out.delete();
                if (!part.renameTo(out)) throw new Exception("Could not save the download");
                JSObject ret = new JSObject();
                ret.put("bytes", done);
                call.resolve(ret);
            } catch (Exception e) {
                //noinspection ResultOfMethodCallIgnored
                part.delete();
                call.reject(e.getMessage() != null ? e.getMessage() : "Download failed");
            } finally {
                if (conn != null) conn.disconnect();
                call.setKeepAlive(false);
            }
        }).start();
    }


    /** GET with GitHub's redirect to its file host followed (https only, at most 5 hops); throws unless 200. */
    private static HttpURLConnection connect(String url) throws Exception {
        URL u = new URL(url);
        for (int i = 0; i < 6; i++) {
            HttpURLConnection conn = (HttpURLConnection) u.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            int code = conn.getResponseCode();
            if (code >= 300 && code < 400) {
                URL next = new URL(u, conn.getHeaderField("Location"));
                conn.disconnect();
                if (!"https".equals(next.getProtocol())) throw new Exception("Insecure redirect");
                u = next;
                continue;
            }
            if (code != 200) {
                conn.disconnect();
                throw new Exception("HTTP " + code);
            }
            return conn;
        }
        throw new Exception("Too many redirects");
    }

    // ------------------------------------------------------------ partial (web) updates

    private static final String MANIFEST_SUFFIX = "/" + WebBundle.MANIFEST;
    private final Object lock = new Object();
    private boolean webBusy;
    private String planUrl;
    private WebUpdates.Manifest planManifest;
    private WebBundle.Plan plan;
    private String planId;
    private File ready;

    /**
     * Compares a release's web-manifest.json { url } with the running bundle. Resolves { possible,
     * reason, version, downloadBytes, downloadFiles, keptFiles, removedFiles, totalBytes }. reason is
     * "ok", "native" (the release changes native code: full APK), "old-apk" (this APK predates partial
     * updates), "failed-before" (this bundle did not start last time) or "same".
     */
    @PluginMethod
    public void webPlan(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith(ALLOWED_PREFIX) || !url.endsWith(MANIFEST_SUFFIX)) {
            call.reject("Not a Fanorona release manifest");
            return;
        }
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                conn = connect(url);
                WebUpdates.Manifest next = new WebUpdates.Manifest(WebUpdates.readAll(conn.getInputStream(), 1 << 20));
                JSObject ret = new JSObject();
                ret.put("version", next.version);
                ret.put("totalBytes", 0);
                WebUpdates.Manifest own = WebUpdates.builtIn(getContext());
                String id = WebBundle.id(next.bytes);
                File live = WebUpdates.current(getContext());
                String reason;
                if (own == null) reason = "old-apk";
                else if ("unknown".equals(next.nativeHash) || !next.nativeHash.equals(own.nativeHash)) reason = "native";
                else if (id.equals(WebUpdates.bad(getContext()))) reason = "failed-before";
                else if (live != null && live.getName().equals(id)) reason = "same";
                else reason = "ok";
                ret.put("reason", reason);
                ret.put("possible", "ok".equals(reason));
                if ("ok".equals(reason)) {
                    WebUpdates.Manifest run = WebUpdates.running(getContext());
                    WebBundle.Plan p = WebBundle.plan(run != null ? run.files : new HashMap<String, WebBundle.Entry>(), next.files);
                    synchronized (lock) {
                        planUrl = url;
                        planManifest = next;
                        plan = p;
                        planId = id;
                        ready = null;
                    }
                    ret.put("downloadBytes", p.downloadBytes);
                    ret.put("downloadFiles", p.download.size());
                    ret.put("keptFiles", p.keep.size());
                    ret.put("removedFiles", p.removed.size());
                    ret.put("totalBytes", p.totalBytes);
                }
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Could not read the release");
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    /** Downloads what the last webPlan needs, with "progress" events; resumes an interrupted attempt. */
    @PluginMethod
    public void webDownload(PluginCall call) {
        final String url;
        final WebUpdates.Manifest next;
        final WebBundle.Plan p;
        final String id;
        synchronized (lock) {
            if (plan == null || webBusy) {
                call.reject(plan == null ? "Nothing planned" : "Already downloading");
                return;
            }
            webBusy = true;
            url = planUrl;
            next = planManifest;
            p = plan;
            id = planId;
        }
        call.setKeepAlive(true);
        new Thread(() -> {
            try {
                String base = url.substring(0, url.length() - WebBundle.MANIFEST.length());
                File root = WebUpdates.root(getContext());
                File staging = new File(root, id + ".part");
                WebUpdates.Manifest own = WebUpdates.builtIn(getContext());
                Map<String, WebBundle.Source> extras = WebUpdates.extras(getContext(), own);
                WebBundle.build(p, next.files, next.bytes, WebUpdates.runningSource(getContext()),
                    sha -> {
                        try {
                            return connect(base + "web-" + sha).getInputStream();
                        } catch (IOException e) {
                            throw e;
                        } catch (Exception e) {
                            throw new IOException(e.getMessage());
                        }
                    },
                    extras, staging, (done, total) -> {
                        JSObject ev = new JSObject();
                        ev.put("done", done);
                        ev.put("total", total);
                        notifyListeners("progress", ev);
                    });
                File dir = new File(root, id);
                if (dir.exists() && !dir.equals(WebUpdates.current(getContext()))) WebBundle.deleteTree(dir);
                if (!dir.exists() && !staging.renameTo(dir)) throw new IOException("Could not save the update");
                synchronized (lock) {
                    ready = dir;
                }
                JSObject ret = new JSObject();
                ret.put("bytes", p.downloadBytes);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Download failed");
            } finally {
                synchronized (lock) {
                    webBusy = false;
                }
                call.setKeepAlive(false);
            }
        }).start();
    }

    /** Switches to the downloaded bundle: the page reloads into the new version (games are kept in storage). */
    @PluginMethod
    public void webApply(PluginCall call) {
        File dir;
        synchronized (lock) {
            dir = ready;
        }
        if (dir == null || !new File(dir, WebBundle.MANIFEST).isFile()) {
            call.reject("Nothing downloaded yet");
            return;
        }
        WebUpdates.startTrial(getContext(), dir);
        call.resolve();
        getActivity().runOnUiThread(() -> getBridge().setServerBasePath(dir.getPath()));
    }

    /**
     * The page has started: keeps the running bundle, deletes the other bundle folders and a
     * downloaded APK that is already installed. Resolves { removed }.
     */
    @PluginMethod
    public void webReady(PluginCall call) {
        String staging;
        synchronized (lock) {
            staging = webBusy && planId != null ? planId + ".part" : null;
        }
        int removed = WebUpdates.confirm(getContext(), staging);
        File apk = apkFile();
        if (apk.exists()) {
            try {
                PackageInfo got = getContext().getPackageManager().getPackageArchiveInfo(apk.getPath(), 0);
                PackageInfo mine = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
                long gotCode = got == null ? -1 : (Build.VERSION.SDK_INT >= 28 ? got.getLongVersionCode() : got.versionCode);
                long myCode = Build.VERSION.SDK_INT >= 28 ? mine.getLongVersionCode() : mine.versionCode;
                if (gotCode <= myCode && apk.delete()) removed++;
            } catch (Exception ignored) {
                // keep it
            }
        }
        JSObject ret = new JSObject();
        ret.put("removed", removed);
        call.resolve(ret);
    }

    /**
     * Opens the system installer for the downloaded APK. If Android first needs the person to allow
     * this app to install apps, opens that setting instead and resolves { needsPermission: true }.
     */
    @PluginMethod
    public void install(PluginCall call) {
        File apk = apkFile();
        JSObject ret = new JSObject();
        if (!apk.exists()) {
            call.reject("Nothing downloaded yet");
            return;
        }
        try {
            if (!canInstall()) {
                Intent s = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
                s.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(s);
                ret.put("needsPermission", true);
                call.resolve(ret);
                return;
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            ret.put("needsPermission", false);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage() != null ? e.getMessage() : "Could not open the installer");
        }
    }

    /** Opens a link in the browser, e.g. the release page when installing in the app fails. */
    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("Bad link");
            return;
        }
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("No browser");
        }
    }
}
