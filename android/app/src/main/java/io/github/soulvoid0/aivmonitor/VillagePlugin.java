package io.github.soulvoid0.aivmonitor;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** What the page needs from Android: downloads, and notifications with their permission and taps. */
@CapacitorPlugin(name = "Village", permissions = @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }))
public class VillagePlugin extends Plugin {
    private static final String SITE = "https://theaidigest.org/village/";
    private final ExecutorService network = Executors.newFixedThreadPool(4);

    /** Downloads as plain text. Capacitor's own HTTP plugin turns JSON into objects first, which is heavy for replies of several MB. */
    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url", "");
        if (!url.startsWith(SITE)) {
            call.reject("Blocked address");
            return;
        }
        network.execute(() -> {
            try {
                call.resolve(new JSObject().put("text", CheckWorker.download(url)));
            } catch (IOException e) {
                String message = e.getMessage();
                call.reject(message != null && message.startsWith("Status ") ? "The village answered with error " + message.substring(7) + "." : "Could not reach the village. Check your internet connection.");
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        network.shutdownNow();
    }

    @PluginMethod
    public void notify(PluginCall call) {
        Notifier.show(getContext(), call.getString("id", ""), call.getString("kind", ""), call.getString("title", ""), call.getString("body", ""));
        call.resolve();
    }

    /** The alert whose notification started the app, if any. Answers once. */
    @PluginMethod
    public void launchAlert(PluginCall call) {
        JSObject result = new JSObject();
        String id = take(getActivity().getIntent());
        if (id != null) result.put("id", id);
        call.resolve(result);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        String id = take(intent);
        if (id != null) notifyListeners("alertOpened", new JSObject().put("id", id), true);
    }

    private static String take(Intent intent) {
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return null;
        String id = intent.getStringExtra(Notifier.EXTRA_ALERT);
        intent.removeExtra(Notifier.EXTRA_ALERT);
        return id;
    }

    @PluginMethod
    public void permission(PluginCall call) {
        call.resolve(new JSObject().put("state", state()));
    }

    @PluginMethod
    public void askPermission(PluginCall call) {
        if (state().equals("prompt")) {
            requestPermissionForAlias("notifications", call, "answered");
            return;
        }
        if (state().equals("denied")) {
            // Android will not ask twice, so take the user to the switch instead.
            getActivity().startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName()));
        }
        permission(call);
    }

    @PermissionCallback
    private void answered(PluginCall call) {
        permission(call);
    }

    private String state() {
        if (NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) return "granted";
        if (Build.VERSION.SDK_INT < 33) return "denied";
        PermissionState state = getPermissionState("notifications");
        return state == PermissionState.PROMPT || state == PermissionState.PROMPT_WITH_RATIONALE ? "prompt" : "denied";
    }
}
