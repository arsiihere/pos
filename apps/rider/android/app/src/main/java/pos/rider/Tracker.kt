package pos.rider

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.roundToInt

/** One position from the phone's own GPS (GT-3). */
data class Fix(val lat: Double, val lng: Double, val accuracyM: Float, val speed: Float?, val mock: Boolean)

/** A point, or with [reason] the gap [at] – [to] (GT-4). Its times become the hub's only when it goes into a chunk. */
data class TrackRow(val seq: Long, val tripId: String, val staffId: String, val at: Stamp, val to: Stamp?, val fix: Fix?, val tap: String?, val reason: String?)

/** GT-5: made once, with its times and its id, before the first try; the hub stores an id once. [body] = one entry of `chunks`. */
data class Chunk(val chunkId: String, val body: String, val madeAt: Long)

/** What the phone allows now. [location] = "While using the app" for the exact position; [saver] = Battery Saver with the screen off. */
data class GpsEnv(val onScreen: Boolean, val location: Boolean, val switchedOn: Boolean, val saver: Boolean)

/** What the service does about the GPS after a step. */
sealed class Gps {
    data object Off : Gps()
    /** GT-2: wanted, but Android lets it start only on screen: "Open the app to keep location on". */
    data object Wait : Gps()
    data class On(val everyMs: Long) : Gps()
}

/**
 * 12r §3.10 GT-1 – GT-8, the pure part: when the road is recorded, and the honest gaps. Runs on the worker thread.
 * Nothing at all while the branch has it off, or before the rider was told once (GT-7).
 */
class Tracker(private val store: Store, private val phone: Phone, private val newId: () -> String, private val hubNow: (Stamp) -> Long) {
    companion object {
        const val MOVING_MS = 15_000L
        const val STILL_MS = 60_000L
        /** A shorter silence is no gap: the screens draw no line over a longer one (GT-4). */
        const val GAP_MS = 120_000L
        /** QA R-83: a silence that lasts is told to the hub this often, so that the board says why. */
        const val REPORT_MS = 60_000L
        const val CHUNK_MAX = 100
        const val SEND_MS = 30_000L
        private const val MOVED_M = 30.0
        private const val HOUR = 3_600_000L
        private const val LONGEST_MS = 4 * HOUR
        private const val KEPT_MS = 7 * 24 * HOUR
        /** The branch setting, from `my-trips.tracking` (GT-8). */
        const val ON = "tracking"
        private const val NOW = "tracking_now"
        private const val TOLD = "tracking_told"
        const val LOCATION_OFF = "location_off"
        const val BATTERY_SAVER = "battery_saver"
        const val APP_CLOSED = "app_closed"
        const val NO_GPS = "no_gps"
    }

    /** The trip being recorded, and since when nothing came. In the store, so that a killed app is a gap and not a line. */
    private data class Now(val tripId: String, val staffId: String, val last: Stamp, val reason: String?, val doneAt: Long?)

    private var running = false
    private var recent = ArrayList<Pair<Stamp, Fix>>()
    private var tapWaiting: String? = null
    /** Nothing recorded by this process yet: a silence before it was the app being closed. */
    private var fresh = true

    val recording: Boolean get() = running

    /** Android refused the service's location type after all: it is not running, and the next opening tries again. */
    fun notStarted() {
        running = false
    }

    fun setOn(on: Boolean) {
        if ((store.get(ON) == "1") == on) return
        store.tx { store.set(ON, if (on) "1" else null) }
        if (!on) forget()
    }

    /** `RIDER_TRACKING_OFF`, or the setting went off: nothing is recorded and nothing is kept (§6.9). */
    fun off() {
        store.tx { store.set(ON, null) }
        forget()
    }

    private fun forget() {
        store.tx {
            store.removeTrack(store.track().map { it.seq })
            store.chunks().forEach { store.removeChunk(it.chunkId) }
            store.set(NOW, null)
            store.set(TOLD, null)
        }
        recent.clear()
        tapWaiting = null
    }

