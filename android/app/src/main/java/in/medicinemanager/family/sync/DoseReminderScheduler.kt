package family.medicinemanager.sync

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

/**
 * One alarm is registered per distinct wall-clock dose time, not per medicine.
 * This prevents Android's allow-while-idle alarm quota from spacing medicines
 * that are meant to be taken together.
 */
object DoseReminderScheduler {
    fun schedule(context: Context, snapshot: JSONObject) {
        val medicines = snapshot.optJSONArray("medicines") ?: return
        val grouped = linkedMapOf<LocalTime, JSONArray>()

        for (i in 0 until medicines.length()) {
            val medicine = medicines.optJSONObject(i) ?: continue
            val id = medicine.optString("id")
            if (id.isBlank()) continue
            val times = runCatching {
                JSONArray(medicine.optString("dose_schedule_json", "[]"))
            }.getOrNull() ?: continue

            for (j in 0 until times.length()) {
                val time = runCatching { LocalTime.parse(times.optString(j)) }.getOrNull() ?: continue
                val entries = grouped.getOrPut(time) { JSONArray() }
                // Avoid duplicate reminders if the same time is listed twice.
                val alreadyAdded = (0 until entries.length()).any {
                    entries.optJSONObject(it)?.optString("medicine_id") == id
                }
                if (!alreadyAdded) {
                    entries.put(JSONObject()
                        .put("medicine_id", id)
                        .put("medicine_name", medicine.optString("name", "Medicine"))
                        .put("dose", medicine.optDouble("tablets_per_dose", 1.0)))
                }
            }
        }

        grouped.forEach { (time, entries) -> scheduleGroup(context, time, entries, nextTrigger(time)) }
    }

    /** Schedules the next occurrence of one grouped dose time. */
    fun scheduleNext(context: Context, timeText: String, entries: JSONArray) {
        val time = runCatching { LocalTime.parse(timeText) }.getOrNull() ?: return
        scheduleGroup(context, time, entries, nextTrigger(time))
    }

    private fun nextTrigger(time: LocalTime): Long {
        val zone = ZoneId.systemDefault()
        val today = LocalDate.now(zone).atTime(time).atZone(zone)
        val now = java.time.ZonedDateTime.now(zone)
        val next = if (today.isAfter(now)) today else today.plusDays(1)
        return next.toInstant().toEpochMilli()
    }

    private fun scheduleGroup(context: Context, time: LocalTime, entries: JSONArray, triggerAt: Long) {
        val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val intent = Intent(context, DoseReminderReceiver::class.java)
            .putExtra("schedule_time", time.toString())
            .putExtra("medicines_json", entries.toString())
        val pending = PendingIntent.getBroadcast(
            context,
            ("dose-group-" + time).hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        try {
            val exactAllowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || manager.canScheduleExactAlarms()
            if (exactAllowed) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
                } else {
                    manager.setExact(AlarmManager.RTC_WAKEUP, triggerAt, pending)
                }
            } else {
                // Android will defer this fallback while idle. The app UI should
                // direct users to enable exact alarms for punctual reminders.
                manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
            }
        } catch (_: SecurityException) {
            runCatching { manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending) }
        }
    }
}
