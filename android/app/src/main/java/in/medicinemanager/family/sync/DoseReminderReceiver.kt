package family.medicinemanager.sync

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import family.medicinemanager.MainActivity
import family.medicinemanager.DeviceStore

class DoseReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val name = intent.getStringExtra("medicine_name") ?: "Medicine"
        val dose = intent.getDoubleExtra("dose", 1.0)
        val time = intent.getStringExtra("schedule_time") ?: ""
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(NotificationChannel("medicine_dose", "Medicine dose reminders", NotificationManager.IMPORTANCE_HIGH))
        }
        val open = PendingIntent.getActivity(context, 8102, Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val message = "Scheduled dose: $dose tablet(s). This is a reminder; the app cannot confirm that the medicine was taken."
        val notification = NotificationCompat.Builder(context, "medicine_dose")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Time to take $name")
            .setContentText(message)
            .setStyle(NotificationCompat.BigTextStyle().bigText(message))
            .setContentIntent(open).setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH).build()
        try {
            NotificationManagerCompat.from(context).notify((intent.getStringExtra("medicine_id") + time).hashCode(), notification)
        } catch (_: SecurityException) { }
        val cached = DeviceStore.get(context, "snapshot")
        if (!cached.isNullOrBlank()) {
            runCatching { DoseReminderScheduler.schedule(context, org.json.JSONObject(cached)) }
        }
    }
}

class DoseReminderBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        val snapshot = DeviceStore.get(context, "snapshot") ?: return
        runCatching { DoseReminderScheduler.schedule(context, org.json.JSONObject(snapshot)) }
    }
}
