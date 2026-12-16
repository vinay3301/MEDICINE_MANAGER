package family.medicinemanager

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.glance.appwidget.updateAll
import family.medicinemanager.sync.MedicineSyncWorker
import family.medicinemanager.widget.MedicineWidget
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

class MainActivity : Activity() {
    private lateinit var api: EditText
    private lateinit var token: EditText
    private lateinit var status: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(28, 32, 28, 24) }
        root.addView(TextView(this).apply { text = "Medicine Manager"; textSize = 25f })
        root.addView(TextView(this).apply {
            text = "Connect this phone to the family read-only widget. Ask the administrator for a one-time device token."
            textSize = 15f; setPadding(0, 12, 0, 20)
        })
        api = EditText(this).apply { hint = "Worker API URL (https://…workers.dev)"; setSingleLine(true); setText(DeviceStore.get(this@MainActivity, "api_url") ?: "") }
        token = EditText(this).apply { hint = "One-time read-only device token"; setSingleLine(true); setText(DeviceStore.get(this@MainActivity, "device_token") ?: "") }
        root.addView(api, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        root.addView(token, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        root.addView(Button(this).apply {
            text = "Connect and sync"
            setOnClickListener {
                val base = api.text.toString().trim().trimEnd('/')
                val credential = token.text.toString().trim()
                if (!base.startsWith("https://") || credential.length != 64 || credential.any { it !in "0123456789abcdef" }) {
                    status.text = "Enter the HTTPS Worker URL and the 64-character device token."
                } else {
                    DeviceStore.put(this@MainActivity, "api_url", base)
                    DeviceStore.put(this@MainActivity, "device_token", credential)
                    scheduleSync()
                    status.text = "Saved securely. Sync requested. Add the Medicine Manager widget to your home screen."
                }
            }
        }, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        root.addView(Button(this).apply { text = "Sync now"; setOnClickListener { scheduleSync() } },
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        root.addView(Button(this).apply {
            text = "Disconnect this phone"
            setOnClickListener {
                DeviceStore.clear(this@MainActivity)
                WorkManager.getInstance(this@MainActivity).cancelUniqueWork("medicine-manager-periodic-sync")
                status.text = "Disconnected. Cached family information and this phone's token were cleared."
                CoroutineScope(Dispatchers.Main).launch { MedicineWidget().updateAll(this@MainActivity) }
            }
        }, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        status = TextView(this).apply { text = "The widget is read-only. It shows the last successful sync when offline."; setPadding(0, 20, 0, 0) }
        root.addView(status)
        setContentView(root)
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 20)
        }
        if (DeviceStore.get(this, "device_token") != null) scheduleSync()
    }

    private fun scheduleSync() {
        val constraints = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
        val once = OneTimeWorkRequestBuilder<MedicineSyncWorker>().setConstraints(constraints).build()
        val periodic = PeriodicWorkRequestBuilder<MedicineSyncWorker>(6, TimeUnit.HOURS).setConstraints(constraints).build()
        WorkManager.getInstance(this).enqueue(once)
        WorkManager.getInstance(this).enqueueUniquePeriodicWork("medicine-manager-periodic-sync", ExistingPeriodicWorkPolicy.UPDATE, periodic)
    }
}
