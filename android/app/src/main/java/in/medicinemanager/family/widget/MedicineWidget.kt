package family.medicinemanager.widget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.widget.RemoteViews
import family.medicinemanager.DeviceStore
import family.medicinemanager.R
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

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
