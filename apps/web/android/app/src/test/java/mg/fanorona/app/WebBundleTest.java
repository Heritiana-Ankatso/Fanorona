package mg.fanorona.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.Test;

public class WebBundleTest {
    private static String sha(String s) throws Exception {
        StringBuilder sb = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8))) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    private static Map<String, WebBundle.Entry> manifest(Map<String, String> files) throws Exception {
        Map<String, WebBundle.Entry> m = new HashMap<>();
        for (Map.Entry<String, String> e : files.entrySet()) m.put(e.getKey(), new WebBundle.Entry(sha(e.getValue()), e.getValue().length()));
        return m;
    }

    private static File folder(Map<String, String> files) throws IOException {
        File dir = Files.createTempDirectory("bundle").toFile();
        for (Map.Entry<String, String> e : files.entrySet()) {
            File f = new File(dir, e.getKey());
            f.getParentFile().mkdirs();
            try (FileOutputStream os = new FileOutputStream(f)) {
                os.write(e.getValue().getBytes(StandardCharsets.UTF_8));
            }
        }
        return dir;
    }

    private static String read(File f) throws IOException {
        return new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8);
    }

    static {
        WebBundle.linker = (src, target) -> Files.createLink(target.toPath(), src.toPath());
    }

    @Test
    public void safePaths() {
        assertTrue(WebBundle.safePath("index.html"));
        assertTrue(WebBundle.safePath("assets/main-C-pm8PCE.js"));
        assertFalse(WebBundle.safePath("../evil"));
        assertFalse(WebBundle.safePath("a/../../b"));
        assertFalse(WebBundle.safePath("/etc/passwd"));
        assertFalse(WebBundle.safePath("a//b"));
        assertFalse(WebBundle.safePath("a\\b"));
        assertFalse(WebBundle.safePath(""));
    }

    @Test
    public void rejectsBadManifests() throws Exception {
        Map<String, WebBundle.Entry> m = new HashMap<>();
        m.put("../x", new WebBundle.Entry(sha("x"), 1));
        try {
            WebBundle.validate(m);
            fail();
        } catch (IOException expected) {
            // ok
        }
        m.clear();
        m.put("x", new WebBundle.Entry("not-a-hash", 1));
        try {
            WebBundle.validate(m);
            fail();
        } catch (IOException expected) {
            // ok
        }
    }

    @Test
    public void plansOnlyChangedFiles() throws Exception {
        Map<String, String> a = new HashMap<>();
        a.put("index.html", "old page");
        a.put("assets/main-1.js", "old code");
        a.put("tables/dimy-6.ftb.gz", "big tables");
        a.put("assets/gone.css", "obsolete");
        Map<String, String> b = new HashMap<>();
        b.put("index.html", "new page");
        b.put("assets/main-2.js", "new code");
        b.put("tables/dimy-6.ftb.gz", "big tables");
        b.put("assets/moved.js", "old code"); // same content, new name: kept, not downloaded
        WebBundle.Plan p = WebBundle.plan(manifest(a), manifest(b));
        assertEquals(2, p.download.size());
        assertTrue(p.download.containsKey("index.html") && p.download.containsKey("assets/main-2.js"));
        assertEquals("tables/dimy-6.ftb.gz", p.keep.get("tables/dimy-6.ftb.gz"));
        assertEquals("assets/main-1.js", p.keep.get("assets/moved.js"));
        assertEquals("new page".length() + "new code".length(), p.downloadBytes);
        assertEquals(2, p.removed.size());
        assertTrue(p.removed.contains("assets/gone.css") && p.removed.contains("assets/main-1.js"));
    }

    @Test
    public void buildsAndChecksTheNewBundle() throws Exception {
        Map<String, String> a = new HashMap<>();
        a.put("index.html", "old page");
        a.put("tables/t.gz", "big tables");
        a.put("gone.js", "obsolete");
        Map<String, String> b = new HashMap<>();
        b.put("index.html", "new page");
        b.put("tables/t.gz", "big tables");
        b.put("copy.html", "new page"); // same new content twice: downloaded once
        File cur = folder(a);
        Map<String, WebBundle.Entry> next = manifest(b);
        WebBundle.Plan p = WebBundle.plan(manifest(a), next);
        Map<String, String> server = new HashMap<>();
        for (String v : b.values()) server.put(sha(v), v);
        List<String> fetched = new ArrayList<>();
        WebBundle.Fetcher fetch = h -> {
            fetched.add(h);
            return new ByteArrayInputStream(server.get(h).getBytes(StandardCharsets.UTF_8));
        };
        Map<String, WebBundle.Source> extras = new HashMap<>();
        extras.put("cordova.js", WebUpdatesTestSource.of("cordova.js", "// cordova"));
        File staging = new File(Files.createTempDirectory("root").toFile(), "abc.part");
        WebBundle.build(p, next, "{}".getBytes(StandardCharsets.UTF_8), WebUpdatesTestSource.folder(cur), fetch, extras, staging, null);
        assertEquals("new page", read(new File(staging, "index.html")));
        assertEquals("new page", read(new File(staging, "copy.html")));
        assertEquals("big tables", read(new File(staging, "tables/t.gz")));
        assertEquals("// cordova", read(new File(staging, "cordova.js")));
        assertFalse(new File(staging, "gone.js").exists());
        assertTrue(new File(staging, WebBundle.MANIFEST).exists());
        assertEquals(1, fetched.size());
    }

    @Test
    public void refusesWrongContentAndResumes() throws Exception {
        Map<String, String> b = new HashMap<>();
        b.put("index.html", "new page");
        b.put("z.js", "new code"); // downloaded after index.html (paths in order)
        Map<String, WebBundle.Entry> next = manifest(b);
        WebBundle.Plan p = WebBundle.plan(new HashMap<>(), next);
        File staging = new File(Files.createTempDirectory("root").toFile(), "x.part");
        String code = sha("new code");
        WebBundle.Fetcher evil = h -> new ByteArrayInputStream((h.equals(code) ? "tampered" : "new page").getBytes(StandardCharsets.UTF_8));
        try {
            WebBundle.build(p, next, "{}".getBytes(StandardCharsets.UTF_8), WebUpdatesTestSource.folder(staging), evil, new HashMap<>(), staging, null);
            fail();
        } catch (IOException expected) {
            // ok
        }
        assertFalse(new File(staging, "z.js").exists());
        assertFalse(new File(staging, WebBundle.MANIFEST).exists());
        // Second attempt: the good file from the first one is not downloaded again.
        List<String> fetched = new ArrayList<>();
        WebBundle.Fetcher good = h -> {
            fetched.add(h);
            return new ByteArrayInputStream((h.equals(code) ? "new code" : "new page").getBytes(StandardCharsets.UTF_8));
        };
        WebBundle.build(p, next, "{}".getBytes(StandardCharsets.UTF_8), WebUpdatesTestSource.folder(staging), good, new HashMap<>(), staging, null);
        assertEquals(1, fetched.size());
        assertEquals("new code", read(new File(staging, "z.js")));
    }

    /** Sources for tests (WebUpdates' own need Android). */
    static final class WebUpdatesTestSource {
        static WebBundle.Source folder(File dir) {
            return new WebBundle.Source() {
                @Override
                public InputStream open(String path) throws IOException {
                    return Files.newInputStream(new File(dir, path).toPath());
                }

                @Override
                public File file(String path) {
                    return new File(dir, path);
                }
            };
        }

        static WebBundle.Source of(String name, String content) {
            return new WebBundle.Source() {
                @Override
                public InputStream open(String path) {
                    return new ByteArrayInputStream(content.getBytes(StandardCharsets.UTF_8));
                }

                @Override
                public File file(String path) {
                    return null;
                }
            };
        }
    }
}
