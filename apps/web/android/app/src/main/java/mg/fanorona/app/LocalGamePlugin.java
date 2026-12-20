package mg.fanorona.app;

import android.content.Intent;
import android.content.res.AssetManager;
import android.net.Uri;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.FileNotFoundException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/**
 * Two-device games. "Host game" starts a {@link GameServer} on this phone; the web code shows a
 * QR code with the address. The other phone opens that address in its browser, or this app if
 * it is installed: the join page hands it a fanorona://join?h=IP:PORT&k=KEY link, which this
 * plugin passes to the web code ("join" event, or pendingJoin() at start).
 */
@CapacitorPlugin(name = "LocalGame")
public class LocalGamePlugin extends Plugin {
    private static final int PORT = 8765;
    private static GameServer server;
    private String pendingJoin;

    @Override
    public void load() {
        Intent i = getActivity().getIntent();
        if (i != null) pendingJoin = joinLink(i.getData());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        String link = joinLink(intent.getData());
        if (link == null) return;
        pendingJoin = link;
        JSObject ev = new JSObject();
        ev.put("url", link);
        notifyListeners("join", ev, true);
    }

    /** The join link from an intent, or null when it is something else. */
    private static String joinLink(Uri u) {
        if (u == null || !"fanorona".equals(u.getScheme()) || !"join".equals(u.getHost())) return null;
        return u.toString();
    }

    /** The join link the app was opened with (once). */
    @PluginMethod
    public void pendingJoin(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("url", pendingJoin);
        pendingJoin = null;
        call.resolve(ret);
    }

    @PluginMethod
    public void start(PluginCall call) {
        synchronized (LocalGamePlugin.class) {
            if (server == null || !server.isRunning()) {
                AssetManager assets = getContext().getAssets();
                android.content.Context ctx = getContext().getApplicationContext();
                GameServer s = new GameServer(path -> {
                    try {
                        // The guest gets the version this phone runs: a downloaded web update if there is one.
                        java.io.File bundle = WebUpdates.current(ctx);
                        if (bundle != null) return new java.io.FileInputStream(new java.io.File(bundle, path));
                        return assets.open("public/" + path);
                    } catch (FileNotFoundException e) {
                        return null;
                    }
                });
                try {
                    s.start(PORT);
                } catch (Exception e) {
                    call.reject("Could not start the game server: " + e.getMessage());
                    return;
                }
                server = s;
            }
        }
        call.resolve(status());
    }

    @PluginMethod
    public void stop(PluginCall call) {
        synchronized (LocalGamePlugin.class) {
            if (server != null) server.stop();
            server = null;
        }
        call.resolve(status());
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(status());
    }

    private JSObject status() {
        JSObject ret = new JSObject();
        GameServer s = server;
        boolean on = s != null && s.isRunning();
        ret.put("running", on);
        JSArray list = new JSArray();
        for (String a : addresses()) list.put(a);
        ret.put("addresses", list);
        if (on) {
            ret.put("port", s.port());
            ret.put("key", s.key());
            ret.put("token", s.hostToken());
        }
        return ret;
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (LocalGamePlugin.class) {
            if (server != null) server.stop();
            server = null;
        }
        super.handleOnDestroy();
    }

    /** This phone's IPv4 addresses on local networks (Wi-Fi, hotspot, USB or Ethernet), Wi-Fi first. */
    static List<String> addresses() {
        List<String> wifi = new ArrayList<>();
        List<String> rest = new ArrayList<>();
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback()) continue;
                String name = n.getName().toLowerCase(Locale.ROOT);
                // Mobile data is not a local network the other phone can reach.
                if (name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("pdp")) continue;
                for (InetAddress a : Collections.list(n.getInetAddresses())) {
                    if (!(a instanceof Inet4Address) || !a.isSiteLocalAddress()) continue;
                    String ip = a.getHostAddress();
                    if (name.startsWith("wlan") || name.startsWith("ap") || name.startsWith("swlan")) wifi.add(ip);
                    else rest.add(ip);
                }
            }
        } catch (Exception ignored) {
            // no network information: the list stays empty
        }
        wifi.addAll(rest);
        return wifi;
    }
}
