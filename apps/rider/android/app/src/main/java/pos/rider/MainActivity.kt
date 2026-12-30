package pos.rider

import android.os.Bundle
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import com.getcapacitor.BridgeActivity
import com.getcapacitor.WebViewListener

/** 12r RA-1: the bundled screens. They only show state and send taps; the service owns the rest (RA-2). */
class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        CrashLog.install(this) // before anything that can fail
        registerPlugin(RiderNativePlugin::class.java) // before the bridge is made
        super.onCreate(savedInstanceState)
        onBackPressedDispatcher.addCallback(this, back)
    }

    /** RT-4 (QA R-63): the page goes one page back, or says that it is the first one: then the app steps aside, as it is. */
    private val back = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
            val page = bridge?.webView
            if (page == null) moveTaskToBack(true)
            else page.evaluateJavascript("window.riderBack ? window.riderBack() : false") { if (it != "true") moveTaskToBack(true) }
        }
    }

    override fun load() {
        super.load()
        bridge?.addWebViewListener(object : WebViewListener() {
            /** The page's own process died. Unanswered, Android would end this one too, and the service with it. */
            override fun onRenderProcessGone(webView: WebView, detail: RenderProcessGoneDetail): Boolean {
                webView.post { if (!isFinishing && !isDestroyed) recreate() }
                return true
            }
        })
    }

    /** Android may have refused the last start from the background; with the app on screen it is allowed. */
    override fun onStart() {
        super.onStart()
        Rider.of(this).screen(true)
        if (!RiderService.running && Rider.of(this).wanted()) RiderService.start(this, "app_opened")
    }

    override fun onStop() {
        Rider.of(this).screen(false)
        super.onStop()
    }
}
