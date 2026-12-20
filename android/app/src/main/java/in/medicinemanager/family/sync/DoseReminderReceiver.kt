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
import org.json.JSONArray
import org.json.JSONObject

class DoseReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val time = intent.getStringExtra("schedule_time") ?: return
        val entries = runCatching {
            JSONArray(intent.getStringExtra("medicines_json") ?: "[]")
        }.getOrNull() ?: return
        if (entries.length() == 0) return

        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(
                NotificationChannel("medicine_dose", "Medicine dose reminders", NotificationManager.IMPORTANCE_HIGH)
            )
        }
        val open = PendingIntent.getActivity(
            context, 8102, Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        // All medicines scheduled for this wall-clock time are delivered by
        // this single alarm, together, rather than competing for idle alarm quota.
        for (i in 0 until entries.length()) {
            val medicine = entries.optJSONObject(i) ?: continue
            val id = medicine.optString("medicine_id")
            val name = medicine.optString("medicine_name", "Medicine")
            val dose = medicine.optDouble("dose", 1.0)
            val message = "Scheduled dose: $dose tablet(s). This is a reminder; the app cannot confirm that the medicine was taken."
            val notification = NotificationCompat.Builder(context, "medicine_dose")
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle("Time to take $name")
                .setContentText(message)
                .setStyle(NotificationCompat.BigTextStyle().bigText(message))
                .setContentIntent(open)
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .build()
            try {
                NotificationManagerCompat.from(context).notify((id + time).hashCode(), notification)
            } catch (_: SecurityException) { }
        }

        // Re-arm only this time group for tomorrow. Do not reschedule every
        // medicine after each individual alarm fires.
        DoseReminderScheduler.scheduleNext(context, time, entries)
    }
}

class DoseReminderBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        val snapshot = DeviceStore.get(context, "snapshot") ?: return
        runCatching { DoseReminderScheduler.schedule(context, JSONObject(snapshot)) }
    }
}
