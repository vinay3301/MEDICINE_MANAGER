package family.medicinemanager.sync

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import androidx.glance.appwidget.updateAll
import family.medicinemanager.DeviceStore
import family.medicinemanager.widget.MedicineWidget
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.time.LocalDate
import java.time.Instant
import java.time.ZoneId

private const val API_BASE = "https://medicine-manager-api.vinaykinnera3301.workers.dev"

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
                    MedicineWidget().updateAll(applicationContext)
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
            MedicineWidget().updateAll(applicationContext)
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
