package mg.fanorona.app;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * The host's side of a two-device game: a small HTTP server on the local network.
 *
 * It serves the web app (so a phone without the app can play in its browser) and keeps one
 * game: the setup the host chose, the moves played so far and how the game ended. Both
 * devices, the host's own app included, talk to it the same way: they post moves and
 * long-poll for changes. The server does not know the rules: it only checks that a seat moves
 * when it is that seat's turn and that the move follows the last one; each device checks
 * that the move is legal before it plays it on its board.
 *
 * Plain Java (no Android classes), so it can be tested on any JVM.
 *
 * API (form-encoded POST bodies, JSON answers, every call needs the game key k):
 *   POST /api/join   k, token?   -> {token, seat}   takes the guest seat (or the same seat again)
 *   GET  /api/state  k, token, since -> state, as soon as its version differs from since (or after 20 s)
 *   POST /api/move   k, token, ply, move   -> state (409 when it is not this seat's turn or ply is stale)
 *   POST /api/setup  k, token, setup, hostColor, turn   -> state (starts a new game)
 *   POST /api/end    k, token, end   -> state (resignation or agreed draw; end is the result as JSON)
 *   POST /api/offer  k, token, draw=1|0   -> state
 *   POST /api/free   k, token (host)   -> state (lets another device take the guest seat)
 */
public class GameServer {
    /** Where the web app's files come from (the APK's assets on Android). */
    public interface Files {
        /** Opens a file by its path relative to the web app's root, or returns null. */
        InputStream open(String path) throws IOException;
    }

    public static final int HOST = 1;
    public static final int GUEST = 2;
    private static final long POLL_MS = 20_000;
    private static final long ONLINE_MS = 30_000;
    private static final int MAX_BODY = 32 * 1024;
    private static final int MAX_MOVES = 4000;

    private final Files files;
    private final SecureRandom random = new SecureRandom();
    private final String key;
    private final String hostToken;
    private ServerSocket socket;
    private ExecutorService pool;
    private volatile boolean running;

    // Game state, guarded by this.
    private long version = 1;
    private int gameNumber = 0;
    private String setup = null;
    private int hostColor = 1;
    private int startTurn = 1;
    private final List<String> moves = new ArrayList<>();
    private String end = null;
    private int drawOffer = 0;
    private String guestToken = null;
    private long hostSeen = 0;
    private long guestSeen = 0;

    public GameServer(Files files) {
        this.files = files;
        this.key = randomCode(6);
        this.hostToken = randomCode(24);
    }

    public String key() {
        return key;
    }

    public String hostToken() {
        return hostToken;
    }

    public int port() {
        return socket == null ? -1 : socket.getLocalPort();
    }

    public boolean isRunning() {
        return running;
    }

    /** Starts on the first free port from `port` on (tries ten). */
    public synchronized void start(int port) throws IOException {
        if (running) return;
        IOException last = null;
        for (int p = port; p < port + 10; p++) {
            try {
                ServerSocket s = new ServerSocket();
                s.setReuseAddress(true);
                s.bind(new InetSocketAddress((InetAddress) null, p));
                socket = s;
                last = null;
                break;
            } catch (IOException e) {
                last = e;
            }
        }
        if (last != null) throw last;
        running = true;
        pool = Executors.newFixedThreadPool(16);
        Thread accept = new Thread(this::acceptLoop, "fanorona-host");
        accept.setDaemon(true);
        accept.start();
    }

    public void stop() {
        running = false;
        try {
            if (socket != null) socket.close();
        } catch (IOException ignored) {
            // closing anyway
        }
        if (pool != null) pool.shutdownNow();
        synchronized (this) {
            version++;
            notifyAll();
        }
    }

    private void acceptLoop() {
        while (running) {
            try {
                Socket c = socket.accept();
                pool.execute(() -> handle(c));
            } catch (IOException e) {
                if (!running) return;
            } catch (RuntimeException e) {
                // pool shut down
                return;
            }
        }
    }

    // ------------------------------------------------------------------ HTTP

    private static final class Request {
        String method;
        String path;
        Map<String, String> params = new HashMap<>();
    }

    private void handle(Socket c) {
        try (Socket s = c) {
            s.setSoTimeout(15_000);
            InputStream in = s.getInputStream();
            OutputStream out = s.getOutputStream();
            Request r = read(in);
            if (r == null) return;
            s.setSoTimeout(0);
            if (r.method.equals("OPTIONS")) {
                send(out, 204, "text/plain", new byte[0]);
            } else if (r.path.startsWith("/api/")) {
                api(r, out);
            } else if (r.method.equals("GET") || r.method.equals("HEAD")) {
                file(r, out);
            } else {
                send(out, 405, "text/plain", bytes("Method not allowed"));
            }
        } catch (SocketTimeoutException ignored) {
            // slow or idle client
        } catch (IOException ignored) {
            // client went away
        }
    }

    /** Reads the request line, headers and a form body. Null for a broken request. */
    private static Request read(InputStream in) throws IOException {
        String line = readLine(in);
        if (line == null) return null;
        String[] parts = line.split(" ");
        if (parts.length < 2) return null;
        Request r = new Request();
        r.method = parts[0].toUpperCase(Locale.ROOT);
        String target = parts[1];
        int length = 0;
        for (String h = readLine(in); h != null && !h.isEmpty(); h = readLine(in)) {
            int colon = h.indexOf(':');
            if (colon > 0 && h.substring(0, colon).trim().equalsIgnoreCase("content-length")) {
                try {
                    length = Integer.parseInt(h.substring(colon + 1).trim());
                } catch (NumberFormatException e) {
                    return null;
                }
            }
        }
        if (length < 0 || length > MAX_BODY) return null;
        int q = target.indexOf('?');
        r.path = q >= 0 ? target.substring(0, q) : target;
        if (q >= 0) parseForm(target.substring(q + 1), r.params);
        if (length > 0) {
            byte[] body = new byte[length];
            int got = 0;
            while (got < length) {
                int n = in.read(body, got, length - got);
                if (n < 0) return null;
                got += n;
            }
            parseForm(new String(body, StandardCharsets.UTF_8), r.params);
        }
        return r;
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        for (int ch = in.read(); ch != -1; ch = in.read()) {
            if (ch == '\n') return b.toString("UTF-8").replaceAll("\r$", "");
            if (b.size() > 8192) return null;
            b.write(ch);
        }
        return b.size() > 0 ? b.toString("UTF-8") : null;
    }

    static void parseForm(String s, Map<String, String> into) {
        for (String pair : s.split("&")) {
            if (pair.isEmpty()) continue;
            int eq = pair.indexOf('=');
            try {
                String k = URLDecoder.decode(eq >= 0 ? pair.substring(0, eq) : pair, "UTF-8");
                String v = eq >= 0 ? URLDecoder.decode(pair.substring(eq + 1), "UTF-8") : "";
                into.put(k, v);
            } catch (IllegalArgumentException | java.io.UnsupportedEncodingException ignored) {
                // skip a broken pair
            }
        }
    }

    private static void send(OutputStream out, int status, String type, byte[] body) throws IOException {
        send(out, status, type, body, null);
    }

    private static void send(OutputStream out, int status, String type, byte[] body, String extra) throws IOException {
        String head = "HTTP/1.1 " + status + " " + reason(status) + "\r\n"
            + "Content-Type: " + type + "\r\n"
            + "Content-Length: " + body.length + "\r\n"
            + "Cache-Control: no-store\r\n"
            // The installed app on the other phone runs from its own origin.
            + "Access-Control-Allow-Origin: *\r\n"
            + "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
            + "Access-Control-Allow-Headers: Content-Type\r\n"
            + "X-Content-Type-Options: nosniff\r\n"
            + (extra == null ? "" : extra)
            + "Connection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.US_ASCII));
        out.write(body);
        out.flush();
    }

    private static String reason(int status) {
        switch (status) {
            case 200: return "OK";
            case 204: return "No Content";
            case 400: return "Bad Request";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 405: return "Method Not Allowed";
            case 409: return "Conflict";
            default: return "Error";
        }
    }

    private static byte[] bytes(String s) {
        return s.getBytes(StandardCharsets.UTF_8);
    }

    // ------------------------------------------------------------------ static files

    static String contentType(String path) {
        String p = path.toLowerCase(Locale.ROOT);
        if (p.endsWith(".html")) return "text/html; charset=utf-8";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript; charset=utf-8";
        if (p.endsWith(".css")) return "text/css; charset=utf-8";
        if (p.endsWith(".json") || p.endsWith(".webmanifest")) return "application/json; charset=utf-8";
        if (p.endsWith(".wasm")) return "application/wasm";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".txt") || p.endsWith(".md")) return "text/plain; charset=utf-8";
        return "application/octet-stream";
    }

    /** A request path as a safe relative file path, or null. */
    static String safePath(String urlPath) {
        String p;
        try {
            p = URLDecoder.decode(urlPath, "UTF-8");
        } catch (IllegalArgumentException | java.io.UnsupportedEncodingException e) {
            return null;
        }
        if (p.isEmpty() || p.equals("/")) return "index.html";
        if (!p.startsWith("/") || p.contains("\\") || p.contains("\0")) return null;
        p = p.substring(1);
        for (String part : p.split("/")) {
            if (part.isEmpty() || part.equals(".") || part.equals("..") || part.startsWith(".")) return null;
        }
        return p;
    }

    private void file(Request r, OutputStream out) throws IOException {
        String p = safePath(r.path);
        // The service worker needs a secure page, which this local address is not: don't offer it.
        if (p == null || p.equals("sw.js")) {
            send(out, 404, "text/plain", bytes("Not found"));
            return;
        }
        InputStream in;
        try {
            in = files.open(p);
        } catch (IOException e) {
            in = null;
        }
        if (in == null) {
            send(out, 404, "text/plain", bytes("Not found"));
            return;
        }
        byte[] body;
        try (InputStream f = in) {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            for (int n = f.read(buf); n > 0; n = f.read(buf)) b.write(buf, 0, n);
            body = b.toByteArray();
        }
        if (r.method.equals("HEAD")) {
            String head = "HTTP/1.1 200 OK\r\nContent-Type: " + contentType(p) + "\r\nContent-Length: " + body.length + "\r\nConnection: close\r\n\r\n";
            out.write(head.getBytes(StandardCharsets.US_ASCII));
            out.flush();
            return;
        }
        send(out, 200, contentType(p), body);
    }

    // ------------------------------------------------------------------ the game API

    private void api(Request r, OutputStream out) throws IOException {
        Map<String, String> q = r.params;
        if (!key.equals(q.get("k"))) {
            send(out, 403, "application/json", bytes("{\"error\":\"key\"}"));
            return;
        }
        String action = r.path.substring("/api/".length());
        int[] status = {200};
        String body;
        try {
            body = action(action, r.method, q, status);
        } catch (IllegalArgumentException e) {
            status[0] = 400;
            body = "{\"error\":" + json(e.getMessage()) + "}";
        }
        send(out, status[0], "application/json; charset=utf-8", bytes(body));
    }

    /** Runs one API call; package-private so tests can call it without sockets. */
    String action(String action, String method, Map<String, String> q, int[] status) {
        String token = q.get("token");
        if (action.equals("join")) {
            if (!method.equals("POST")) return bad(status, 405, "method");
            return join(token, status);
        }
        int seat = seatOf(token);
        if (seat == 0) return bad(status, 403, "seat");
        touch(seat);
        switch (action) {
            case "state": {
                long since = parseLong(q.get("since"), -1);
                return waitState(since, seat);
            }
            case "move":
                return post(method, status, () -> move(seat, q, status));
            case "setup":
                return post(method, status, () -> setup(seat, q, status));
            case "end":
                return post(method, status, () -> end(seat, q, status));
            case "offer":
                return post(method, status, () -> offer(seat, q));
            case "free":
                return post(method, status, () -> free(seat, status));
            default:
                return bad(status, 404, "action");
        }
    }

    private interface Body {
        String get();
    }

    private static String post(String method, int[] status, Body b) {
        if (!method.equals("POST")) return bad(status, 405, "method");
        return b.get();
    }

    private static String bad(int[] status, int code, String what) {
        status[0] = code;
        return "{\"error\":\"" + what + "\"}";
    }

    private synchronized int seatOf(String token) {
        if (token == null || token.isEmpty()) return 0;
        if (token.equals(hostToken)) return HOST;
        if (token.equals(guestToken)) return GUEST;
        return 0;
    }

    private synchronized void touch(int seat) {
        long now = System.currentTimeMillis();
        boolean wasOnline = online(seat, now);
        if (seat == HOST) hostSeen = now;
        else guestSeen = now;
        if (!wasOnline) changed();
    }

    private boolean online(int seat, long now) {
        long seen = seat == HOST ? hostSeen : guestSeen;
        return seen > 0 && now - seen < ONLINE_MS;
    }

    private synchronized String join(String token, int[] status) {
        if (token != null && token.equals(guestToken)) {
            touch(GUEST);
            return "{\"token\":" + json(guestToken) + ",\"seat\":\"guest\"}";
        }
        if (token != null && token.equals(hostToken)) {
            return "{\"token\":" + json(hostToken) + ",\"seat\":\"host\"}";
        }
        if (guestToken != null) return bad(status, 409, "full");
        guestToken = randomCode(24);
        touch(GUEST);
        changed();
        return "{\"token\":" + json(guestToken) + ",\"seat\":\"guest\"}";
    }

    private synchronized String waitState(long since, int seat) {
        long until = System.currentTimeMillis() + POLL_MS;
        while (running && version == since) {
            long left = until - System.currentTimeMillis();
            if (left <= 0) break;
            try {
                wait(left);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            }
        }
        return state(seat);
    }

    /** Colour of a seat in the current game. */
    private int colorOf(int seat) {
        return seat == HOST ? hostColor : 3 - hostColor;
    }

    private int toMove() {
        return moves.size() % 2 == 0 ? startTurn : 3 - startTurn;
    }

    private synchronized String move(int seat, Map<String, String> q, int[] status) {
        String m = q.get("move");
        int ply = (int) parseLong(q.get("ply"), -1);
        if (setup == null) return bad(status, 409, "no-game");
        if (end != null) return bad(status, 409, "over");
        if (m == null || !validMove(m)) return bad(status, 400, "move");
        if (ply != moves.size()) return conflict(status, seat);
        if (colorOf(seat) != toMove()) return conflict(status, seat);
        if (moves.size() >= MAX_MOVES) return bad(status, 409, "too-long");
        moves.add(m);
        drawOffer = 0;
        changed();
        return state(seat);
    }

    private String conflict(int[] status, int seat) {
        status[0] = 409;
        return state(seat);
    }

    /** Stored notation: "f2 7A", "c3 2", "@b2". */
    static boolean validMove(String m) {
        return m.length() <= 120 && m.matches("[A-Za-z0-9 @]+");
    }

    private synchronized String setup(int seat, Map<String, String> q, int[] status) {
        String s = q.get("setup");
        if (s == null || s.length() > 4000 || !s.startsWith("{") || !s.endsWith("}")) return bad(status, 400, "setup");
        int hc = (int) parseLong(q.get("hostColor"), 0);
        int turn = (int) parseLong(q.get("turn"), 1);
        if (hc != 1 && hc != 2) return bad(status, 400, "hostColor");
        if (turn != 1 && turn != 2) return bad(status, 400, "turn");
        // The guest may start a new game only when the current one is over.
        if (seat == GUEST && setup != null && end == null && q.get("over") == null) return bad(status, 409, "playing");
        setup = s;
        hostColor = hc;
        startTurn = turn;
        moves.clear();
        end = null;
        drawOffer = 0;
        gameNumber++;
        changed();
        return state(seat);
    }

    private synchronized String end(int seat, Map<String, String> q, int[] status) {
        String e = q.get("end");
        if (setup == null) return bad(status, 409, "no-game");
        if (e == null || e.length() > 400 || !e.startsWith("{") || !e.endsWith("}")) return bad(status, 400, "end");
        if (end == null) {
            end = e;
            drawOffer = 0;
            changed();
        }
        return state(seat);
    }

    private synchronized String offer(int seat, Map<String, String> q) {
        int c = colorOf(seat);
        boolean on = "1".equals(q.get("draw"));
        int now = on ? c : (drawOffer == c ? 0 : drawOffer);
        if (end == null && now != drawOffer) {
            drawOffer = now;
            changed();
        }
        return state(seat);
    }

    private synchronized String free(int seat, int[] status) {
        if (seat != HOST) return bad(status, 403, "host");
        if (guestToken != null) {
            guestToken = null;
            guestSeen = 0;
            changed();
        }
        return state(seat);
    }

    private void changed() {
        version++;
        notifyAll();
    }

    /** The state as JSON, for one seat. */
    synchronized String state(int seat) {
        long now = System.currentTimeMillis();
        StringBuilder b = new StringBuilder(256 + moves.size() * 12);
        b.append("{\"v\":").append(version)
            .append(",\"game\":").append(gameNumber)
            .append(",\"seat\":\"").append(seat == HOST ? "host" : "guest").append('"')
            .append(",\"color\":").append(colorOf(seat))
            .append(",\"hostColor\":").append(hostColor)
            .append(",\"turn\":").append(startTurn)
            .append(",\"setup\":").append(setup == null ? "null" : setup)
            .append(",\"moves\":[");
        for (int i = 0; i < moves.size(); i++) {
            if (i > 0) b.append(',');
            b.append(json(moves.get(i)));
        }
        b.append("],\"end\":").append(end == null ? "null" : end)
            .append(",\"offer\":").append(drawOffer)
            .append(",\"guest\":").append(guestToken != null)
            .append(",\"online\":").append(online(seat == HOST ? GUEST : HOST, now))
            .append('}');
        return b.toString();
    }

    // ------------------------------------------------------------------ helpers

    static String json(String s) {
        StringBuilder b = new StringBuilder(s.length() + 2).append('"');
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            switch (ch) {
                case '"': b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                default:
                    if (ch < 0x20 || ch == '<' || ch == '>' || ch == '\u2028' || ch == '\u2029') b.append(String.format(Locale.ROOT, "\\u%04x", (int) ch));
                    else b.append(ch);
            }
        }
        return b.append('"').toString();
    }

    private static long parseLong(String s, long fallback) {
        if (s == null) return fallback;
        try {
            return Long.parseLong(s.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    /** Letters and digits that can't be mistaken for one another. */
    private static final String ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

    private String randomCode(int n) {
        StringBuilder b = new StringBuilder(n);
        for (int i = 0; i < n; i++) b.append(ALPHABET.charAt(random.nextInt(ALPHABET.length())));
        return b.toString();
    }

    /** Waits for the server threads to finish (tests). */
    void awaitStop(long ms) throws InterruptedException {
        if (pool != null) pool.awaitTermination(ms, TimeUnit.MILLISECONDS);
    }
}
