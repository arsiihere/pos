package pos.rider

import org.json.JSONArray
import org.json.JSONObject

/** A card the rider must close (RC-3) or show at the counter (RS-6). [json]: [Cards]; never customer details. */
data class Notice(val id: Long, val json: String)

/** 12r RA-2, RA-6: the phone's own database. [SqliteStore] on the phone, a memory one in tests. */
interface Store {
    /** All or nothing, and one at a time: the screens' taps and the loop are two threads. */
    fun <T> tx(block: () -> T): T

    fun get(key: String): String?
    fun set(key: String, value: String?)
    fun trips(): List<Trip>
    /** Replaces them all. */
    fun saveTrips(trips: List<Trip>)
    fun queue(): List<Tap>
    /** The store gives [Tap.seq]. */
    fun add(tap: Tap)
    fun update(tap: Tap)
    fun remove(seq: Long)
    fun notices(): List<Notice>
    fun addNotice(json: String)
    fun removeNotice(id: Long)
    /** GT-3: the points and gaps not yet in a chunk, in the order they came. */
    fun track(): List<TrackRow>
    /** The store gives [TrackRow.seq]. */
    fun addTrack(row: TrackRow)
    fun removeTrack(seqs: List<Long>)
    /** Oldest first. */
    fun chunks(): List<Chunk>
    fun addChunk(chunk: Chunk)
    fun removeChunk(chunkId: String)
    /** §3.8, oldest first. */
    fun photos(): List<Photo>
    /** A new row, or the same [Photo.photoId] again. */
    fun savePhoto(photo: Photo)
    fun removePhoto(photoId: String)
    /** A revoke: everything but the notices. */
    fun wipe()
}

/** What the rider and the phone chose; it outlives a revoke, unlike the rest of `kv`. */
object Prefs {
    const val LANGUAGE = "language"
    const val HUB = "hub"
    /** GT-7: "I understand", once per phone; before it nothing is recorded. */
    const val LOCATION_TOLD = "location_told"
    /** DP-15: "I understand", once per person and phone: their staff ids. */
    const val RULES_READ = "rules_read"
    val KEPT = listOf(LANGUAGE, HUB, LOCATION_TOLD, RULES_READ)
}

object Rules {
    fun read(store: Store, staffId: String): Boolean = staffId in ids(store)
    fun understood(store: Store, staffId: String) = store.tx { store.set(Prefs.RULES_READ, JSONArray((ids(store) + staffId).distinct()).toString()) }
    private fun ids(store: Store): List<String> = store.get(Prefs.RULES_READ)?.let { JSONArray(it) }?.let { a -> (0 until a.length()).map(a::getString) }.orEmpty()
}

/** One name of the phone's own people (RP-2). */
data class Person(val staffId: String, val name: String)

object People {
    private const val KEY = "people"

    fun of(store: Store): List<Person> = store.get(KEY)?.let { JSONArray(it) }.objects().map { Person(it.getString("staff_id"), it.getString("name")) }
    fun save(store: Store, people: List<Person>) = store.set(KEY, JSONArray(people.map { JSONObject().put("staff_id", it.staffId).put("name", it.name) }).toString())
}

/** Cash given back to a rider (§3.7a, QA R-24), of the one whose trips were read last: another rider never sees it. */
object Returned {
    private const val KEY = "returned"

    fun save(store: Store, staffId: String, rows: JSONArray) = store.set(KEY, JSONObject().put("staff_id", staffId).put("rows", rows).toString())
    fun of(store: Store, staffId: String?): JSONArray =
        store.get(KEY)?.let { JSONObject(it) }?.takeIf { it.getString("staff_id") == staffId }?.getJSONArray("rows") ?: JSONArray()
}

/** §7: "a trip is open" for an app update; a tap that is not sent yet does not count, it survives the update. */
fun Store.stopsOut(): Boolean = trips().any { t -> t.stops.any { it.state == Stop.OUT } }

private const val CLOCK = "clock"

/** RC-2: what the last good Wi-Fi answer said about the time. */
fun Store.clock(): ClockState? = get(CLOCK)?.let { JSONObject(it) }?.let { ClockState(it.getLong("offset"), it.getInt("boot"), it.getLong("wall")) }
fun Store.saveClock(c: ClockState) = set(CLOCK, JSONObject().put("offset", c.offset).put("boot", c.offsetBoot).put("wall", c.wallOffset).toString())
fun Store.hubTime(s: Stamp): Long = HubClock.toHub(clock(), s)

/** The phone's clocks. */
interface Phone {
    fun elapsed(): Long
    fun bootId(): Int
    fun wall(): Long
}

fun Phone.stamp() = Stamp(elapsed(), bootId(), wall())
