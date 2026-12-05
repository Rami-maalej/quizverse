package com.ramimaalej.quizverse;

import android.content.Context;
import android.os.PowerManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;

/**
 * Capacitor plugin that runs the embedded Quizverse HTTP server on the phone.
 * JS calls start({port}) when the app opens / when hosting begins; the
 * professor's own client then talks to http://127.0.0.1:<port> while players
 * on the same Wi-Fi use the LAN address shown in the host QR code.
 */
@CapacitorPlugin(name = "LocalServer")
public class LocalServerPlugin extends Plugin {

    private QuizServer server;
    private PowerManager.WakeLock wakeLock;
    private int port = 4000;

    private JSObject statusObject(boolean running) {
        JSObject o = new JSObject();
        o.put("running", running);
        o.put("port", port);
        o.put("ip", QuizServer.firstLanIp());
        return o;
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
                if (pm != null) wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Quizverse:HostServer");
            }
            if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire();
        } catch (Exception ignored) {}
    }

    private void releaseWakeLock() {
        try { if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); } catch (Exception ignored) {}
    }

    @PluginMethod
    public void start(PluginCall call) {
        int requested = call.getInt("port", 4000);
        if (requested > 0) port = requested;
        synchronized (this) {
            if (server == null) {
                try {
                    File dbFile = new File(getContext().getFilesDir(), "quizverse-phone.json");
                    server = new QuizServer(port, dbFile, rel -> {
                        try (InputStream in = getContext().getAssets().open("public/" + rel)) {
                            ByteArrayOutputStream out = new ByteArrayOutputStream();
                            byte[] buf = new byte[8192];
                            int n;
                            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                            return out.toByteArray();
                        } catch (Exception e) { return null; }
                    });
                    server.start();
                    acquireWakeLock();
                } catch (Exception e) {
                    call.reject("Could not start local server: " + e.getMessage());
                    return;
                }
            } else {
                acquireWakeLock();
            }
        }
        call.resolve(statusObject(true));
    }

    @PluginMethod
    public void stop(PluginCall call) {
        synchronized (this) {
            if (server != null) { try { server.stop(); } catch (Exception ignored) {} server = null; }
            releaseWakeLock();
        }
        JSObject o = new JSObject(); o.put("running", false);
        call.resolve(o);
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(statusObject(server != null));
    }
}
