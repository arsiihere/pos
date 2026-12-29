package pos.rider

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/** For the developer, so in English: the last [CrashLog] report, to screenshot or copy. Opened by a long press on the version. */
class CrashActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val report = CrashLog.last(this)
        val text = TextView(this)
        text.text = report ?: "No crash report."
        text.setTextColor(Color.BLACK)
        text.textSize = 12f
        text.typeface = Typeface.MONOSPACE
        text.setTextIsSelectable(true)
        text.setPadding(24, 24, 24, 24)
        val copy = button("Copy") { getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("crash", report ?: "")) }
        val clear = button("Clear") { CrashLog.clear(this); finish() }
        val close = button("Close") { finish() }
        val buttons = LinearLayout(this)
        listOf(copy, clear, close).forEach(buttons::addView)
        val scroll = ScrollView(this)
        scroll.addView(text)
        val root = LinearLayout(this)
        root.orientation = LinearLayout.VERTICAL
        root.setBackgroundColor(Color.WHITE)
        root.fitsSystemWindows = true
        root.addView(buttons)
        root.addView(scroll)
        setContentView(root)
    }

    private fun button(label: String, press: () -> Unit) = Button(this).also { b ->
        b.text = label
        b.setOnClickListener { press() }
    }
}
