package pos.rider

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.SystemClock
import android.provider.Settings
import org.json.JSONObject
import java.io.File
import java.util.concurrent.CopyOnWriteArraySet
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
class WifiNet(private val app: Context, private val changed: () -> Unit) {
    private class Connection(val network: Network, val number: Long)
    @Volatile private var current: Connection? = null
    private var count = 0L

    val connection: Long? get() = current?.number

    /** RA-7: the network of that very connection, null when the phone has moved on. */
    fun network(connection: Long): Network? = current?.takeIf { it.number == connection }?.network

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

    /** The last step of [Rider]'s construction: Android may answer at once, on another thread. */
    fun listen() {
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
 * The one set of parts of this process, used by the service, the receivers and the screens' plugin. The loop, sign-in,
 * sign-out and pairing share one worker thread; a tap is written by its caller ([taps]), then [wake].
 */
class Rider private constructor(private val app: Context) {
    companion object {
        @Volatile private var instance: Rider? = null

        fun of(ctx: Context): Rider = instance ?: synchronized(this) {
            instance ?: ctx.applicationContext.let { CrashLog.install(it); RiderLog.init(it.filesDir); Rider(it) }.also { instance = it }
        }
    }

    val store: Store = SqliteStore(app)
    val vault = Vault(PrefsSecrets(app))
    val notifier = Notifier(app) { store.get(Prefs.LANGUAGE) }
    private val phone = AndroidPhone(app)
    val taps = Taps(store, phone) { Ulid.next(phone.wall()) }
    val photos = Photos(store, File(app.filesDir, "photos"), phone, { Ulid.next(phone.wall()) }, JpegShrink)
    private val worker = thread("rider")
    private val pictures = thread("rider-photo")
    private val wifi: WifiNet = WifiNet(app) { wake(); refreshPeople() }
    private val hub = HubHttp({ vault.pairing?.origin }, { wifi.network(it) }, phone)

    val updates = UpdateClient(
        BuildConfig.VERSION_CODE.toLong(), File(app.noBackupFilesDir, "apk"), updateIo(app), phone::elapsed, store::stopsOut, thread("rider-update"),
        { notifier.update(it); changed() }, RiderLog::ev,
    )
    private val tracker = Tracker(store, phone, { Ulid.next(phone.wall()) }, store::hubTime)
    private val gps = GpsDevice(app, phone) { fix, at -> work { restart.onFix(); if (tracker.onFix(fix, at)) gpsStep() } }
    private val restart = LocationRestart(BuildConfig.LOCATION_RESTART)
    @Volatile private var onScreen = false
    private var waitSaid = false
    private val loop = RiderLoop(store, vault, phone, hub, { wifi.connection }, notifier, updates::tick, RelayPath(phone, { Ulid.next(phone.wall()) }, RelayHttp(app)), tracker, photos, RiderLog::ev)
    private val pairing = PairFlow(vault, store, { origin -> HubHttp({ origin }, { wifi.network(it) }, phone) }, { wifi.connection }, RiderLog::ev)
    private var next: ScheduledFuture<*>? = null
    private var nextPoll: ScheduledFuture<*>? = null

    /** The running service; without one no round is made. */
    @Volatile var onTick: ((Tick) -> Unit)? = null

    /** The running service takes or drops the type `location`; false = Android refused. */
    @Volatile var onLocated: ((Boolean) -> Boolean)? = null

    /** The screens, while they are open: called on any thread after a change. */
    val screens = CopyOnWriteArraySet<() -> Unit>()

    init {
        wifi.listen()
    }

    fun wanted(): Boolean = loop.wanted()

    /** §8.2 `state()`. From the store, so the app opens to the trip while a call is still running. */
    fun state(): JSONObject = RiderState.of(
        store, vault, phone, if (loop.onWifi()) "wifi" else if (loop.onRelay()) "relay" else "none", pairing.error, RiderState.Version(BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE, updates.state), PhoneSettings.read(app), tracker.recording,
    )

    val trackingOn: Boolean get() = store.get(Tracker.ON) == "1"

    fun changed() = screens.forEach { it() }

    /** A round now: a tap was saved, the network changed, the watchdog fired. */
    fun wake() = work { round() }

    fun signIn(staffId: String, pin: String, takeover: Boolean, done: (SignIn) -> Unit) = work {
        val r = loop.signIn(staffId, pin, takeover)
        if (r == SignIn.Done) RiderService.start(app, "sign_in")
        done(r)
        changed()
    }

    fun signOut(done: (SignOut) -> Unit) = work {
        done(loop.signOut())
        changed()
        round()
    }

    /** null = done, else the reason ([PairFlow]). */
    fun setHub(address: String?, done: (String?) -> Unit) = work { done(pairing.setHub(address)); changed() }

    fun pair(deviceName: String, done: (String?) -> Unit) = work { done(pairing.start(deviceName)); changed(); pollPairing() }

    /** The screens were opened: a code that still waits is asked for again, and the PIN screen gets its names. */
    fun opened() {
        picture { photos.recover() }
        work { if (vault.pending != null) pollPairing() }
        refreshPeople()
    }

    fun setLanguage(language: String) {
        store.tx { store.set(Prefs.LANGUAGE, language) }
        notifier.createChannels()
        if (RiderService.running) notifier.updateStatus(loop.onWifi(), tracker.recording)
        changed()
    }

    private fun refreshPeople() = work {
        if (screens.isNotEmpty() && vault.pairing != null && vault.session?.token == null && loop.readPeople()) changed()
    }

    private fun pollPairing() {
        nextPoll?.cancel(false)
        if (pairing.poll()) {
            nextPoll = worker.schedule({ work { pollPairing() } }, PairFlow.POLL_MS, TimeUnit.MILLISECONDS)
            return
        }
        changed()
        refreshPeople()
    }

    private fun round() {
        val service = onTick ?: return
        next?.cancel(false)
        val tick = try {
            loop.tick()
        } catch (e: Exception) { // e.g. a full disk: the taps are on it, so try again
            RiderLog.error("round_failed", e)
            null
        }
        if (tick?.running != false) next = worker.schedule(::wake, tick?.nextMs ?: RiderLoop.ELSEWHERE_MS, TimeUnit.MILLISECONDS)
        gpsStep()
        if (tick != null) service(tick)
        changed()
    }

    /** GT-2: the app came to the screen or left it, or a permission changed. */
    fun screen(on: Boolean) = work {
        onScreen = on
        restart.screen(on)
        gpsStep()
        changed()
    }

    /** GT-7: "I understand". */
    fun understoodLocation() = work {
        store.tx { store.set(Prefs.LOCATION_TOLD, "1") }
        gpsStep()
        changed()
    }

    /** After [taps]: one extra point at every tap (GT-3); then a round. */
    fun tapped(commandId: String) = work {
        tracker.onTap(commandId)
        gpsStep()
        round()
    }

    /** On a thread of its own: a picture must not hold up the taps, nor they the screens. */
    fun picture(block: () -> Unit) = pictures.execute {
        try {
            block()
        } catch (e: Exception) {
            RiderLog.error("picture_failed", e)
        }
        changed()
    }

    /** DP-15. */
    fun understoodRules() {
        vault.session?.let { Rules.understood(store, it.staffId) }
        changed()
    }

    fun untapped(commandId: String) = work {
        photos.sweep()
        tracker.onUndo(commandId)
        gpsStep()
    }

    /** The service ended, and its location with it. */
    fun gpsStopped() = work {
        gps.set(null)
        tracker.notStarted()
    }

    /** §3.10, on the worker. Without the service nothing records. */
    private fun gpsStep() {
        val located = onLocated ?: return
        val g = tracker.step(vault.session?.staffId, loop.onWifi(), gps.env(onScreen))
        val got = g is Gps.On && located(true)
        if (restart.due(g is Gps.On, !got, phone.elapsed())) {
            RiderLog.ev("location_restart")
            RiderService.restart(app)
            return
        }
        if (g is Gps.On && got) {
            gps.set(g.everyMs)
        } else {
            if (g is Gps.On) tracker.notStarted()
            gps.set(null)
            located(false)
        }
        if ((g == Gps.Wait) != waitSaid) {
            waitSaid = g == Gps.Wait
            notifier.openForLocation(waitSaid)
        }
    }

    /** On the worker thread; nothing thrown there may end it silently. */
    private fun work(block: () -> Unit) = worker.execute {
        try {
            block()
        } catch (e: Exception) {
            RiderLog.error("work_failed", e)
        }
    }

    private fun thread(name: String) = ScheduledThreadPoolExecutor(1) { r -> Thread(r, name).apply { isDaemon = true } }

    private fun updateIo(app: Context) = object : UpdateIo {
        override fun latest(connection: Long): Latest = vault.pairing?.let { Latest.of(hub.call(HubRequests.latestApk(it), connection)) } ?: Latest.Failed
        override fun download(release: Release, dest: File, connection: Long) = vault.pairing?.let { hub.download(HubRequests.apk(it, release.versionCode), connection, dest) } ?: false
        override fun install(apk: File) = ApkInstaller.install(app, apk)
    }
}
