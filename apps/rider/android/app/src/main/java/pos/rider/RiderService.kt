package pos.rider

import android.annotation.SuppressLint
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.ServiceCompat

/**
 * 12r RA-3: the foreground service. Android glue only: [RiderLoop] decides, [Rider] runs it on its worker thread. Always
 * type `specialUse`; `location` is added only while [Tracker] says so (GT-2).
 */
class RiderService : Service() {
    companion object {
        private const val EXTRA_REASON = "reason"

        @Volatile var running = false
            private set

        /** GT-2 ([LocationRestart]): only with the app on screen. Its end stops the GPS, its start asks for it again. */
        fun restart(ctx: Context) {
            ctx.stopService(Intent(ctx, RiderService::class.java))
            start(ctx, "location")
        }

        fun start(ctx: Context, reason: String) {
            val i = Intent(ctx, RiderService::class.java).putExtra(EXTRA_REASON, reason)
            try {
                if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
            } catch (e: Exception) { // e.g. a start from the background is refused (31+): the watchdog tries again
                RiderLog.error("service_start_refused", e)
            }
        }
    }

    private lateinit var rider: Rider
    @Volatile private var lastStart = 0
    private var onWifi: Boolean? = null
    /** The service has the type `location` now. */
    @Volatile private var located = false
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        rider = Rider.of(this)
        rider.notifier.createChannels()
        running = true
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        lastStart = startId
        val foreground = goForeground() // always first: Android ends an app that promised it and did not
        RiderLog.ev("service_start", mapOf("reason" to (intent?.getStringExtra(EXTRA_REASON) ?: "sticky_restart"), "foreground" to foreground))
        if (!foreground || !rider.wanted()) {
            stopSelf(startId)
            return START_NOT_STICKY
        }
        Watchdog.schedule(this)
        rider.onTick = ::onTick
        rider.onLocated = ::onLocated
        rider.wake()
        return START_STICKY
    }

    /** Swiped away: some brands kill the process with it. */
    override fun onTaskRemoved(rootIntent: Intent?) {
        if (rider.wanted()) Watchdog.schedule(this, Spec.TASK_REMOVED_WATCHDOG_MS)
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        running = false
        rider.onTick = null
        rider.onLocated = null
        rider.gpsStopped()
        locks(false)
        RiderLog.ev("service_destroyed")
        super.onDestroy()
    }

    /** On the worker, after each round. */
    private fun onTick(tick: Tick) {
        if (!running) return
        if (!tick.running) {
            if (stopSelfResult(lastStart)) Watchdog.cancel(this) // false: a new start (a sign-in) is on its way
            return
        }
        locks(tick.locks)
        if (tick.onWifi != onWifi) {
            onWifi = tick.onWifi
            rider.notifier.updateStatus(tick.onWifi, located)
        }
    }

    /** On the worker. false = Android did not allow it; the service goes on without. */
    private fun onLocated(on: Boolean): Boolean {
        if (!running) return !on
        if (on == located) return true
        located = on
        if (goForeground()) return true
        located = false
        goForeground()
        return false
    }

    private fun goForeground(): Boolean = try {
        val special = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
        val location = if (located && Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0
        ServiceCompat.startForeground(this, Notifier.STATUS_ID, rider.notifier.status(onWifi == true, located), special or location)
        true
    } catch (e: Exception) {
        RiderLog.error("start_foreground_failed", e)
        false
    }

    /** RA-3: held only while signed in on the hub's Wi-Fi, or while a trip is open ([Tick.locks]). */
    @SuppressLint("WakelockTimeout")
    @Synchronized
    private fun locks(hold: Boolean) {
        try {
            if (!hold || !running) {
                wakeLock?.release(); wakeLock = null
                wifiLock?.release(); wifiLock = null
                return
            }
            if (wakeLock?.isHeld != true) {
                wakeLock = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "rider:loop")
                    .apply { setReferenceCounted(false); acquire() }
            }
            // as 05b M-5: from Android 14 this mode has no effect with the screen off, so no Wi-Fi lock there
            if (Build.VERSION.SDK_INT < 34 && wifiLock?.isHeld != true) {
                @Suppress("DEPRECATION")
                wifiLock = applicationContext.getSystemService(WifiManager::class.java).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "rider:loop")
                    .apply { setReferenceCounted(false); acquire() }
            }
        } catch (e: Exception) {
            RiderLog.error("locks_failed", e)
        }
    }
}
