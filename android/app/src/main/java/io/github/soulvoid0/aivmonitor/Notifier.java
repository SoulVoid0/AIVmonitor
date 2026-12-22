package io.github.soulvoid0.aivmonitor;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

/** Shows an alert as a system notification that opens the matching moment when tapped. */
final class Notifier {
    static final String EXTRA_ALERT = "aiv.alert";

    private Notifier() {}

    static void show(Context context, String id, String kind, String title, String body) {
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        if (!manager.areNotificationsEnabled()) return;
        NotificationManager system = context.getSystemService(NotificationManager.class);
        system.createNotificationChannel(new NotificationChannel("village", "Village news", NotificationManager.IMPORTANCE_DEFAULT));
        system.createNotificationChannel(new NotificationChannel("people", "Humans and outreach", NotificationManager.IMPORTANCE_DEFAULT));
        system.createNotificationChannel(new NotificationChannel("watch", "Your keywords and agents", NotificationManager.IMPORTANCE_DEFAULT));

        Intent open = new Intent(context, MainActivity.class)
            .setAction(Intent.ACTION_MAIN)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(EXTRA_ALERT, id);
        PendingIntent tap = PendingIntent.getActivity(context, id.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        try {
            manager.notify(id.hashCode(), new NotificationCompat.Builder(context, channel(kind))
                .setSmallIcon(R.drawable.ic_notify)
                .setColor(0xFFF0A81C)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setContentIntent(tap)
                .setAutoCancel(true)
                .build());
        } catch (SecurityException ignored) {
            // The permission was withdrawn a moment ago; the alert is still in the app's own list.
        }
    }

    private static String channel(String kind) {
        switch (kind) {
            case "human": case "outreach": return "people";
            case "keyword": case "follow": return "watch";
            default: return "village";
        }
    }
}