    /**
     * After every round, and when the app opens, closes, or a permission changes. [staffId] = the signed-in rider, also
     * with an ended session (RS-2); [onHubWifi] = he is back.
     */
    fun step(staffId: String?, onHubWifi: Boolean, env: GpsEnv): Gps {
        val before = now()
        val trip = due(staffId, onHubWifi, before)
        if (before != null && before.tripId != trip?.tripId) {
            if (trip == null || before.staffId != trip.staffId) closeGap(before, phone.stamp()) // he is back, or it is over: an open silence still gets its reason
            store.tx { store.set(NOW, null) }
        }
        if (trip == null) {
            running = false
            recent.clear()
            tapWaiting = null
            return Gps.Off
        }
        val allowed = env.location && env.switchedOn
        val wasRunning = running
        running = allowed && (running || env.onScreen) // GT-2: Android ends the app that starts it from the pocket
        val open = before?.takeIf { it.tripId == trip.tripId } ?: Now(trip.tripId, trip.staffId, phone.stamp(), null, null)
        val reason = when {
            !allowed -> LOCATION_OFF
            !running || (fresh && before != null) -> APP_CLOSED
            env.saver -> BATTERY_SAVER
            else -> NO_GPS
        }
        val done = if (trip.stops.any { it.state == Stop.OUT }) null else open.doneAt ?: hubNow(phone.stamp())
        // the first reason that says more than "no fix" stands for the whole silence
        save(open.copy(reason = if (open.reason == null || open.reason == NO_GPS) reason else open.reason, doneAt = done))
        fresh = false
        if (!running) {
            recent.clear()
            return if (allowed) Gps.Wait else Gps.Off
        }
        if (!wasRunning) recent.clear()
        return Gps.On(if (tapWaiting != null) 0 else every())
    }

    /** GT-3: the next fix belongs to this tap. */
    fun onTap(commandId: String) {
        if (running) tapWaiting = commandId
    }

    /** He took the tap back before a fix came. */
    fun onUndo(commandId: String) {
        if (tapWaiting == commandId) tapWaiting = null
    }

    /** true = the pace may have changed: [step] again. */
    fun onFix(fix: Fix, at: Stamp): Boolean {
        val n = now() ?: return false
        if (!running) return false
        val tap = tapWaiting
        val before = recent.lastOrNull()?.first
        if (tap == null && before != null && at.bootId == before.bootId && at.elapsed - before.elapsed < every() - 2_000) return false
        val pace = every()
        store.tx {
            closeGap(n, at)
            store.addTrack(TrackRow(0, n.tripId, n.staffId, at, null, fix, tap, null))
            save(n.copy(last = at, reason = null))
        }
        tapWaiting = null
        recent.add(at to fix)
        recent.removeAll { it.first.bootId != at.bootId || at.elapsed - it.first.elapsed > STILL_MS + MOVING_MS }
        return tap != null || every() != pace
    }

    // ---------------------------------------------------------------- sending (GT-5)

    /**
     * At most [max] chunks, the newest road first, then the backlog. Empty = nothing to send. Rows leave the point table in
     * the transaction that writes their chunk, so none is sent twice under two ids.
     */
    fun batch(max: Int): List<Chunk> {
        val old = phone.wall() - KEPT_MS
        store.tx {
            store.chunks().filter { it.madeAt < old }.forEach { store.removeChunk(it.chunkId) }
            store.removeTrack(store.track().filter { it.at.wall < old }.map { it.seq })
            for (rows in store.track().groupBy { it.tripId to it.staffId }.values) {
                // cut from the new end, so that the newest chunk is full of the newest points
                val cuts = rows.reversed().chunked(CHUNK_MAX).reversed()
                for (cut in cuts) store.addChunk(chunk(cut.reversed()))
                store.removeTrack(rows.map { it.seq })
            }
            report()
        }
        return store.chunks().asReversed().take(max)
    }

    /**
     * QA R-83 (GT-4, GT-6, GL-1): the silence that is still open, from its start until now, in a chunk of its own. The hub
     * joins the reports of one silence; the whole of it goes once more when it is over ([closeGap]). At most one waits here.
     */
    private fun report() {
        val n = now() ?: return
        val to = phone.stamp()
        val at = hubNow(to)
        val silent = at - hubNow(n.last)
        if (silent <= GAP_MS || silent > LONGEST_MS) return
        val told = store.get(TOLD)?.let { JSONObject(it) }
        if (told != null && (at - told.getLong("at") in 0 until REPORT_MS || store.chunks().any { it.chunkId == told.getString("chunk") })) return
        val c = chunk(listOf(TrackRow(0, n.tripId, n.staffId, n.last, to, null, null, n.reason ?: NO_GPS)))
        store.addChunk(c)
        store.set(TOLD, JSONObject().put("chunk", c.chunkId).put("at", at).toString())
    }

