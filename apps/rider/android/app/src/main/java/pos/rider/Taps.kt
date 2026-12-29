package pos.rider

import org.json.JSONObject

/** Why a tap was not taken: `already_done`, `not_found`, `other_rider`, `bad_choice`, `not_built`. Nothing was written. */
class TapRefused(val why: String) : Exception(why)

/** §8.2 `deliver`: how the order was paid, as the screens say it. */
data class DeliverCall(val orderId: String, val modeId: String?, val alreadyPaid: Boolean, val reference: String?, val photoId: String?)

/**
 * 12r RA-6: a tap is in the database before the screen says "Saved": the caller answers only when these return.
 * RT-5: it may be undone for 10 s, and is sent only after them. Cash and "already paid" (12r-plan phase 2); the
 * door payment of another mode (#16) joins here in phase 3.
 */
class Taps(private val store: Store, private val phone: Phone, private val newId: () -> String) {
    companion object {
        const val UNDO_MS = 10_000L
        const val CASH = "cash"
        const val ALREADY_PAID = "already_paid"
        private val REASONS = setOf("customer_not_found", "refused", "wrong_address", "customer_cancelled", "other")
        private const val NOTE_MAX = 200
    }

    /** §8.2: a cash mode of the stop, "already paid", or neither on a paid order. Other modes come with #16 (12r-plan 3.9). */
    fun deliver(call: DeliverCall, signedIn: String?): String {
        if (call.reference != null || call.photoId != null) throw TapRefused("not_built")
        if (call.modeId == null) return deliver(call.orderId, if (call.alreadyPaid) ALREADY_PAID else null, signedIn)
        val mode = store.trips().flatMap { it.stops }.filter { it.orderId == call.orderId }.flatMap { it.dues }.firstOrNull { it.modeId == call.modeId }
        if (mode == null || call.alreadyPaid) throw TapRefused("bad_choice")
        if (mode.kind != "cash") throw TapRefused("not_built")
        return deliver(call.orderId, CASH, signedIn)
    }

    /** [said]: [CASH] or [ALREADY_PAID] (only an order sent again, DP-3); null for a paid order. Answers the command_id, for [undo]. */
    fun deliver(orderId: String, said: String?, signedIn: String?): String = tap(orderId, signedIn, Stop.DELIVERED_HERE, said) { stop, payload ->
        val fits = if (stop.paid) said == null else said == CASH || (said == ALREADY_PAID && stop.sentAgain)
        if (!fits) throw TapRefused("bad_choice")
        payload.put("rider_said", said)
        val cash = if (said == CASH) stop.dues.firstOrNull { it.kind == "cash" }?.dueMinor else null
        Commands.DELIVERED to TapCard(stop.tokenLabel, said ?: "delivered", cash)
    }

    fun cameBack(orderId: String, reason: String, note: String?, signedIn: String?): String {
        val text = note?.trim()?.takeIf { it.isNotEmpty() }
        if (reason !in REASONS || (reason == "other" && text == null) || (text?.length ?: 0) > NOTE_MAX) throw TapRefused("bad_choice")
        return tap(orderId, signedIn, Stop.CAME_BACK_HERE, null) { stop, payload ->
            payload.put("came_back_id", newId()).put("reason", reason).put("note", text)
            Commands.CAME_BACK to TapCard(stop.tokenLabel, "came_back", null)
        }
    }

    /** false = too late (it may be on its way) or not there. */
    fun undo(tapId: String): Boolean = store.tx {
        val rows = store.queue().filter { it.tapId == tapId }.map { it.onBoot(phone.bootId()) }
        if (rows.isEmpty() || rows.any { it.sendAfter <= phone.elapsed() }) return@tx false
        rows.forEach { store.remove(it.seq) }
        mark(rows[0].tripId, rows[0].orderId, Stop.OUT, null)
        true
    }

    private fun tap(orderId: String, signedIn: String?, state: String, said: String?, build: (Stop, JSONObject) -> Pair<String, TapCard>): String = store.tx {
        // an order that was sent again is on two trips: the newest one counts
        val trip = store.trips().filter { t -> t.stops.any { it.orderId == orderId } }.maxByOrNull { it.dispatchedAt } ?: throw TapRefused("not_found")
        val stop = trip.stops.first { it.orderId == orderId }
        if (signedIn != null && signedIn != trip.staffId) throw TapRefused("other_rider")
        if (stop.state != Stop.OUT) throw TapRefused("already_done")
        val payload = JSONObject().put("order_id", orderId).put("trip_id", trip.tripId)
        val (type, card) = build(stop, payload)
        val id = newId()
        val stamp = phone.stamp()
        store.add(
            Tap(
                seq = 0, commandId = id, tapId = id, staffId = trip.staffId, orderId = orderId, tripId = trip.tripId, type = type,
                payload = payload.toString(), card = card, stamp = stamp, sendAfter = stamp.elapsed + UNDO_MS, fails = 0, retryAt = 0,
                timerBoot = stamp.bootId,
            ),
        )
        mark(trip.tripId, orderId, state, said)
        id
    }

    private fun mark(tripId: String, orderId: String, state: String, said: String?) = store.saveTrips(
        store.trips().map { t ->
            if (t.tripId != tripId) t else t.copy(stops = t.stops.map { if (it.orderId == orderId) it.copy(state = state, said = said) else it })
        },
    )
}
