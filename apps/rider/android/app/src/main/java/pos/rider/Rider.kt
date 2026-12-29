package pos.rider

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.SystemClock
import android.provider.Settings
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit

/** The phone's clocks (RC-2): the running clock, how often it has booted, the wall clock. */
class AndroidPhone(private val app: Context) : Phone {
    override fun elapsed() = SystemClock.elapsedRealtime()
    override fun bootId() = Settings.Global.getInt(app.contentResolver, Settings.Global.BOOT_COUNT, 0)
    override fun wall() = System.currentTimeMillis()
}

/** 12r RA-5: the current Wi-Fi network, also one without internet, and a new number for every connection. */
class WifiNet(app: Context, private val changed: () -> Unit) {
    private class Connection(val network: Network, val number: Long)
    @Volatile private var current: Connection? = null
    private var count = 0L

    val network: Network? get() = current?.network
    val connection: Long? get() = current?.number

    private val callback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            current = Connection(network, ++count)
            changed()
        }

        override fun onLost(network: Network) {
            if (current?.network != network) return
            current = null
            changed()
        }
    }

    init {
        // neither INTERNET nor VALIDATED is asked for: the staff Wi-Fi may have none (M2)
        val wifi = NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build()
        try {
            app.getSystemService(ConnectivityManager::class.java).registerNetworkCallback(wifi, callback)
        } catch (e: Exception) {
            RiderLog.error("network_callback_failed", e)
        }
    }
}

/**
 * The one set of parts of this process, used by the service, the receivers and the screens' plugin. The loop, sign-in
 * and sign-out share one worker thread; a tap is written by its caller ([taps]), then [wake].
 */
class Rider private constructor(app: Context) {
    companion object {
        @Volatile private var instance: Rider? = null

        fun of(ctx: Context): Rider = instance ?: synchronized(this) {
            instance ?: ctx.applicationContext.let { RiderLog.init(it.filesDir); Rider(it) }.also { instance = it }
        }
    }

    val store: Store = SqliteStore(app)
    val vault = Vault(PrefsSecrets(app))
    val notifier = Notifier(app)
    private val phone = AndroidPhone(app)
    val taps = Taps(store, phone) { Ulid.next(phone.wall()) }
    private val worker = ScheduledThreadPoolExecutor(1) { r -> Thread(r, "rider").apply { isDaemon = true } }
    private val wifi = WifiNet(app, ::wake)
    private val loop = RiderLoop(store, vault, phone, HubHttp({ vault.pairing?.origin }, { wifi.network }, phone), { wifi.connection }, notifier, RiderLog::ev)
    private var next: ScheduledFuture<*>? = null

    /** The running service; without one no round is made. */
    @Volatile var onTick: ((Tick) -> Unit)? = null

    fun wanted(): Boolean = loop.wanted()

    /** A round now: a tap was saved, the network changed, the watchdog fired. */
    fun wake() = worker.execute(::round)

    /** The caller starts the service after [SignIn.Done]. [done] runs on the worker. */
    fun signIn(staffId: String, pin: String, takeover: Boolean, done: (SignIn) -> Unit) = worker.execute { done(loop.signIn(staffId, pin, takeover)) }

    fun signOut(done: (SignOut) -> Unit) = worker.execute { done(loop.signOut()); round() }

    private fun round() {
        val service = onTick ?: return
        next?.cancel(false)
        val tick = try {
            loop.tick()
        } catch (e: Exception) { // e.g. a full disk: the taps are on it, so try again
            RiderLog.error("round_failed", e)
            null
        }
        if (tick?.running != false) next = worker.schedule(::round, tick?.nextMs ?: RiderLoop.ELSEWHERE_MS, TimeUnit.MILLISECONDS)
        if (tick != null) service(tick)
    }
}
