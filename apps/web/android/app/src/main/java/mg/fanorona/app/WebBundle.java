package mg.fanorona.app;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Pattern;

/**
 * Partial web updates, without Android classes (tested on a plain JVM: WebBundleTest).
 *
 * A bundle is a folder of web files described by a manifest (path -> SHA-256 and size), written by
 * apps/web/scripts/web-bundle.mjs. To go from the running bundle to a release's bundle, files whose
 * hash the running bundle already has are linked or copied, the others are downloaded, and every
 * file is checked against its hash. Files of the old bundle that the new one does not list are not
 * carried over, so they disappear when the old folder is deleted.
 */
final class WebBundle {
    private WebBundle() {}

    static final class Entry {
        final String sha256;
        final long size;

        Entry(String sha256, long size) {
            this.sha256 = sha256;
            this.size = size;
        }
    }

    /** What an update needs: files to download (path -> entry) and files kept from the running bundle. */
    static final class Plan {
        final Map<String, Entry> download = new TreeMap<>();
        final Map<String, String> keep = new TreeMap<>(); // new path -> path of the same content in the running bundle
        final List<String> removed = new ArrayList<>(); // running bundle's paths the new one no longer has
        long downloadBytes;
        long totalBytes;
    }

    /** Where a file of the running bundle can be read from (the APK's assets, or a folder). */
    interface Source {
        InputStream open(String path) throws IOException;

        /** The file itself, when the source is a folder (for a hard link), else null. */
        File file(String path);
    }

    /** Downloads a release asset by content hash. */
    interface Fetcher {
        InputStream open(String sha256) throws IOException;
    }

    interface Progress {
        void report(long done, long total);
    }

    /** Makes `target` a second name of `source` (a hard link), or throws. Android: Os.link. */
    interface Linker {
        void link(File source, File target) throws Exception;
    }

    /** Set by the app (Android's Os.link); null copies files instead of linking them. */
    static Linker linker;

    private static final Pattern SAFE = Pattern.compile("[A-Za-z0-9._\\-/]+");
    private static final Pattern HEX64 = Pattern.compile("[0-9a-f]{64}");

    /** The same rule as safePath() in web-bundle.mjs: a relative path with no "." or ".." parts. */
    static boolean safePath(String p) {
        if (p == null || p.isEmpty() || p.length() > 200 || !SAFE.matcher(p).matches() || p.startsWith("/")) return false;
        for (String part : p.split("/", -1)) {
            if (part.isEmpty() || part.equals(".") || part.equals("..")) return false;
        }
        return true;
    }

    static boolean safeHash(String h) {
        return h != null && HEX64.matcher(h).matches();
    }

    /** Throws when a manifest's file list could write outside its folder or names a bad hash. */
    static void validate(Map<String, Entry> files) throws IOException {
        if (files.isEmpty()) throw new IOException("Empty manifest");
        for (Map.Entry<String, Entry> e : files.entrySet()) {
            if (!safePath(e.getKey())) throw new IOException("Bad path in manifest: " + e.getKey());
            if (!safeHash(e.getValue().sha256) || e.getValue().size < 0) throw new IOException("Bad entry in manifest: " + e.getKey());
            if (e.getKey().equals(MANIFEST)) throw new IOException("Manifest lists itself");
        }
    }

    static final String MANIFEST = "web-manifest.json";

    /** Files are kept by content: a file that moved but did not change is not downloaded again. */
    static Plan plan(Map<String, Entry> current, Map<String, Entry> next) {
        Map<String, String> byHash = new HashMap<>();
        for (Map.Entry<String, Entry> e : current.entrySet()) byHash.putIfAbsent(e.getValue().sha256, e.getKey());
        Plan p = new Plan();
        Map<String, Boolean> counted = new HashMap<>();
        for (Map.Entry<String, Entry> e : next.entrySet()) {
            Entry f = e.getValue();
            p.totalBytes += f.size;
            String have = byHash.get(f.sha256);
            if (have != null) {
                p.keep.put(e.getKey(), have);
            } else {
                p.download.put(e.getKey(), f);
                // Two paths with the same new content download once.
                if (counted.put(f.sha256, true) == null) p.downloadBytes += f.size;
            }
        }
        for (String old : current.keySet()) if (!next.containsKey(old)) p.removed.add(old);
        return p;
    }

    static String sha256(File f) throws IOException {
        try (InputStream in = new FileInputStream(f)) {
            return sha256(in, null);
        }
    }

