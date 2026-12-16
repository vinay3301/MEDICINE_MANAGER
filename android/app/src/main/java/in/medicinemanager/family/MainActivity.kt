package in.medicinemanager.family

import android.app.Activity
import android.os.Bundle
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.TextView

/** Initial launcher shell; account sign-in and sync are implemented in the next phase. */
class MainActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(32, 32, 32, 32)
        }
        content.addView(TextView(this).apply {
            text = "Medicine Manager"
            textSize = 24f
            gravity = Gravity.CENTER
        })
        content.addView(TextView(this).apply {
            text = "Family medicine stock and refill reminders"
            textSize = 15f
            gravity = Gravity.CENTER
            setPadding(0, 16, 0, 0)
        })
        setContentView(content)
    }
}