    fun body(chunks: List<Chunk>): JSONObject = JSONObject().put("chunks", JSONArray(chunks.map { JSONObject(it.body) }))

    /** `stored`, `not_your_trip` and `trip_full` are all final. */
    fun settled(chunkIds: Collection<String>) = store.tx { chunkIds.forEach(store::removeChunk) }

    fun hasBacklog(): Boolean = store.chunks().isNotEmpty() || store.track().isNotEmpty()

    private fun chunk(rows: List<TrackRow>): Chunk {
        val points = JSONArray()
        val gaps = JSONArray()
        for (r in rows) {
            if (r.fix == null) {
                gaps.put(JSONObject().put("from", hubNow(r.at)).put("to", hubNow(r.to ?: r.at)).put("reason", r.reason))
                continue
            }
            points.put(
                JSONObject().put("t", hubNow(r.at)).put("lat", round5(r.fix.lat)).put("lng", round5(r.fix.lng)).put("acc", r.fix.accuracyM.roundToInt())
                    .put("spd", r.fix.speed?.let { (it * 10).roundToInt() / 10.0 }).put("mock", if (r.fix.mock) true else null).put("tap", r.tap),
            )
        }
        val id = newId()
        val body = JSONObject().put("chunk_id", id).put("trip_id", rows[0].tripId).put("staff_id", rows[0].staffId).put("points", points).put("gaps", gaps)
        return Chunk(id, body.toString(), phone.wall())
    }

    // ---------------------------------------------------------------- which trip, how often

    /** GT-1: his newest open trip, or null when nothing is recorded. */
    private fun due(staffId: String?, onHubWifi: Boolean, n: Now?): Trip? {
        if (staffId == null || store.get(ON) != "1" || store.get(Prefs.LOCATION_TOLD) == null) return null
        val t = hubNow(phone.stamp())
        return store.trips().filter { trip ->
            val out = trip.stops.any { it.state == Stop.OUT }
            val doneAt = n?.takeIf { it.tripId == trip.tripId }?.doneAt
            trip.staffId == staffId && t < trip.dispatchedAt + LONGEST_MS && (out || (!onHubWifi && n?.tripId == trip.tripId && (doneAt == null || t < doneAt + HOUR)))
        }.maxByOrNull { it.dispatchedAt }
    }

    private fun every(): Long {
        val last = recent.lastOrNull()?.second ?: return MOVING_MS
        // moved in the last minute? with less than that to look at, nobody is called still
        if (recent.last().first.elapsed - recent.first().first.elapsed < STILL_MS - MOVING_MS) return MOVING_MS
        return if (recent.any { metres(it.second, last) > MOVED_M }) MOVING_MS else STILL_MS
    }

    private fun closeGap(n: Now, to: Stamp) {
        if (hubNow(to) - hubNow(n.last) <= GAP_MS) return
        store.tx { store.addTrack(TrackRow(0, n.tripId, n.staffId, n.last, to, null, null, n.reason ?: NO_GPS)) }
    }

    private fun now(): Now? = store.get(NOW)?.let { JSONObject(it) }?.let {
        Now(it.getString("trip_id"), it.getString("staff_id"), Stamp(it.getLong("elapsed"), it.getInt("boot"), it.getLong("wall")), it.str("reason"), it.long("done_at"))
    }

    private fun save(n: Now) {
        val json = JSONObject().put("trip_id", n.tripId).put("staff_id", n.staffId).put("elapsed", n.last.elapsed).put("boot", n.last.bootId).put("wall", n.last.wall)
            .put("reason", n.reason).put("done_at", n.doneAt).toString()
        if (json != store.get(NOW)) store.tx { store.set(NOW, json) }
    }
}

/** RL-6: 5 decimals are about a metre. */
private fun round5(x: Double): Double = Math.round(x * 100_000) / 100_000.0

/** Flat over a city. */
private fun metres(a: Fix, b: Fix): Double = hypot((a.lat - b.lat) * 111_320, (a.lng - b.lng) * 111_320 * cos(Math.toRadians(a.lat)))