    private static String sha256(InputStream in, OutputStream copy) throws IOException {
        MessageDigest md;
        try {
            md = MessageDigest.getInstance("SHA-256");
        } catch (Exception e) {
            throw new IOException("No SHA-256");
        }
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = in.read(buf)) > 0) {
            md.update(buf, 0, n);
            if (copy != null) copy.write(buf, 0, n);
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    /** True when `f` exists with this content (lets an interrupted update resume where it stopped). */
    private static boolean matches(File f, Entry e) {
        try {
            return f.isFile() && f.length() == e.size && sha256(f).equals(e.sha256);
        } catch (IOException ex) {
            return false;
        }
    }

    /** Writes `in` to `target` through a temporary file, checking the size and hash before keeping it. */
    private static void writeChecked(InputStream in, File target, Entry e, long[] done, long total, Progress progress) throws IOException {
        File parent = target.getParentFile();
        if (parent != null && !parent.isDirectory() && !parent.mkdirs()) throw new IOException("Could not make " + parent);
        File tmp = new File(target.getPath() + ".tmp");
        String got;
        long before = done[0];
        try (OutputStream os = new CountingStream(new FileOutputStream(tmp), done, total, progress)) {
            got = sha256(in, os);
        } finally {
            in.close();
        }
        if (tmp.length() != e.size || !got.equals(e.sha256)) {
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
            done[0] = before;
            throw new IOException("Wrong content for " + target.getName());
        }
        //noinspection ResultOfMethodCallIgnored
        target.delete();
        if (!tmp.renameTo(target)) throw new IOException("Could not save " + target.getName());
    }

    /** Hard link (no extra space) when the running bundle is a folder, else a copy. */
    private static void keepFile(Source current, String from, File target, Entry e) throws IOException {
        File src = current.file(from);
        if (src != null) {
            File parent = target.getParentFile();
            if (parent != null && !parent.isDirectory() && !parent.mkdirs()) throw new IOException("Could not make " + parent);
            try {
                //noinspection ResultOfMethodCallIgnored
                target.delete();
                if (linker != null) {
                    linker.link(src, target);
                    if (matches(target, e)) return;
                }
            } catch (Throwable ignored) {
                // No hard link here (another file system, say): copy instead.
            }
        }
        writeChecked(current.open(from), target, e, new long[] {0}, 0, null);
    }

    /**
     * Builds the new bundle in `staging` (kept between attempts, so an interrupted update resumes):
     * kept files first, then downloads, each checked against the manifest. `extras` are files of the
     * APK's own web folder that are not part of any manifest (Capacitor's cordova.js and the like),
     * copied as they are. Writes the manifest last, so a folder with a manifest is a complete bundle.
     */
    static void build(Plan plan, Map<String, Entry> next, byte[] manifestBytes, Source current, Fetcher fetch, Map<String, Source> extras,
                      File staging, Progress progress) throws IOException {
        if (!staging.isDirectory() && !staging.mkdirs()) throw new IOException("Could not make " + staging);
        //noinspection ResultOfMethodCallIgnored
        new File(staging, MANIFEST).delete();
        for (Map.Entry<String, String> k : plan.keep.entrySet()) {
            File target = new File(staging, k.getKey());
            Entry e = next.get(k.getKey());
            if (!matches(target, e)) keepFile(current, k.getValue(), target, e);
        }
        long[] done = {0};
        Map<String, File> got = new HashMap<>();
        for (Map.Entry<String, Entry> d : plan.download.entrySet()) {
            File target = new File(staging, d.getKey());
            Entry e = d.getValue();
            File same = got.get(e.sha256);
            if (matches(target, e)) {
                if (same == null) done[0] += e.size;
            } else if (same != null) {
                writeChecked(new FileInputStream(same), target, e, new long[] {0}, 0, null);
            } else {
                writeChecked(fetch.open(e.sha256), target, e, done, plan.downloadBytes, progress);
            }
            got.putIfAbsent(e.sha256, target);
            if (progress != null) progress.report(done[0], plan.downloadBytes);
        }
        for (Map.Entry<String, Source> x : extras.entrySet()) {
            if (next.containsKey(x.getKey()) || !safePath(x.getKey())) continue;
            File target = new File(staging, x.getKey());
            File parent = target.getParentFile();
            if (parent != null && !parent.isDirectory() && !parent.mkdirs()) throw new IOException("Could not make " + parent);
            try (InputStream in = x.getValue().open(x.getKey()); OutputStream os = new FileOutputStream(target)) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
            }
        }
        removeStrays(staging, staging, next, extras);
        try (OutputStream os = new FileOutputStream(new File(staging, MANIFEST))) {
            os.write(manifestBytes);
        }
    }

    /** Deletes files left in a reused staging folder by an older attempt that the bundle doesn't list. */
    private static void removeStrays(File root, File dir, Map<String, Entry> next, Map<String, Source> extras) {
        File[] list = dir.listFiles();
        if (list == null) return;
        for (File f : list) {
            String rel = root.toURI().relativize(f.toURI()).getPath();
            if (f.isDirectory()) {
                removeStrays(root, f, next, extras);
                String[] left = f.list();
                if (left != null && left.length == 0) //noinspection ResultOfMethodCallIgnored
                    f.delete();
            } else if (!next.containsKey(rel) && !extras.containsKey(rel) && !rel.equals(MANIFEST)) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        }
    }

    /** Deletes a folder and everything in it (hard links only drop a name, the other bundle keeps its copy). */
    static void deleteTree(File f) {
        File[] list = f.listFiles();
        if (list != null) for (File c : list) deleteTree(c);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    /** Folder name for a bundle: the first 16 hex digits of its manifest's SHA-256. */
    static String id(byte[] manifestBytes) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] d = md.digest(manifestBytes);
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 8; i++) sb.append(String.format("%02x", d[i]));
            return sb.toString();
        } catch (Exception e) {
            return Long.toHexString(java.util.Arrays.hashCode(manifestBytes));
        }
    }

    private static final class CountingStream extends OutputStream {
        private final OutputStream out;
        private final long[] done;
        private final long total;
        private final Progress progress;
        private long lastReport;

        CountingStream(OutputStream out, long[] done, long total, Progress progress) {
            this.out = out;
            this.done = done;
            this.total = total;
            this.progress = progress;
        }

        @Override
        public void write(int b) throws IOException {
            write(new byte[] {(byte) b}, 0, 1);
        }

        @Override
        public void write(byte[] b, int off, int len) throws IOException {
            out.write(b, off, len);
            done[0] += len;
            if (progress != null && done[0] - lastReport > 128 * 1024) {
                lastReport = done[0];
                progress.report(done[0], total);
            }
        }

        @Override
        public void close() throws IOException {
            out.close();
        }
    }
}
