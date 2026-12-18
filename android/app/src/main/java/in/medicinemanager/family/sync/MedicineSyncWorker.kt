package family.medicinemanager.sync

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.net.Uri
import android.content.Context
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.widget.RemoteViews
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.CoroutineWorker
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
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

private const val ACTION_WIDGET_SYNC = "family.medicinemanager.action.WIDGET_SYNC"

private const val API_BASE = "https://medicine-manager-api.vinaykinnera3301.workers.dev"

/** Updates each member phone's resizable, scrollable medicine-card grid. */
object MedicineWidget {
    fun updateAll(context: Context) {
        val manager = AppWidgetManager.getInstance(context)
        val component = ComponentName(context, MedicineWidgetReceiver::class.java)
        manager.getAppWidgetIds(component).forEach { updateWidget(context, it) }
    }

    fun updateWidget(context: Context, appWidgetId: Int) {
        val manager = AppWidgetManager.getInstance(context)
        val views = RemoteViews(context.packageName, R.layout.medicine_widget_loading)
        val snapshot = DeviceStore.get(context, "snapshot")
            ?.let { runCatching { JSONObject(it) }.getOrNull() }
        val medicines = snapshot?.optJSONArray("medicines")
        val people = snapshot?.optJSONArray("people")
        val memberName = people?.optJSONObject(0)?.optString("display_name").orEmpty()
        views.setTextViewText(
            R.id.widget_title,
            if (memberName.isNotBlank()) "$memberName's Medicine Stock" else "My Medicine Stock"
        )

        if (medicines == null) {
            views.setTextViewText(R.id.widget_summary, "Connect this phone to load your medicines.")
            views.setTextViewText(R.id.widget_empty, "No synced medicine data yet.")
        } else {
            var attention = 0
            for (i in 0 until medicines.length()) {
                val item = medicines.optJSONObject(i) ?: continue
                val stock = item.optDouble("available_tablets", 0.0)
                val daily = item.optDouble("tablets_per_dose", 0.0) * item.optDouble("doses_per_day", 0.0)
                val days = if (daily > 0) stock / daily else Double.NaN
                val threshold = item.optDouble("refill_alert_days", 2.0)
                val expiry = item.optString("expiry_date", "")
                val expired = runCatching {
                    expiry.isNotBlank() && java.time.LocalDate.parse(expiry).isBefore(java.time.LocalDate.now())
                }.getOrDefault(false)
                if (expired || stock <= 0 || (!days.isNaN() && days <= threshold)) attention++
            }
            val total = medicines.length()
            views.setTextViewText(
                R.id.widget_summary,
                if (attention == 0) "$total medicines · Stock looks sufficient" else "$attention of $total need attention"
            )
            views.setTextViewText(
                R.id.widget_empty,
                if (total == 0) "No medicines added for this family member yet." else ""
            )
        }
        views.setTextViewText(R.id.widget_footer, "Tap a card to open · Scroll for more")

        val syncIntent = Intent(context, MedicineWidgetReceiver::class.java).setAction(ACTION_WIDGET_SYNC)
        val syncPending = PendingIntent.getBroadcast(
            context, 9601 + appWidgetId, syncIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        views.setOnClickPendingIntent(R.id.widget_sync_now, syncPending)

        val options = manager.getAppWidgetOptions(appWidgetId)
        val availableWidth = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0)
        val columns = if (availableWidth >= 340) 2 else 1
        views.setInt(R.id.widget_medicine_grid, "setNumColumns", columns)

        val serviceIntent = Intent(context, MedicineWidgetRemoteViewsService::class.java).apply {
            data = Uri.parse("medicine-manager-widget://grid/$appWidgetId")
        }
        views.setRemoteAdapter(R.id.widget_medicine_grid, serviceIntent)
        views.setEmptyView(R.id.widget_medicine_grid, R.id.widget_empty)

        val openIntent = Intent(context, family.medicinemanager.MainActivity::class.java)
        val openPending = PendingIntent.getActivity(
            context, 9201 + appWidgetId, openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        views.setOnClickPendingIntent(R.id.widget_root, openPending)
        val itemIntent = Intent(context, family.medicinemanager.MainActivity::class.java)
        val itemPending = PendingIntent.getActivity(
            context, 9401 + appWidgetId, itemIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        )
        views.setPendingIntentTemplate(R.id.widget_medicine_grid, itemPending)
        manager.updateAppWidget(appWidgetId, views)
        manager.notifyAppWidgetViewDataChanged(appWidgetId, R.id.widget_medicine_grid)
    }
}

class MedicineWidgetReceiver : android.appwidget.AppWidgetProvider() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == ACTION_WIDGET_SYNC) {
            WorkManager.getInstance(context).enqueue(OneTimeWorkRequestBuilder<MedicineSyncWorker>().build())
            return
        }
        super.onReceive(context, intent)
    }

    override fun onUpdate(context: Context, manager: AppWidgetManager, appWidgetIds: IntArray) {
        MedicineWidget.updateAll(context)
    }

    override fun onEnabled(context: Context) {
        MedicineWidget.updateAll(context)
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        manager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: android.os.Bundle
    ) {
        MedicineWidget.updateWidget(context, appWidgetId)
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
            DeviceStore.put(applicationContext, "sync_status", "Your medicine data synced successfully.")
            DoseReminderScheduler.schedule(applicationContext, snapshot)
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
