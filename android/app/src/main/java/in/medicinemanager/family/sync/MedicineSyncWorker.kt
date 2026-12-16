package family.medicinemanager.sync

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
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
import java.util.Locale
import kotlin.math.floor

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
            val medicines = snapshot?.optJSONArray("medicines")
            val people = snapshot?.optJSONArray("people")
            val firstPerson = people?.optJSONObject(0)?.optString("display_name").orEmpty()
            val title = if (people?.length() == 1 && firstPerson.isNotBlank()) "$firstPerson's Medicine Stock" else "Family Medicine Stock"
            views.setTextViewText(R.id.widget_title, title)
            views.removeAllViews(R.id.widget_medicine_list)
            val openIntent = Intent(context, family.medicinemanager.MainActivity::class.java)
            val openPending = PendingIntent.getActivity(context, 9201, openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            views.setOnClickPendingIntent(R.id.widget_root, openPending)
            if (medicines == null) {
                views.setTextViewText(R.id.widget_summary, "Connect this phone in Medicine Manager to view family stock.")
                views.setTextViewText(R.id.widget_footer, "Tap to connect this phone")
            } else {
                var attention = 0
                for (i in 0 until medicines.length()) {
                    val item = medicines.optJSONObject(i) ?: continue
                    val stock = item.optDouble("available_tablets", 0.0)
                    val daily = item.optDouble("tablets_per_dose", 0.0) * item.optDouble("doses_per_day", 0.0)
                    val days = if (daily > 0) stock / daily else Double.NaN
                    val threshold = item.optDouble("refill_alert_days", 2.0)
                    val expiry = item.optString("expiry_date", "")
                    val expired = runCatching { expiry.isNotBlank() && LocalDate.parse(expiry).isBefore(LocalDate.now()) }.getOrDefault(false)
                    val low = !days.isNaN() && days <= threshold
                    val needsRefill = low || expired || stock <= 0
                    if (needsRefill) attention++
                    if (i < 3) {
                        val medicineId = item.optString("id")
                        val name = item.optString("name", "Medicine")
                        val row = RemoteViews(context.packageName, R.layout.medicine_widget_row)
                        row.setTextViewText(R.id.widget_medicine_name, name)
                        val daysLabel = when {
                            expired -> "Expired"
                            stock <= 0 -> "0 days"
                            days.isNaN() -> "— days"
                            else -> "${floor(days).toInt()} days"
                        }
                        row.setTextViewText(R.id.widget_medicine_days, daysLabel)
                        val personName = item.optString("person_name")
                        val stockLabel = "${stock.toInt()} tablets remaining"
                        row.setTextViewText(R.id.widget_medicine_status,
                            if ((people?.length() ?: 0) > 1 && personName.isNotBlank()) "$personName · $stockLabel" else stockLabel)
                        row.setInt(R.id.widget_medicine_card, "setBackgroundResource",
                            if (needsRefill) R.drawable.widget_card_refill else R.drawable.widget_card_normal)
                        row.setTextColor(R.id.widget_medicine_days,
                            if (needsRefill) android.graphics.Color.rgb(170, 82, 18) else android.graphics.Color.rgb(36, 89, 166))
                        val requestIntent = Intent(context, family.medicinemanager.MainActivity::class.java).apply {
                            putExtra("action", "refill_request")
                            putExtra("medicine_id", medicineId)
                            putExtra("medicine_name", name)
                        }
                        val requestPending = PendingIntent.getActivity(context, medicineId.hashCode(), requestIntent,
                            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                        row.setOnClickPendingIntent(R.id.widget_medicine_buy, requestPending)
                        views.addView(R.id.widget_medicine_list, row)
                    }
                }
                val total = medicines.length()
                views.setTextViewText(R.id.widget_summary,
                    if (attention == 0) "$total medicines · Stock looks sufficient" else "$attention refill${if (attention == 1) "" else "s"} needed")
                if (total > 3) {
                    val more = RemoteViews(context.packageName, R.layout.medicine_widget_row)
                    more.setTextViewText(R.id.widget_medicine_name, "+ ${total - 3} more medicines")
                    more.setTextViewText(R.id.widget_medicine_days, "")
                    more.setTextViewText(R.id.widget_medicine_status, "")
                    more.setViewVisibility(R.id.widget_medicine_buy, android.view.View.GONE)
                    views.addView(R.id.widget_medicine_list, more)
                }
                views.setTextViewText(R.id.widget_footer, "Tap to manage medicines")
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
