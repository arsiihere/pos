package pos.rider

import java.io.File
import java.security.MessageDigest
import java.util.concurrent.Executor

/** One row of `GET /app/android/latest`. */
data class Release(val versionName: String, val versionCode: Long, val sha256: String)

/** [wire] = the word the screens get. */
enum class UpdateState(val wire: String) { NONE("none"), DOWNLOADING("downloading"), READY("ready"), INSTALLING("installing") }

sealed class Latest {
    data class Found(val release: Release) : Latest()
    /** 404 `ROUTE_NOT_FOUND`: the hub has no release. */
    data object None : Latest()
    data object Failed : Latest()

    companion object {
        fun of(a: HubAnswer): Latest {
            if (a.status == 404 && a.code == "ROUTE_NOT_FOUND") return None
            return try {
                val d = a.data!!
                Found(Release(d.getString("version_name"), d.getLong("version_code"), d.getString("sha256")))
            } catch (_: Exception) {
                Failed
            }
        }
    }
}

interface UpdateIo {
    fun latest(connection: Long): Latest
    /** false on any failure. */
    fun download(release: Release, dest: File, connection: Long): Boolean
    /** Android asks the rider; its answer comes back through [UpdateClient.ended], or the new app starts. */
    fun install(apk: File)
}

/**
 * 12r §7 Update, after 05b M-15: looked for after each reconnect and hourly, `sha256` checked, installed only while no
 * trip is open. These phones are not managed: the rider taps "install" and Android asks him each time. Its own thread
 * [exec], so that a download never holds up a trip.
 */
class UpdateClient(
    private val currentCode: Long,
    private val dir: File,
    private val io: UpdateIo,
    private val elapsed: () -> Long,
    private val stopsOut: () -> Boolean,
    private val exec: Executor,
    private val onChange: (UpdateState) -> Unit,
    private val log: (String, Map<String, Any?>) -> Unit,
) {
    private companion object {
        const val CHECK_MS = 3_600_000L
    }

    @Volatile private var now = UpdateState.NONE
    @Volatile private var ready: Release? = null
    private var checkedOn: Long? = null
    private var checkedAt = 0L

    /** What the screens may offer: nothing while a trip is open. */
    val state: UpdateState get() = if (stopsOut()) UpdateState.NONE else now

    init {
        exec.execute { dir.listFiles()?.forEach { f -> if ((f.name.removeSuffix(".apk").toLongOrNull() ?: 0) <= currentCode) f.delete() } }
    }

    /** From the loop, each round on the hub's Wi-Fi with no stop out. */
    fun tick(connection: Long) = exec.execute {
        if (stopsOut() || now == UpdateState.INSTALLING) return@execute
        if (checkedOn == connection && elapsed() - checkedAt < CHECK_MS) return@execute
        checkedOn = connection
        checkedAt = elapsed()
        check(connection)
    }

    /** The rider's tap. false = nothing to install now. */
    fun install(): Boolean {
        val r = ready
        if (r == null || state != UpdateState.READY) return false
        set(UpdateState.INSTALLING)
        exec.execute {
            try {
                io.install(file(r))
            } catch (e: Exception) {
                log("update_install_failed", mapOf("error" to e.javaClass.name))
                ended()
            }
        }
        return true
    }

    /** Android's prompt was refused or the install failed: it can be tried again. */
    fun ended() = set(if (ready != null) UpdateState.READY else UpdateState.NONE)

    private fun check(connection: Long) {
        when (val l = io.latest(connection)) {
            Latest.Failed -> log("update_check", mapOf("code" to "FAILED"))
            Latest.None -> drop()
            is Latest.Found -> {
                val r = l.release
                log("update_check", mapOf("latest" to r.versionCode, "current" to currentCode))
                if (r.versionCode <= currentCode) return drop()
                if (ready == r) return
                ready = null
                set(UpdateState.DOWNLOADING)
                if (!fetch(r, connection)) return set(UpdateState.NONE)
                ready = r
                set(UpdateState.READY)
            }
        }
    }

    private fun fetch(r: Release, connection: Long): Boolean {
        val f = file(r)
        return try {
            dir.mkdirs()
            dir.listFiles()?.forEach { if (it != f) it.delete() }
            (f.exists() && fits(r, f)) || (io.download(r, f, connection) && fits(r, f)).also { ok -> if (!ok) f.delete() }
        } catch (e: Exception) {
            log("update_download_failed", mapOf("error" to e.javaClass.name))
            f.delete()
            false
        }
    }

    private fun fits(r: Release, f: File): Boolean {
        val md = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { input ->
            val buf = ByteArray(64 * 1024)
            while (true) { val n = input.read(buf); if (n < 0) break; md.update(buf, 0, n) }
        }
        return md.digest().joinToString("") { "%02x".format(it) }.equals(r.sha256, ignoreCase = true)
    }

    private fun drop() {
        ready = null
        dir.listFiles()?.forEach { it.delete() }
        set(UpdateState.NONE)
    }

    private fun file(r: Release) = File(dir, "${r.versionCode}.apk")

    private fun set(s: UpdateState) {
        if (s == now) return
        now = s
        onChange(s)
    }
}
