package family.medicinemanager

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.content.Context
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import family.medicinemanager.sync.MedicineSyncWorker
import family.medicinemanager.sync.MedicineWidget
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

private const val API_BASE = "https://medicine-manager-api.vinaykinnera3301.workers.dev"

class MainActivity : Activity() {
    private lateinit var root: LinearLayout
    private lateinit var codeInput: EditText
    private lateinit var status: TextView
    private lateinit var connectButton: Button
    private lateinit var syncButton: Button
    private lateinit var disconnectButton: Button
    private lateinit var historyButton: Button
    private lateinit var familySection: LinearLayout
    private lateinit var rolePanel: LinearLayout

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        buildScreen()
        val isRefillAction = intent.getStringExtra("action") == "refill_request"
        handleRefillIntent(intent)
        if (!isRefillAction) checkForAppUpdate()
        refreshStatus()
        if (DeviceStore.get(this, "device_token") != null) scheduleSync()
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 20)
        }
    }

    private fun buildScreen() {
        val page = ScrollView(this).apply {
            setBackgroundColor(Color.rgb(244, 247, 255))
            isFillViewport = true
        }
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(22), dp(30), dp(22), dp(28))
        }
        page.addView(root)
        root.addView(TextView(this).apply {
            text = "FAMILY HEALTH ORGANISER"
            textSize = 11f; letterSpacing = .14f; setTextColor(Color.rgb(37, 99, 160))
            setTypeface(null, Typeface.BOLD); gravity = Gravity.CENTER
        }, matchWrap())
        root.addView(TextView(this).apply {
            text = "Medicine Manager"; textSize = 28f; setTextColor(Color.rgb(28, 48, 78))
            setTypeface(null, Typeface.BOLD); setPadding(0, dp(7), 0, dp(4))
            gravity = Gravity.CENTER
        }, matchWrap())
        root.addView(TextView(this).apply {
            text = "Your family’s medicine stock, at a glance."
            textSize = 15f; setTextColor(Color.rgb(93, 110, 133)); setPadding(0, 0, 0, dp(20))
            gravity = Gravity.CENTER
        }, matchWrap())
        rolePanel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(16), dp(16), dp(16), dp(12))
            background = rounded(Color.WHITE, 18)
        }
        rolePanel.addView(TextView(this).apply {
            text = "Choose how to continue"; textSize = 17f; setTextColor(Color.rgb(30,55,86))
            setTypeface(null, Typeface.BOLD); gravity = Gravity.CENTER
        }, matchWrap())
        rolePanel.addView(TextView(this).apply {
            text = "Administrators manage the family dashboard. Each family member signs in with their personal PIN to see only their own medicines and history."
            textSize = 13f; setTextColor(Color.rgb(100,116,139)); setPadding(0,dp(5),0,dp(12))
            gravity = Gravity.CENTER
        }, matchWrap())
        val adminMode = actionButton("Admin dashboard · 4-digit PIN", Color.rgb(39,103,190), Color.WHITE)
        val userMode = actionButton("Family member · personal PIN", Color.rgb(225,239,255), Color.rgb(33,86,151))
        rolePanel.addView(adminMode, matchWrap())
        rolePanel.addView(userMode, topGapWrap(14))
        root.addView(rolePanel, matchWrap())
        adminMode.setOnClickListener { startActivity(Intent(this, AdminDashboardActivity::class.java)) }

        familySection = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL }
        val alreadyConnected = DeviceStore.get(this, "device_token") != null
        rolePanel.visibility = if (alreadyConnected) View.GONE else View.VISIBLE
        familySection.visibility = if (alreadyConnected) View.VISIBLE else View.GONE
        userMode.setOnClickListener { showFamilyScreen() }

        familySection.addView(TextView(this).apply {
            text = "‹  Back to role selection"
            textSize = 14f; setTextColor(Color.rgb(37, 99, 160)); gravity = Gravity.CENTER
            setPadding(dp(2), 0, dp(2), dp(14))
            setOnClickListener { showRoleChooser() }
        }, matchWrap())

        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(18), dp(20), dp(18), dp(18))
            background = rounded(Color.WHITE, 22)
        }
        familySection.addView(panel, matchWrap())
        panel.addView(TextView(this).apply {
            text = "Connect as family member"; textSize = 20f; setTextColor(Color.rgb(30, 55, 86))
            setTypeface(null, Typeface.BOLD); gravity = Gravity.CENTER
        }, matchWrap())
        panel.addView(TextView(this).apply {
            text = "Enter the personal 6-digit PIN set for you by the family administrator. This phone will show only your medicines and history."
            textSize = 14f; setTextColor(Color.rgb(100, 116, 139)); setPadding(0, dp(8), 0, dp(16))
            gravity = Gravity.CENTER
        }, matchWrap())
        codeInput = EditText(this).apply {
            hint = "•  •  •  •  •  •"; textSize = 25f; gravity = Gravity.CENTER
            letterSpacing = .25f; inputType = android.text.InputType.TYPE_CLASS_NUMBER
            filters = arrayOf(android.text.InputFilter.LengthFilter(6))
            setSingleLine(true); setTextColor(Color.rgb(35, 55, 85))
            background = rounded(Color.rgb(239, 245, 255), 14)
            setPadding(dp(12), dp(13), dp(12), dp(13))
        }
        panel.addView(codeInput, matchWrap())
        connectButton = actionButton("Connect family widget", Color.rgb(39, 103, 190), Color.WHITE)
        panel.addView(connectButton, matchWrap())
        connectButton.setOnClickListener { pairDevice() }
        status = TextView(this).apply {
            textSize = 14f; setTextColor(Color.rgb(71, 85, 105)); setPadding(dp(2), dp(16), dp(2), dp(8))
            gravity = Gravity.CENTER
        }
        panel.addView(status, matchWrap())
        val actions = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL
            setPadding(0, dp(16), 0, 0)
        }
        familySection.addView(actions, matchWrap())
        syncButton = actionButton("↻   Sync now", Color.rgb(225, 239, 255), Color.rgb(33, 86, 151))
        disconnectButton = actionButton("Disconnect this phone", Color.rgb(255, 235, 235), Color.rgb(170, 54, 54))
        actions.addView(syncButton, matchWrap())
        historyButton = actionButton("Medicine history", Color.rgb(235, 242, 252), Color.rgb(33, 86, 151))
        actions.addView(historyButton, matchWrap())
        actions.addView(disconnectButton, matchWrap())
        historyButton.setOnClickListener { loadMedicineHistory() }
        syncButton.setOnClickListener {
            if (DeviceStore.get(this, "device_token") == null) {
                showStatus("Connect this phone first.", false)
            } else {
                scheduleSync()
                showStatus("Sync requested. The result will appear here after it finishes.", true)
            }
        }
        disconnectButton.setOnClickListener {
            DeviceStore.clear(this)
            WorkManager.getInstance(this).cancelUniqueWork("medicine-manager-periodic-sync")
            WorkManager.getInstance(this).cancelAllWorkByTag("medicine-manager-sync")
            codeInput.setText("")
            refreshStatus()
            CoroutineScope(Dispatchers.Main).launch { MedicineWidget.updateAll(this@MainActivity) }
        }
        familySection.addView(TextView(this).apply {
            text = "FAMILY MEMBER MODE · READ-ONLY"
            textSize = 11f; letterSpacing = .1f; setTypeface(null, Typeface.BOLD)
            setTextColor(Color.rgb(37, 99, 160)); setPadding(0, dp(22), 0, dp(5))
            gravity = Gravity.CENTER
        }, matchWrap())
        familySection.addView(TextView(this).apply {
            text = "Add Medicine Manager from your phone’s home-screen widget list. It shows the latest successful family stock sync, even when the phone is offline. Medicine records can only be changed by the administrator."
            textSize = 13f; setTextColor(Color.rgb(100, 116, 139)); gravity = Gravity.CENTER
        }, matchWrap())
        root.addView(familySection, matchWrap())
        setContentView(page)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleRefillIntent(intent)
    }

    private fun handleRefillIntent(source: Intent?) {
        if (source?.getStringExtra("action") != "refill_request") return
        val medicineId = source.getStringExtra("medicine_id") ?: return
        val medicineName = source.getStringExtra("medicine_name") ?: "this medicine"
        source.removeExtra("action")
        val token = DeviceStore.get(this, "device_token")
        if (token.isNullOrBlank()) {
            AlertDialog.Builder(this).setTitle("Connect family phone")
                .setMessage("Connect this phone in Family user mode before sending a refill request.")
                .setPositiveButton("OK", null).show()
            return
        }
        AlertDialog.Builder(this)
            .setTitle("Request a refill?")
            .setMessage("Send a refill request for $medicineName to your family administrator?")
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Send request") { _, _ -> sendRefillRequest(medicineId, medicineName, token) }
            .show()
    }

    private fun sendRefillRequest(medicineId: String, medicineName: String, token: String) {
        CoroutineScope(Dispatchers.Main).launch {
            val result = withContext(Dispatchers.IO) {
                runCatching {
                    val connection = (URL("$API_BASE/api/device/refill-requests").openConnection() as HttpURLConnection).apply {
                        requestMethod = "POST"; connectTimeout = 15000; readTimeout = 20000
                        doOutput = true
                        setRequestProperty("Content-Type", "application/json")
                        setRequestProperty("Authorization", "Bearer $token")
                        setRequestProperty("Accept", "application/json")
                    }
                    connection.outputStream.use { it.write(JSONObject().put("medicine_id", medicineId).toString().toByteArray()) }
                    val responseCode = connection.responseCode
                    val stream = if (responseCode in 200..299) connection.inputStream else connection.errorStream
                    val body = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
                    connection.disconnect()
                    val json = JSONObject(body)
                    if (responseCode !in 200..299) throw IllegalStateException(json.optString("error", "Could not send request."))
                    json.optBoolean("already_pending")
                }
            }
            result.onSuccess { alreadyPending ->
                AlertDialog.Builder(this@MainActivity)
                    .setTitle(if (alreadyPending) "Request already sent" else "Request sent")
                    .setMessage(if (alreadyPending) "A refill request for $medicineName is already waiting for your administrator." else "Your administrator has received your refill request for $medicineName.")
                    .setPositiveButton("OK", null).show()
            }.onFailure { error ->
                AlertDialog.Builder(this@MainActivity).setTitle("Could not send request")
                    .setMessage(error.message ?: "Please try again after syncing.")
                    .setPositiveButton("OK", null).show()
            }
        }
    }

    private fun loadMedicineHistory() {
        val token = DeviceStore.get(this, "device_token") ?: return
        CoroutineScope(Dispatchers.Main).launch {
            val result = withContext(Dispatchers.IO) {
                runCatching {
                    val connection = (URL("$API_BASE/api/device/history").openConnection() as HttpURLConnection).apply {
                        requestMethod = "GET"; connectTimeout = 15000; readTimeout = 20000
                        setRequestProperty("Authorization", "Bearer $token")
                        setRequestProperty("Accept", "application/json")
                    }
                    val code = connection.responseCode
                    val stream = if (code in 200..299) connection.inputStream else connection.errorStream
                    val body = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
                    connection.disconnect()
                    val json = JSONObject(body)
                    if (code !in 200..299) throw IllegalStateException(json.optString("error","Could not load history."))
                    val rows = json.optJSONArray("history")
                    if (rows == null || rows.length() == 0) "No scheduled doses have been recorded yet."
                    else (0 until rows.length()).joinToString("\\n") { i ->
                        val row = rows.getJSONObject(i)
                        "${row.optString("scheduled_date")} ${row.optString("scheduled_time")} · ${row.optString("medicine_name")} · ${row.optString("tablets_deducted")} tablet(s) deducted · ${row.optString("status").replace('_',' ')}"
                    }
                }
            }
            result.onSuccess { message ->
                AlertDialog.Builder(this@MainActivity).setTitle("Your medicine history")
                    .setMessage(message).setPositiveButton("OK", null).show()
            }.onFailure { error ->
                AlertDialog.Builder(this@MainActivity).setTitle("History unavailable")
                    .setMessage(error.message ?: "Please sync and try again.").setPositiveButton("OK",null).show()
            }
        }
    }

    private fun pairDevice() {
        val pin = codeInput.text.toString()
        if (!Regex("^\\d{6}$").matches(pin)) {
            showStatus("Please enter all 6 digits.", false)
            return
        }
        connectButton.isEnabled = false
        showStatus("Securely connecting to your family…", true)
        CoroutineScope(Dispatchers.Main).launch {
            val result = withContext(Dispatchers.IO) {
                runCatching {
                    val connection = (URL("$API_BASE/api/device/pair").openConnection() as HttpURLConnection).apply {
                        requestMethod = "POST"; connectTimeout = 15000; readTimeout = 20000
                        doOutput = true
                        setRequestProperty("Content-Type", "application/json")
                        setRequestProperty("Accept", "application/json")
                    }
                    connection.outputStream.use { it.write(JSONObject().put("pin", pin).put("label", "Android phone").toString().toByteArray()) }
                    val responseCode = connection.responseCode
                    val stream = if (responseCode in 200..299) connection.inputStream else connection.errorStream
                    val body = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
                    connection.disconnect()
                    val json = JSONObject(body)
                    if (responseCode !in 200..299) throw IllegalStateException(json.optString("error", "Could not connect."))
                    json.getString("token") to json.optJSONObject("person")?.optString("display_name").orEmpty()
                }
            }
            connectButton.isEnabled = true
            result.onSuccess { (token, memberName) ->
                DeviceStore.put(this@MainActivity, "device_token", token)
                DeviceStore.put(this@MainActivity, "member_name", memberName)
                codeInput.setText("")
                refreshStatus()
                scheduleSync()
                showStatus("Connected securely as " + memberName.ifBlank { "family member" } + ". Your personal widget is syncing now.", true)
                hideKeyboard()
            }.onFailure { showStatus(it.message ?: "Connection failed. Check the code and try again.", false) }
        }
    }


    private fun checkForAppUpdate() {
        CoroutineScope(Dispatchers.Main).launch {
            val update = withContext(Dispatchers.IO) {
                runCatching {
                    val connection = (URL("https://api.github.com/repos/vinay3301/MEDICINE_MANAGER/releases/latest").openConnection() as HttpURLConnection).apply {
                        connectTimeout = 8000
                        readTimeout = 8000
                        setRequestProperty("Accept", "application/vnd.github+json")
                        setRequestProperty("User-Agent", "MedicineManager-Android")
                    }
                    val code = connection.responseCode
                    if (code !in 200..299) throw IllegalStateException("Update check unavailable")
                    val json = JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
                    connection.disconnect()
                    val tag = json.optString("tag_name")
                    val match = Regex("^android-v(\\d+)$").matchEntire(tag) ?: return@runCatching null
                    val latestCode = match.groupValues[1].toLong()
                    val currentCode = if (Build.VERSION.SDK_INT >= 28) packageManager.getPackageInfo(packageName, 0).longVersionCode else packageManager.getPackageInfo(packageName, 0).versionCode.toLong()
                    if (latestCode <= currentCode) return@runCatching null
                    val assets = json.optJSONArray("assets") ?: return@runCatching null
                    for (i in 0 until assets.length()) {
                        val asset = assets.optJSONObject(i) ?: continue
                        if (asset.optString("name") == "app-release.apk" || asset.optString("name") == "medicine-manager-release.apk") return@runCatching asset.optString("browser_download_url")
                    }
                    null
                }.getOrNull()
            }
            if (!update.isNullOrBlank() && !isFinishing) {
                AlertDialog.Builder(this@MainActivity)
                    .setTitle("Update available")
                    .setMessage("A newer version of Medicine Manager is ready. Open the secure download page to install it. Android will ask you to confirm installation.")
                    .setPositiveButton("Update now") { _, _ ->
                        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(update)))
                    }
                    .setNegativeButton("Later", null)
                    .show()
            }
        }
    }

    override fun onResume() {
        super.onResume()
        refreshStatus()
    }

    private fun refreshStatus() {
        val connected = DeviceStore.get(this, "device_token") != null
        status.text = if (connected) {
            val last = DeviceStore.get(this, "last_sync")
            val outcome = DeviceStore.get(this, "sync_status") ?: "Sync queued"
            "$outcome\nLast successful sync: ${last ?: "Not yet synced"}"
        } else "Not connected yet. Enter the personal PIN provided by your administrator."
        connectButton.text = if (connected) "This phone is connected" else "Connect family widget"
        connectButton.isEnabled = !connected
        codeInput.isEnabled = !connected
        syncButton.isEnabled = connected
        disconnectButton.isEnabled = connected
        historyButton.isEnabled = connected
    }

    private fun showStatus(message: String, success: Boolean) {
        status.text = message
        status.setTextColor(if (success) Color.rgb(24, 121, 78) else Color.rgb(180, 45, 45))
    }

    private fun scheduleSync() {
        val constraints = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
        val once = OneTimeWorkRequestBuilder<MedicineSyncWorker>().setConstraints(constraints).addTag("medicine-manager-sync").build()
        val periodic = PeriodicWorkRequestBuilder<MedicineSyncWorker>(6, TimeUnit.HOURS).setConstraints(constraints).addTag("medicine-manager-sync").build()
        WorkManager.getInstance(this).enqueue(once)
        WorkManager.getInstance(this).enqueueUniquePeriodicWork("medicine-manager-periodic-sync", ExistingPeriodicWorkPolicy.UPDATE, periodic)
    }

    private fun showFamilyScreen() {
        rolePanel.visibility = View.GONE
        familySection.visibility = View.VISIBLE
    }

    private fun showRoleChooser() {
        familySection.visibility = View.GONE
        rolePanel.visibility = View.VISIBLE
    }

    private fun hideKeyboard() {
        (getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(codeInput.windowToken, 0)
    }

    private fun actionButton(label: String, backgroundColor: Int, textColor: Int) = Button(this).apply {
        text = label; textSize = 15f; isAllCaps = false; setTextColor(textColor)
        background = rounded(backgroundColor, 14); setPadding(dp(10), dp(8), dp(10), dp(8))
        val params = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52))
        params.bottomMargin = dp(10); layoutParams = params
    }

    private fun rounded(color: Int, radius: Int) = GradientDrawable().apply {
        setColor(color); cornerRadius = dp(radius).toFloat()
    }

    private fun matchWrap() = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
    private fun topGapWrap(topMarginDp: Int) = matchWrap().apply { topMargin = dp(topMarginDp) }
    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()
}
