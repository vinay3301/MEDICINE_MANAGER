package family.medicinemanager.sync

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.widget.RemoteViews
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import family.medicinemanager.DeviceStore
import family.medicinemanager.R
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.time.LocalDate
import java.time.Instant
import java.time.ZoneId

private const val API_BASE = "https://medicine-manager-api.vinaykinnera3301.workers.dev"

object MedicineWidget {
    fun updateAll(context: Context) {
        val manager = AppWidgetManager.getInstance(context)
        val component = ComponentName(context, MedicineWidgetReceiver::class.java)
        val ids = manager.getAppWidgetIds(component)
        ids.forEach { id ->
            val views = RemoteViews(context.packageName, R.layout.medicine_widget_loading)
            val snapshot = DeviceStore.get(context, "snapshot")
                ?.let { runCatching { JSONObject(it) }.getOrNull() }
            val lastSync = DeviceStore.get(context, "last_sync")
            val medicines = snapshot?.optJSONArray("medicines")
            val total = medicines?.length() ?: 0
            var attention = 0
            views.removeAllViews(R.id.widget_medicine_list)
            if (medicines == null) {
                views.setTextViewText(R.id.widget_summary, "Connect this phone in Medicine Manager to view family stock.")
                views.setTextViewText(R.id.widget_footer, "Read-only family view")
            } else {
                for (i in 0 until medicines.length()) {
                    val item = medicines.optJSONObject(i) ?: continue
                    val stock = item.optDouble("available_tablets", 0.0)
                    val daily = item.optDouble("tablets_per_dose", 0.0) * item.optDouble("doses_per_day", 0.0)
                    val days = if (daily > 0) stock / daily else Double.NaN
                    val threshold = item.optDouble("refill_alert_days", 2.0)
                    val expiry = item.optString("expiry_date", "")
                    val expired = runCatching { expiry.isNotBlank() && LocalDate.parse(expiry).isBefore(LocalDate.now()) }.getOrDefault(false)
                    val low = !days.isNaN() && days <= threshold
                    if (low || expired || stock <= 0) attention++
                    if (i < 4) {
                        val status = when {
                            expired -> "Expired"
                            stock <= 0 -> "Out of stock"
                            low -> "Refill soon"
                            days.isNaN() -> "Check schedule"
                            else -> "${"%.1f".format(days)} days left"
                        }
                        val row = RemoteViews(context.packageName, R.layout.medicine_widget_row)
                        row.setTextViewText(R.id.widget_medicine_name, item.optString("name", "Medicine"))
                        row.setTextViewText(R.id.widget_medicine_status, status)
                        views.addView(R.id.widget_medicine_list, row)
                    }
                }
                views.setTextViewText(R.id.widget_summary, "$total medicines · $attention need attention")
                if (total > 4) {
                    val more = RemoteViews(context.packageName, R.layout.medicine_widget_row)
                    more.setTextViewText(R.id.widget_medicine_name, "+ ${total - 4} more medicines")
                    more.setTextViewText(R.id.widget_medicine_status, "")
                    views.addView(R.id.widget_medicine_list, more)
                }
                val syncLabel = lastSync?.let {
                    runCatching { Instant.parse(it).atZone(ZoneId.systemDefault()).toLocalTime().toString().take(5) }.getOrNull()
                } ?: "Not synced"
                views.setTextViewText(R.id.widget_footer, "Read-only · Last sync: $syncLabel")
            }
            manager.updateAppWidget(id, views)
        }
    }
}

class MedicineWidgetReceiver : android.appwidget.AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, appWidgetIds: IntArray) {
        MedicineWidget.updateAll(context)
    }

    override fun onEnabled(context: Context) {
        MedicineWidget.updateAll(context)
    }
}


class MedicineSyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val token = DeviceStore.get(applicationContext, "device_token") ?: return Result.failure()
        if (token.length != 64) return Result.failure()
        return try {
            val connection = (URL("$API_BASE/api/device/snapshot").openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 15000
                readTimeout = 20000
                setRequestProperty("Authorization", "Bearer $token")
                setRequestProperty("Accept", "application/json")
            }
            val code = connection.responseCode
            if (code !in 200..299) {
                connection.disconnect()
                if (code == 401) {
                    DeviceStore.clear(applicationContext)
                    DeviceStore.put(applicationContext, "sync_status", "Device access expired or was revoked. Pair this phone again.")
                    MedicineWidget.updateAll(applicationContext)
                    return Result.failure()
                }
                DeviceStore.put(applicationContext, "sync_status", "Sync failed (HTTP $code). Please try again.")
                return Result.retry()
            }
            val body = connection.inputStream.bufferedReader().use { it.readText() }
            connection.disconnect()
            val snapshot = JSONObject(body)
            DeviceStore.put(applicationContext, "snapshot", snapshot.toString())
            DeviceStore.put(applicationContext, "last_sync", Instant.now().toString())
            DeviceStore.put(applicationContext, "sync_status", "Family data synced successfully.")
            notifyForLowStock(snapshot)
            MedicineWidget.updateAll(applicationContext)
            Result.success()
        } catch (error: Exception) {
            DeviceStore.put(applicationContext, "sync_status", "Sync failed: ${error.message ?: "network error"}")
            Result.retry()
        }
    }

    private fun notifyForLowStock(snapshot: JSONObject) {
        val manager = applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(NotificationChannel("medicine_refill", "Medicine refill reminders", NotificationManager.IMPORTANCE_DEFAULT))
        }
        val medicines = snapshot.optJSONArray("medicines") ?: return
        val today = LocalDate.now()
        for (i in 0 until medicines.length()) {
            val medicine = medicines.optJSONObject(i) ?: continue
            val name = medicine.optString("name", "Medicine")
            val stock = medicine.optDouble("available_tablets", Double.NaN)
            val perDose = medicine.optDouble("tablets_per_dose", Double.NaN)
            val doses = medicine.optDouble("doses_per_day", Double.NaN)
            val threshold = medicine.optDouble("refill_alert_days", 2.0)
            if (!stock.isFinite() || !perDose.isFinite() || !doses.isFinite() || perDose <= 0 || doses <= 0) continue
            val days = stock / (perDose * doses)
            val expiry = medicine.optString("expiry_date", "")
            val expired = runCatching { expiry.isNotBlank() && LocalDate.parse(expiry).isBefore(today) }.getOrDefault(false)
            val refillDue = days <= threshold
            if (!refillDue && !expired) continue
            val key = "notice_${medicine.optString("id")}_${today}"
            if (DeviceStore.get(applicationContext, key) == "sent") continue
            val message = when {
                expired -> "Expiry date has passed. Check with your pharmacist before use."
                stock <= 0 -> "Recorded stock is zero. Please arrange a refill."
                else -> "About ${"%.1f".format(days)} days of recorded stock remain."
            }
            val notification = NotificationCompat.Builder(applicationContext, "medicine_refill")
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle("Medicine stock reminder: $name")
                .setContentText(message)
                .setStyle(NotificationCompat.BigTextStyle().bigText(message))
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setAutoCancel(true).build()
            try {
                NotificationManagerCompat.from(applicationContext).notify((medicine.optString("id").hashCode() and 0x7fffffff), notification)
                DeviceStore.put(applicationContext, key, "sent")
            } catch (_: SecurityException) { /* Notifications are optional until permission is granted. */ }
        }
    }
}
