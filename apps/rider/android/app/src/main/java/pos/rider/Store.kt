package pos.rider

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
    /** A revoke: everything but the notices. */
    fun wipe()
}

/** The phone's clocks. */
interface Phone {
    fun elapsed(): Long
    fun bootId(): Int
    fun wall(): Long
}

fun Phone.stamp() = Stamp(elapsed(), bootId(), wall())
