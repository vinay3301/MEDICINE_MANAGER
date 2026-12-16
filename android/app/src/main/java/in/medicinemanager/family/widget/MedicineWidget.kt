package family.medicinemanager.widget

import android.content.Context
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Column
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.padding
import androidx.glance.text.Text
import androidx.glance.unit.ColorProvider
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import family.medicinemanager.DeviceStore
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.Locale

/**
 * Keep all snapshot parsing and date/stock calculations outside Glance composition.
 * The launcher-facing composition below intentionally contains only basic Glance
 * layout and Text nodes, avoiding runtime work while RemoteViews are being built.
 */
class MedicineWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val display = buildDisplay(context)
        provideContent {
            Column(
                modifier = GlanceModifier
                    .fillMaxSize()
                    .background(ColorProvider(Color.White))
                    .padding(12.dp)
            ) {
                Text("FAMILY HEALTH")
                Text(display.summary)
                display.medicineLines.forEach { line -> Text(line) }
                if (display.moreCount > 0) Text("+ ${display.moreCount} more medicines")
                Text("READ-ONLY FAMILY VIEW")
                Text(display.lastSync)
            }
        }
    }

    private fun buildDisplay(context: Context): WidgetDisplay = runCatching {
        val raw = DeviceStore.get(context, "snapshot")
        val snapshot = raw?.let(::JSONObject)
            ?: return WidgetDisplay(
                summary = "Connect this phone in Medicine Manager to view family stock.",
                medicineLines = emptyList(),
                moreCount = 0,
                lastSync = "Waiting for first sync"
            )

        val medicines = snapshot.optJSONArray("medicines")
        val total = medicines?.length() ?: 0
        var attention = 0
        val lines = mutableListOf<String>()
        if (medicines != null) {
            for (index in 0 until medicines.length()) {
                val item = medicines.optJSONObject(index) ?: continue
                val stock = item.optDouble("available_tablets", 0.0)
                val perDose = item.optDouble("tablets_per_dose", 0.0)
                val doses = item.optDouble("doses_per_day", 0.0)
                val dailyUse = perDose * doses
                val days = if (dailyUse > 0.0) stock / dailyUse else Double.NaN
                val threshold = item.optDouble("refill_alert_days", 2.0)
                val expiry = item.optString("expiry_date", "")
                val expired = runCatching {
                    expiry.isNotBlank() && LocalDate.parse(expiry).isBefore(LocalDate.now())
                }.getOrDefault(false)
                val low = !days.isNaN() && days <= threshold
                if (low || expired || stock <= 0.0) attention++
                if (lines.size < MAX_MEDICINES) {
                    val status = when {
                        expired -> "Expired"
                        stock <= 0.0 -> "Out of stock"
                        low -> "Refill soon"
                        days.isNaN() -> "Schedule not set"
                        else -> String.format(Locale.US, "%.1f days", days)
                    }
                    val name = item.optString("name", "Medicine").ifBlank { "Medicine" }
                    lines.add("$name · $status")
                }
            }
        }

        val lastSync = DeviceStore.get(context, "last_sync")
            ?.let { value ->
                runCatching {
                    Instant.parse(value).atZone(ZoneId.systemDefault()).toLocalTime()
                        .format(java.time.format.DateTimeFormatter.ofPattern("HH:mm"))
                }.getOrNull()
            }
            ?: "Not synced"

        WidgetDisplay(
            summary = "$total medicines · $attention need attention",
            medicineLines = lines,
            moreCount = (total - lines.size).coerceAtLeast(0),
            lastSync = "Last sync: $lastSync"
        )
    }.getOrElse {
        WidgetDisplay(
            summary = "Family stock is synced, but this widget could not read the saved snapshot.",
            medicineLines = emptyList(),
            moreCount = 0,
            lastSync = "Open Medicine Manager and tap Sync now"
        )
    }

    private data class WidgetDisplay(
        val summary: String,
        val medicineLines: List<String>,
        val moreCount: Int,
        val lastSync: String
    )

    private companion object {
        const val MAX_MEDICINES = 4
    }
}

class MedicineWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = MedicineWidget()
}
