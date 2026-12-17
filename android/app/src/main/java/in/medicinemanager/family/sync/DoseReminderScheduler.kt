package family.medicinemanager.sync

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

object DoseReminderScheduler {
    fun schedule(context: Context, snapshot: JSONObject) {
        val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val medicines = snapshot.optJSONArray("medicines") ?: return
        val now = System.currentTimeMillis()
        for (i in 0 until medicines.length()) {
            val medicine = medicines.optJSONObject(i) ?: continue
            val id = medicine.optString("id")
            val name = medicine.optString("name", "Medicine")
            val dose = medicine.optDouble("tablets_per_dose", 1.0)
            val raw = medicine.optString("dose_schedule_json", "[]")
            val times = runCatching { org.json.JSONArray(raw) }.getOrNull() ?: continue
            for (j in 0 until times.length()) {
                val time = runCatching { LocalTime.parse(times.getString(j)) }.getOrNull() ?: continue
                val next = LocalDate.now().atTime(time).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
                val trigger = if (next > now) next else next + 24L * 60L * 60L * 1000L
                val intent = Intent(context, DoseReminderReceiver::class.java)
                    .putExtra("medicine_id", id).putExtra("medicine_name", name)
                    .putExtra("dose", dose).putExtra("schedule_time", time.toString())
                val requestCode = (id + time.toString()).hashCode()
                val pending = PendingIntent.getBroadcast(context, requestCode, intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                try {
                    if (Build.VERSION.SDK_INT >= 23) manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, trigger, pending)
                    else manager.setExact(AlarmManager.RTC_WAKEUP, trigger, pending)
                } catch (_: SecurityException) {
                    manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, trigger, pending)
                }
            }
        }
    }
}
