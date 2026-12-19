package mg.fanorona.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

/** The host's game server, over real sockets on this machine. */
public class GameServerTest {
    private GameServer server;
    private String base;

    @Before
    public void start() throws Exception {
        Map<String, String> files = new HashMap<>();
        files.put("index.html", "<!doctype html><title>Fanorona</title>");
        files.put("assets/app.js", "console.log(1)");
        server = new GameServer(path -> files.containsKey(path) ? new ByteArrayInputStream(files.get(path).getBytes(StandardCharsets.UTF_8)) : null);
        server.start(28765);
        base = "http://127.0.0.1:" + server.port();
    }

    @After
    public void stop() throws Exception {
        server.stop();
        server.awaitStop(2000);
    }

    private static final class Res {
        int status;
        String type;
        String body;
    }

    private Res call(String method, String path, String... form) throws Exception {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i + 1 < form.length; i += 2) {
            if (b.length() > 0) b.append('&');
            b.append(URLEncoder.encode(form[i], "UTF-8")).append('=').append(URLEncoder.encode(form[i + 1], "UTF-8"));
        }
        String url = base + path + (method.equals("GET") && b.length() > 0 ? "?" + b : "");
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setRequestMethod(method);
        if (method.equals("POST")) {
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            try (OutputStream o = c.getOutputStream()) {
                o.write(b.toString().getBytes(StandardCharsets.UTF_8));
            }
        }
        Res r = new Res();
        r.status = c.getResponseCode();
        r.type = c.getContentType();
        InputStream in = r.status < 400 ? c.getInputStream() : c.getErrorStream();
        r.body = in == null ? "" : new String(in.readAllBytes(), StandardCharsets.UTF_8);
        return r;
    }

    private static String field(String json, String name) {
        Matcher m = Pattern.compile("\"" + name + "\":(\\[[^\\]]*\\]|\"[^\"]*\"|[^,}\\]]+)").matcher(json);
        return m.find() ? m.group(1) : null;
    }

    @Test
    public void servesTheWebAppButNotTheServiceWorkerOrHiddenFiles() throws Exception {
        Res r = call("GET", "/");
        assertEquals(200, r.status);
        assertTrue(r.type.startsWith("text/html"));
        assertTrue(r.body.contains("Fanorona"));
        assertEquals("text/javascript; charset=utf-8", call("GET", "/assets/app.js").type);
        assertEquals(404, call("GET", "/sw.js").status);
        assertEquals(404, call("GET", "/../secret").status);
        assertEquals(404, call("GET", "/assets/%2e%2e/x").status);
        assertEquals(404, call("GET", "/missing.js").status);
    }

    @Test
    public void needsTheKeyAndASeat() throws Exception {
        assertEquals(403, call("GET", "/api/state", "k", "WRONG", "token", server.hostToken()).status);
        assertEquals(403, call("GET", "/api/state", "k", server.key(), "token", "nobody").status);
        assertEquals(200, call("GET", "/api/state", "k", server.key(), "token", server.hostToken(), "since", "-1").status);
    }

    @Test
    public void oneGuestSeat() throws Exception {
        String k = server.key();
        Res a = call("POST", "/api/join", "k", k);
        assertEquals(200, a.status);
        String token = field(a.body, "token").replace("\"", "");
        assertEquals("\"guest\"", field(a.body, "seat"));
        // The same device again (a reload) keeps its seat; another device is turned away.
        assertEquals(200, call("POST", "/api/join", "k", k, "token", token).status);
        assertEquals(409, call("POST", "/api/join", "k", k).status);
        // The host frees the seat: the old token stops working and someone else can join.
        assertEquals(200, call("POST", "/api/free", "k", k, "token", server.hostToken()).status);
        assertEquals(403, call("GET", "/api/state", "k", k, "token", token, "since", "-1").status);
        assertEquals(200, call("POST", "/api/join", "k", k).status);
    }

    @Test
    public void movesInTurnOnly() throws Exception {
        String k = server.key();
        String host = server.hostToken();
        String guest = field(call("POST", "/api/join", "k", k).body, "token").replace("\"", "");
        // No game yet.
        assertEquals(409, call("POST", "/api/move", "k", k, "token", host, "ply", "0", "move", "f2 7A").status);
        Res s = call("POST", "/api/setup", "k", k, "token", host, "setup", "{\"variant\":\"tsivy\"}", "hostColor", "2", "turn", "1");
        assertEquals(200, s.status);
        assertEquals("1", field(s.body, "game"));
        assertEquals("2", field(s.body, "color"));
        // White (the guest) moves first.
        assertEquals(409, call("POST", "/api/move", "k", k, "token", host, "ply", "0", "move", "f2 7A").status);
        Res m = call("POST", "/api/move", "k", k, "token", guest, "ply", "0", "move", "f2 7A");
        assertEquals(200, m.status);
        assertEquals("[\"f2 7A\"]", field(m.body, "moves"));
        // A stale ply is refused and answered with the state.
        Res stale = call("POST", "/api/move", "k", k, "token", host, "ply", "0", "move", "d4 3W");
        assertEquals(409, stale.status);
        assertEquals("[\"f2 7A\"]", field(stale.body, "moves"));
        assertEquals(200, call("POST", "/api/move", "k", k, "token", host, "ply", "1", "move", "d4 3W").status);
        assertEquals(400, call("POST", "/api/move", "k", k, "token", guest, "ply", "2", "move", "<script>").status);
        // The guest can't start a new game while this one is on.
        assertEquals(409, call("POST", "/api/setup", "k", k, "token", guest, "setup", "{}", "hostColor", "1", "turn", "1").status);
        // Resignation ends it; then no more moves, and the guest may start the next one.
        Res e = call("POST", "/api/end", "k", k, "token", guest, "end", "{\"winner\":2,\"reason\":\"resignation\"}");
        assertEquals("{\"winner\":2,\"reason\":\"resignation\"}", e.body.replaceAll(".*\"end\":(\\{[^}]*\\}).*", "$1"));
        assertEquals(409, call("POST", "/api/move", "k", k, "token", guest, "ply", "2", "move", "c3 2").status);
        Res next = call("POST", "/api/setup", "k", k, "token", guest, "setup", "{}", "hostColor", "1", "turn", "1");
        assertEquals(200, next.status);
        assertEquals("2", field(next.body, "game"));
        assertEquals("[]", field(next.body, "moves"));
        assertEquals("null", field(next.body, "end"));
    }

    @Test
    public void drawOffers() throws Exception {
        String k = server.key();
        String host = server.hostToken();
        String guest = field(call("POST", "/api/join", "k", k).body, "token").replace("\"", "");
        call("POST", "/api/setup", "k", k, "token", host, "setup", "{}", "hostColor", "1", "turn", "1");
        assertEquals("1", field(call("POST", "/api/offer", "k", k, "token", host, "draw", "1").body, "offer"));
        // Withdrawn by the one who offered; a move also clears it.
        assertEquals("0", field(call("POST", "/api/offer", "k", k, "token", host, "draw", "0").body, "offer"));
        call("POST", "/api/offer", "k", k, "token", guest, "draw", "1");
        assertEquals("0", field(call("POST", "/api/move", "k", k, "token", host, "ply", "0", "move", "f2 7A").body, "offer"));
    }

    @Test
    public void longPollWakesOnAChange() throws Exception {
        String k = server.key();
        String host = server.hostToken();
        Res first = call("GET", "/api/state", "k", k, "token", host, "since", "-1");
        String v = field(first.body, "v");
        String[] got = new String[1];
        Thread t = new Thread(() -> {
            try {
                got[0] = call("GET", "/api/state", "k", k, "token", host, "since", v).body;
            } catch (Exception e) {
                got[0] = "error " + e;
            }
        });
        long t0 = System.currentTimeMillis();
        t.start();
        Thread.sleep(300);
        assertNull(got[0]);
        call("POST", "/api/join", "k", k);
        t.join(5000);
        assertTrue(System.currentTimeMillis() - t0 < 5000);
        assertEquals("true", field(got[0], "guest"));
    }

    @Test
    public void jsonEscaping() {
        assertEquals("\"a\\\"b\\\\c\\u003c\\n\"", GameServer.json("a\"b\\c<\n"));
        assertEquals("index.html", GameServer.safePath("/"));
        assertNull(GameServer.safePath("/.git/config"));
        assertNull(GameServer.safePath("//etc"));
        assertTrue(GameServer.validMove("@b2"));
        assertTrue(GameServer.validMove("b2 3A7W"));
    }
}
