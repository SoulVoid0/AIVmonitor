package io.github.soulvoid0.aivmonitor;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/**
 * Checks the village while the app is closed. The rules live in headless.js, the same code the
 * app and the desktop version use; this class lends it a network connection, storage and notifications.
 */
public class CheckWorker extends Worker {
    private static final String TAG = "AivCheck";
    private static final String API = "https://theaidigest.org/village/api/";

    public CheckWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    static void schedule(Context context) {
        // 15 minutes is the shortest repeat Android allows.
        PeriodicWorkRequest work = new PeriodicWorkRequest.Builder(CheckWorker.class, 15, TimeUnit.MINUTES)
            .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build();
        WorkManager.getInstance(context).enqueueUniquePeriodicWork("village-check", ExistingPeriodicWorkPolicy.UPDATE, work);
    }

    /** The file @capacitor/preferences writes to, so the app and this job share one memory. */
    private SharedPreferences store() {
        return getApplicationContext().getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE);
    }

    @NonNull
    @Override
    public Result doWork() {
        if (MainActivity.visible) return Result.success();
        try {
            // Nothing is due yet, for example at night. Allow a little slack so a check is not skipped by seconds.
            if (Long.parseLong(store().getString("aiv.nextDue", "0")) > System.currentTimeMillis() + 60_000) return Result.success();
        } catch (NumberFormatException ignored) {
            // Damaged value: just check.
        }
        final String script;
        try (InputStream in = getApplicationContext().getAssets().open("public/headless.js")) {
            script = read(in);
        } catch (IOException e) {
            Log.e(TAG, "Missing script", e);
            return Result.failure();
        }
        Handler main = new Handler(Looper.getMainLooper());
        CountDownLatch finished = new CountDownLatch(1);
        ExecutorService network = Executors.newSingleThreadExecutor();
        WebView[] view = new WebView[1];
        main.post(() -> {
            try {
                view[0] = start(script, finished, network, main);
            } catch (RuntimeException e) {
                Log.e(TAG, "WebView is unavailable", e); // it can be mid-update
                finished.countDown();
            }
        });
        try {
            if (!finished.await(3, TimeUnit.MINUTES)) Log.w(TAG, "Check timed out");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } finally {
            network.shutdownNow();
            main.post(() -> {
                if (view[0] != null) view[0].destroy();
                view[0] = null;
            });
        }
        return Result.success();
    }

    @SuppressLint("SetJavaScriptEnabled")
    private WebView start(String script, CountDownLatch finished, ExecutorService network, Handler main) {
        WebView web = new WebView(getApplicationContext());
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setBlockNetworkLoads(true); // only our own bundled code runs here
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void fetch(int id, String url) {
                network.execute(() -> {
                    String reply;
                    try {
                        reply = "aivReply(" + id + ",null," + JSONObject.quote(get(url)) + ")";
                    } catch (IOException e) {
                        reply = "aivReply(" + id + "," + JSONObject.quote("Could not reach the village.") + ",null)";
                    }
                    final String js = reply;
                    main.post(() -> {
                        if (finished.getCount() > 0) web.evaluateJavascript(js, null);
                    });
                });
            }

            @JavascriptInterface
            public String load(String key) {
                return store().getString(key, null);
            }

            @SuppressLint("ApplySharedPref")
            @JavascriptInterface
            public void save(String key, String value) {
                store().edit().putString(key, value).commit();
            }

            @JavascriptInterface
            public void notify(String id, String kind, String title, String body) {
                Notifier.show(getApplicationContext(), id, kind, title, body);
            }

            @JavascriptInterface
            public void done(String error) {
                Log.i(TAG, error.isEmpty() ? "Check finished" : "Check failed: " + error);
                finished.countDown();
            }
        }, "Native");
        web.setWebViewClient(new WebViewClient() {
            private boolean started = false;

            @Override
            public void onPageFinished(WebView view, String url) {
                if (started) return;
                started = true;
                view.evaluateJavascript(script, null);
            }
        });
        web.loadData("<!doctype html><title>check</title>", "text/html", "utf-8");
        return web;
    }

    private static String get(String url) throws IOException {
        if (!url.startsWith(API)) throw new IOException("Blocked address");
        return download(url);
    }

    /** Reads an address as text. Shared with the page, see VillagePlugin. */
    static String download(String url) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(20_000);
        connection.setReadTimeout(60_000);
        try {
            if (connection.getResponseCode() != 200) throw new IOException("Status " + connection.getResponseCode());
            try (InputStream in = connection.getInputStream()) {
                return read(in);
            }
        } finally {
            connection.disconnect();
        }
    }

    private static String read(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[16384];
        for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }
}
