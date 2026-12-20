package mg.fanorona.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.AssetManager;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import org.json.JSONObject;

/**
 * Where web bundles live and which one runs.
 *
 * The APK carries a bundle in its assets (public/). A web update is a folder in files/web-bundles/,
 * served by Capacitor in place of the assets (its "server base path", kept in the CapWebViewSettings
 * preferences, which Capacitor itself clears when a new APK is installed). A new bundle runs on trial:
 * if the page never says it started (webReady), the next launch goes back to the previous bundle.
 */
final class WebUpdates {
    private WebUpdates() {}

    static final String PREFS = "FanoronaWebUpdates";
    private static final String CAP_PREFS = "CapWebViewSettings"; // com.getcapacitor.plugin.WebView.WEBVIEW_PREFS_NAME
    private static final String CAP_PATH = "serverBasePath"; // com.getcapacitor.plugin.WebView.CAP_SERVER_PATH
    private static final String STATE = "state"; // "trying" between a switch and the new page's webReady
    private static final String TRIAL = "trial"; // the bundle on trial
    private static final String PREVIOUS = "previous"; // what ran before it ("" = the APK's own bundle)
    static final String BAD = "bad"; // a bundle that failed to start: not offered again

    static {
        // Unchanged files of a downloaded bundle are hard links to the previous one: no extra space.
        WebBundle.linker = (src, target) -> android.system.Os.link(src.getPath(), target.getPath());
    }

    static File root(Context c) {
        return new File(c.getFilesDir(), "web-bundles");
    }

    /** The folder Capacitor serves, when it is one of ours; null when the APK's own bundle runs. */
    static File current(Context c) {
        String p = c.getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE).getString(CAP_PATH, "");
        if (p == null || p.isEmpty()) return null;
        File f = new File(p);
        File r = root(c);
        if (!f.isDirectory() || !r.equals(f.getParentFile()) || !new File(f, WebBundle.MANIFEST).isFile()) return null;
        return f;
    }

    /**
     * Called by MainActivity before Capacitor starts: a bundle that was switched to but never reported
     * that it started is dropped, and the previous one runs again.
     */
    static void bootCheck(Context c) {
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (!"trying".equals(p.getString(STATE, ""))) return;
        String trial = p.getString(TRIAL, "");
        String previous = p.getString(PREVIOUS, "");
        File prev = previous.isEmpty() ? null : new File(root(c), previous);
        String back = prev != null && new File(prev, WebBundle.MANIFEST).isFile() ? prev.getPath() : "";
        c.getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE).edit().putString(CAP_PATH, back).commit();
        p.edit().putString(STATE, "reverted").putString(BAD, trial).commit();
    }

    /** Remembers the switch to `dir` (after which the page must call webReady). */
    static void startTrial(Context c, File dir) {
        File cur = current(c);
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(STATE, "trying")
            .putString(TRIAL, dir.getName())
            .putString(PREVIOUS, cur != null ? cur.getName() : "")
            .commit();
        c.getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE).edit().putString(CAP_PATH, dir.getPath()).commit();
    }

    /**
     * The page started: the running bundle is kept, and every other bundle folder (older versions,
     * unfinished downloads of versions no longer offered) is deleted. Returns the number deleted.
     */
    static int confirm(Context c, String keepStaging) {
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if ("trying".equals(p.getString(STATE, ""))) p.edit().putString(STATE, "ok").commit();
        File cur = current(c);
        File[] list = root(c).listFiles();
        int n = 0;
        if (list == null) return 0;
        for (File f : list) {
            if (cur != null && f.equals(cur)) continue;
            if (keepStaging != null && f.getName().equals(keepStaging)) continue;
            WebBundle.deleteTree(f);
            n++;
        }
        return n;
    }

    static String bad(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(BAD, "");
    }

    // ------------------------------------------------------------ manifests

    static final class Manifest {
        final byte[] bytes;
        final String version;
        final String nativeHash;
        final Map<String, WebBundle.Entry> files;

        Manifest(byte[] bytes) throws IOException {
            this.bytes = bytes;
            try {
                JSONObject o = new JSONObject(new String(bytes, "UTF-8"));
                if (o.optInt("format") != 1) throw new IOException("Unknown manifest format");
                version = o.optString("version", "");
                nativeHash = o.optString("native", "unknown");
                JSONObject fs = o.getJSONObject("files");
                files = new HashMap<>();
                for (Iterator<String> it = fs.keys(); it.hasNext(); ) {
                    String k = it.next();
                    JSONObject f = fs.getJSONObject(k);
                    files.put(k, new WebBundle.Entry(f.getString("sha256"), f.getLong("size")));
                }
            } catch (IOException e) {
                throw e;
            } catch (Exception e) {
                throw new IOException("Bad manifest");
            }
            WebBundle.validate(files);
        }
    }

    static byte[] readAll(InputStream in, int max) throws IOException {
        try (InputStream s = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16 * 1024];
            int n;
            while ((n = s.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > max) throw new IOException("Too large");
            }
            return out.toByteArray();
        }
    }

    /** The manifest of the APK's own bundle; null for APKs built before partial updates. */
    static Manifest builtIn(Context c) {
        try {
            return new Manifest(readAll(c.getAssets().open("public/" + WebBundle.MANIFEST), 1 << 20));
        } catch (IOException e) {
            return null;
        }
    }

    /** The manifest of the running bundle (a downloaded one, else the APK's own). */
    static Manifest running(Context c) {
        File cur = current(c);
        if (cur != null) {
            try {
                return new Manifest(readAll(new FileInputStream(new File(cur, WebBundle.MANIFEST)), 1 << 20));
            } catch (IOException ignored) {
                // fall through to the APK's own bundle
            }
        }
        return builtIn(c);
    }

    /** Reads the running bundle's files. */
    static WebBundle.Source runningSource(Context c) {
        File cur = current(c);
        if (cur != null) return folderSource(cur);
        return assetSource(c.getAssets());
    }

    static WebBundle.Source folderSource(File dir) {
        return new WebBundle.Source() {
            @Override
            public InputStream open(String path) throws IOException {
                return new FileInputStream(new File(dir, path));
            }

            @Override
            public File file(String path) {
                return new File(dir, path);
            }
        };
    }

    static WebBundle.Source assetSource(AssetManager am) {
        return new WebBundle.Source() {
            @Override
            public InputStream open(String path) throws IOException {
                return am.open("public/" + path);
            }

            @Override
            public File file(String path) {
                return null;
            }
        };
    }

    /**
     * Files in the APK's web folder that its manifest doesn't list: added by `cap sync`
     * (cordova.js, cordova_plugins.js), part of the native side, so every bundle gets them as they are.
     */
    static Map<String, WebBundle.Source> extras(Context c, Manifest builtIn) {
        Map<String, WebBundle.Source> out = new HashMap<>();
        WebBundle.Source src = assetSource(c.getAssets());
        try {
            String[] names = c.getAssets().list("public");
            if (names == null) return out;
            for (String n : names) {
                if (n.equals(WebBundle.MANIFEST) || (builtIn != null && builtIn.files.containsKey(n))) continue;
                if (n.endsWith(".js") && WebBundle.safePath(n)) out.put(n, src);
            }
        } catch (IOException ignored) {
            // nothing extra
        }
        return out;
    }
}
