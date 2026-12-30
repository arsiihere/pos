package pos.rider

/** RT-3: the customer details of a stop, wiped together. */
data class Contact(val name: String?, val phone: String?, val area: String?, val address: String?, val landmark: String?, val note: String?)
data class Item(val qty: Int, val name: String)
data class Due(val modeId: String, val label: String, val kind: String, val dueMinor: Long)

/** RT-4: the wallet or card payment of this trip: "D12 JazzCash Rs 1,580", not cash. [label] is empty when the phone has no name for the mode. */
data class PaidBy(val label: String, val kind: String, val amountMinor: Long)

/** [state] = the hub's word (`out`, `delivered`, …), or [DELIVERED_HERE] / [CAME_BACK_HERE] while only the phone knows. */
data class Stop(
    val orderId: String,
    val tokenLabel: String,
    val state: String,
    /** What the rider said at Delivered: `cash` or `already_paid`; by his tap here, or as the hub has it (RT-4, v0.11). */
    val said: String?,
    val contact: Contact?,
    val promisedAt: Long?,
    val items: List<Item>,
    val paid: Boolean,
    val sentAgain: Boolean,
    val dues: List<Due>,
    val paysWithMinor: Long?,
    val changeMinor: Long?,
    val paidBy: PaidBy? = null,
    /** RC-8: `waiting` = the counter must still look for the bag; `here`, `missing`. */
    val bag: String? = null,
) {
    fun wiped(): Stop = copy(contact = null, items = emptyList())

    companion object {
        const val OUT = "out"
        const val DELIVERED_HERE = "delivered_here"
        const val CAME_BACK_HERE = "came_back_here"
    }
}

data class Trip(val tripId: String, val staffId: String, val dispatchedAt: Long, val floatMinor: Long, val stops: List<Stop>)

data class Stored(val appliedSeq: Long, val trips: List<Trip>)

/** [newTrips]: those this phone did not have; each is one "Trip saved" (RA-4). */
data class Merged(val stored: Stored, val newTrips: List<Trip>)

/** 12r RT-1, RT-3, RL-6: `my-trips` on top of what the phone has. */
object TripMerge {
    private const val CONTACT_MS = 12 * 3_600_000L

    /** null = an answer older than the last one applied. [now] is hub time. */
    fun apply(stored: Stored, answer: List<Trip>, queue: List<Tap>, seqOfRequest: Long, now: Long): Merged? {
        if (seqOfRequest <= stored.appliedSeq) return null
        val queued = queue.mapTo(HashSet()) { it.tripId to it.orderId }
        val old = stored.trips.associateBy { it.tripId }
        val fresh = answer.map { trip ->
            val before = old[trip.tripId]?.stops.orEmpty()
            val here = before.associateBy { it.orderId }
            val stops = trip.stops.map { a ->
                val mine = here[a.orderId]
                // RT-4: his own tap that still waits here, then the hub's word, then what this phone remembers
                val kept = if (mine != null && (trip.tripId to a.orderId) in queued) {
                    a.copy(state = mine.state, said = mine.said, paidBy = mine.paidBy)
                } else {
                    a.copy(said = a.said ?: mine?.said, paidBy = a.paidBy?.let { if (it.label.isEmpty()) mine?.paidBy ?: it else it })
                }
                if (a.state == Stop.OUT) kept else kept.wiped()
            }
            val inAnswer = trip.stops.mapTo(HashSet()) { it.orderId }
            trip.copy(stops = stops + before.filter { it.orderId !in inAnswer && (trip.tripId to it.orderId) in queued })
        }
        val inAnswer = answer.mapTo(HashSet()) { it.tripId }
        val kept = stored.trips.filter { t -> t.tripId !in inAnswer && queue.any { it.tripId == t.tripId } }
        return Merged(
            Stored(seqOfRequest, wipeOld(fresh + kept, now)),
            answer.filter { it.tripId !in old },
        )
    }

    /** RT-3: at the latest 12 h after dispatch, whether or not the hub answers. */
    fun wipeOld(trips: List<Trip>, now: Long): List<Trip> =
        trips.map { t -> if (now - t.dispatchedAt < CONTACT_MS) t else t.copy(stops = t.stops.map { it.wiped() }) }
}
