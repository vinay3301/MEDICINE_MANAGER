package family.medicinemanager.widget

import android.content.Context
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Column
import androidx.glance.layout.padding
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import family.medicinemanager.DeviceStore
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

class MedicineWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val snapshot = DeviceStore.get(context, "snapshot")?.let { runCatching { JSONObject(it) }.getOrNull() }
        val lastSync = DeviceStore.get(context, "last_sync")
        provideContent {
            Column(modifier = GlanceModifier.background(ColorProvider(Color.White)).padding(12.dp)) {
                Text("FAMILY HEALTH", style = TextStyle(color = ColorProvider(Color(0xFF244B68))))
                if (snapshot == null) {
                    Text("Connect this phone in Medicine Manager to view family stock.")
                } else {
                    val medicines = snapshot.optJSONArray("medicines")
                    val total = medicines?.length() ?: 0
                    var attention = 0
                    val lines = mutableListOf<String>()
                    if (medicines != null) for (i in 0 until medicines.length()) {
                        val item = medicines.optJSONObject(i) ?: continue
                        val stock = item.optDouble("available_tablets", 0.0)
                        val daily = item.optDouble("tablets_per_dose", 0.0) * item.optDouble("doses_per_day", 0.0)
                        val days = if (daily > 0) stock / daily else Double.NaN
                        val threshold = item.optDouble("refill_alert_days", 2.0)
                        val expiry = item.optString("expiry_date", "")
                        val expired = runCatching { expiry.isNotBlank() && LocalDate.parse(expiry).isBefore(LocalDate.now()) }.getOrDefault(false)
                        val low = !days.isNaN() && days <= threshold
                        if (low || expired) attention++
                        if (lines.size < 4) {
                            val status = when { expired -> "Expired"; stock <= 0 -> "Out"; low -> "Refill"; days.isNaN() -> "Check schedule"; else -> "${"%.1f".format(days)} days" }
                            lines.add("${item.optString("name")} · $status")
                        }
                    }
                    Text("$total medicines · $attention need attention")
                    lines.forEach { Text(it) }
                    if (total > 4) Text("+ ${total - 4} more medicines")
                    Text("Read-only view")
                    val syncLabel = lastSync?.let { runCatching { Instant.parse(it).atZone(ZoneId.systemDefault()).toLocalTime().toString().take(5) }.getOrNull() } ?: "Not synced"
                    Text("Last sync: $syncLabel")
                }
            }
        }
    }
}
class MedicineWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = MedicineWidget()
}
