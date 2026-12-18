package family.medicinemanager.sync

import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import android.util.Log
import family.medicinemanager.DeviceStore
import family.medicinemanager.R
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import kotlin.math.floor

/** Supplies every medicine card to the widget's scrollable GridView. */
class MedicineWidgetRemoteViewsService : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent): RemoteViewsFactory =
        MedicineWidgetRemoteViewsFactory(applicationContext)
}

private data class WidgetMedicineStatus(
    val expired: Boolean,
    val outOfStock: Boolean,
    val low: Boolean,
    val days: Double,
    val daysLabel: String,
    val needsRefill: Boolean
)

class MedicineWidgetRemoteViewsFactory(
    private val context: Context
) : RemoteViewsService.RemoteViewsFactory {
    private var medicines = JSONArray()

    override fun onCreate() = Unit

    override fun onDataSetChanged() {
        // Keep launcher collection callbacks resilient to malformed or unavailable cache data.
        medicines = try {
            val rawSnapshot = DeviceStore.get(context, "snapshot")
            val snapshotMedicines = rawSnapshot?.let { JSONObject(it).optJSONArray("medicines") } ?: JSONArray()
            val sorted = (0 until snapshotMedicines.length())
                .mapNotNull { snapshotMedicines.optJSONObject(it) }
                .sortedWith(compareBy<JSONObject> { it.optDouble("available_tablets", 0.0) }.thenBy { it.optString("name", "").lowercase() })
            Log.i("MedicineWidget", "Loaded ${sorted.size} medicine cards from device snapshot")
            JSONArray().apply { sorted.forEach { put(it) } }
        } catch (error: Exception) {
            Log.e("MedicineWidget", "Could not load cached medicine collection", error)
            JSONArray()
        }
    }
    override fun onDestroy() {
        medicines = JSONArray()
    }

    override fun getCount(): Int = medicines.length()

    override fun getViewAt(position: Int): RemoteViews? {
        return try {
        val item = medicines.optJSONObject(position) ?: return errorCard("Medicine data unavailable")
        val id = item.optString("id")
        val baseName = cleanDisplayText(item.optString("name", "")) ?: "Medicine"
        val strength = cleanDisplayText(item.optString("strength", ""))
            ?: cleanDisplayText(item.optString("dose", ""))
        val name = if (strength != null && !baseName.contains(strength, ignoreCase = true)) "$baseName $strength" else baseName
        val stock = item.optDouble("available_tablets", 0.0)
        val status = statusFor(item, stock)
        val row = RemoteViews(context.packageName, R.layout.medicine_widget_row)

        row.setTextViewText(R.id.widget_medicine_name, name)
        row.setTextViewText(R.id.widget_medicine_days, status.daysLabel)
        row.setTextViewText(
            R.id.widget_medicine_tablets,
            "${stock.toInt()} tablet${if (stock.toInt() == 1) "" else "s"}"
        )
        val severity = when {
            status.expired || status.outOfStock -> {
                val label = if (status.outOfStock) "OUT OF STOCK" else "EXPIRED"
                Triple(R.drawable.widget_card_critical, R.drawable.widget_chip_critical, label)
            }
            status.low -> Triple(R.drawable.widget_card_refill, R.drawable.widget_chip_warning, "REFILL SOON")
            else -> Triple(R.drawable.widget_card_normal, R.drawable.widget_chip_ok, "OK")
        }
        row.setInt(R.id.widget_medicine_card, "setBackgroundResource", severity.first)
        row.setInt(R.id.widget_medicine_chip, "setBackgroundResource", severity.second)
        row.setTextViewText(R.id.widget_medicine_chip, severity.third)
        val showRefillAction = status.needsRefill
        row.setViewVisibility(
            R.id.widget_medicine_status_spacer,
            if (showRefillAction) android.view.View.GONE else android.view.View.VISIBLE
        )
        row.setTextColor(
            R.id.widget_medicine_days,
            when {
                status.expired || status.outOfStock -> android.graphics.Color.rgb(180, 45, 45)
                status.low -> android.graphics.Color.rgb(170, 82, 18)
                else -> android.graphics.Color.rgb(36, 89, 166)
            }
        )

        row.setOnClickFillInIntent(
            R.id.widget_medicine_card,
            Intent().putExtra("action", "open_medicine")
        )
        if (status.needsRefill) {
            row.setViewVisibility(R.id.widget_medicine_buy, android.view.View.VISIBLE)
            row.setOnClickFillInIntent(
                R.id.widget_medicine_buy,
                Intent()
                    .putExtra("action", "refill_request")
                    .putExtra("medicine_id", id)
                    .putExtra("medicine_name", name)
            )
        } else {
            row.setViewVisibility(R.id.widget_medicine_buy, android.view.View.GONE)
        }
        return row
        } catch (error: Exception) {
            Log.e("MedicineWidget", "getViewAt failed at position $position", error)
            errorCard("Unable to display this medicine")
        }
    }

    private fun errorCard(message: String): RemoteViews =
        RemoteViews(context.packageName, R.layout.medicine_widget_error_item).apply {
            setTextViewText(R.id.widget_medicine_error_text, message)
        }

    override fun getLoadingView(): RemoteViews = RemoteViews(context.packageName, R.layout.medicine_widget_loading_item)
    override fun getViewTypeCount(): Int = 1
    override fun getItemId(position: Int): Long =
        medicines.optJSONObject(position)?.optString("id")?.hashCode()?.toLong() ?: position.toLong()
    override fun hasStableIds(): Boolean = true

    private fun cleanDisplayText(value: String?): String? {
        val cleaned = value?.trim()?.takeIf {
            it.isNotEmpty() && !it.equals("null", ignoreCase = true) && !it.equals("undefined", ignoreCase = true)
        }
        return cleaned
    }

    private fun statusFor(item: JSONObject, stock: Double): WidgetMedicineStatus {
        val daily = item.optDouble("tablets_per_dose", 0.0) * item.optDouble("doses_per_day", 0.0)
        val days = if (daily > 0) stock / daily else Double.NaN
        val threshold = item.optDouble("refill_alert_days", 2.0)
        val expiry = item.optString("expiry_date", "")
        val expired = runCatching {
            expiry.isNotBlank() && LocalDate.parse(expiry).isBefore(LocalDate.now())
        }.getOrDefault(false)
        val outOfStock = stock <= 0
        val low = !days.isNaN() && days <= threshold
        val daysLabel = when {
            expired -> "Expired"
            outOfStock -> "0 days left"
            days.isNaN() -> "— days left"
            else -> "${floor(days).toInt()} day${if (floor(days).toInt() == 1) "" else "s"} left"
        }
        return WidgetMedicineStatus(expired, outOfStock, low, days, daysLabel, expired || outOfStock || low)
    }
}
