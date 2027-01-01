package pos.rider

import org.json.JSONObject

/** Why a tap was not taken: `already_done`, `not_found`, `other_rider`, `bad_choice`. Nothing was written. */
class TapRefused(val why: String) : Exception(why)

/** §8.2 `deliver`: how the order was paid, as the screens say it. */
data class DeliverCall(val orderId: String, val modeId: String?, val alreadyPaid: Boolean, val reference: String?, val photoId: String?) {
    companion object {
        const val NUMBER_MAX = 40
        /** #16: 1 to 40 characters, or none. */
        fun number(typed: String?): String? = typed?.trim()?.takeIf { it.isNotEmpty() }?.also { if (it.length > NUMBER_MAX) throw TapRefused("bad_choice") }
    }
}

/**
 * 12r RA-6: a tap is in the database before the screen says "Saved": the caller answers only when these return.
 * RT-5: it may be undone for 10 s, and is sent only after them. A wallet or card payment is two commands of one tap: #16,
 * then #3 without `rider_said` (DP-3).
 */
class Taps(private val store: Store, private val phone: Phone, private val newId: () -> String) {
    companion object {
        const val UNDO_MS = 10_000L
        const val CASH = "cash"
        const val ALREADY_PAID = "already_paid"
        const val DOOR = "door"
        private val REASONS = setOf("customer_not_found", "refused", "wrong_address", "customer_cancelled", "other")
        private const val NOTE_MAX = 200
    }

    /** §8.2: one of the stop's modes, "already paid", or neither on a paid order. Number and picture only with a mode that is not cash (DP-4). */
    fun deliver(call: DeliverCall, signedIn: String?): String {
        val number = DeliverCall.number(call.reference)
        val mode = if (call.modeId == null) null else stopOf(call.orderId)?.second?.dues?.firstOrNull { it.modeId == call.modeId } ?: throw TapRefused("bad_choice")
        if (mode != null && mode.kind != "cash" && !call.alreadyPaid) return door(call.orderId, mode, number, call.photoId, signedIn)
        if (number != null || call.photoId != null || (mode != null && call.alreadyPaid)) throw TapRefused("bad_choice")
        return deliver(call.orderId, if (mode != null) CASH else if (call.alreadyPaid) ALREADY_PAID else null, signedIn)
    }

    private fun door(orderId: String, mode: Due, number: String?, photoId: String?, signedIn: String?): String =
        tap(orderId, signedIn, Stop.DELIVERED_HERE, null, PaidBy(mode.label, mode.kind, mode.dueMinor)) { stop, payload ->
            if (stop.paid) throw TapRefused("bad_choice")
            val id = newId()
            if (photoId != null) {
                val photo = store.photos().firstOrNull { it.photoId == photoId && it.orderId == orderId && it.state == Photo.READY } ?: throw TapRefused("bad_choice")
                store.savePhoto(photo.copy(state = Photo.TAPPED, doorPaymentId = id))
            }
            val pay = JSONObject(payload.toString()).put("door_payment_id", id).put("mode_id", mode.modeId).put("shown_minor", mode.dueMinor).put("reference", number).put("with_photo", photoId != null) // PH-2: the desk may say "Picture not sent yet"
            listOf(
                Command(Commands.DOOR_PAYMENT, pay, TapCard(stop.tokenLabel, DOOR, mode.dueMinor, mode.label)),
                Command(Commands.DELIVERED, payload, TapCard(stop.tokenLabel, "delivered", null)),
            )
        }

    /** [said]: [CASH] or [ALREADY_PAID] (only an order sent again, DP-3); null for a paid order. Answers the command_id, for [undo]. */
    fun deliver(orderId: String, said: String?, signedIn: String?): String = tap(orderId, signedIn, Stop.DELIVERED_HERE, said) { stop, payload ->
        val fits = if (stop.paid) said == null else said == CASH || (said == ALREADY_PAID && stop.sentAgain)
        if (!fits) throw TapRefused("bad_choice")
        payload.put("rider_said", said)
        val cash = if (said == CASH) stop.dues.firstOrNull { it.kind == "cash" }?.dueMinor else null
        listOf(Command(Commands.DELIVERED, payload, TapCard(stop.tokenLabel, said ?: "delivered", cash)))
    }

    fun cameBack(orderId: String, reason: String, note: String?, signedIn: String?): String {
        val text = note?.trim()?.takeIf { it.isNotEmpty() }
        if (reason !in REASONS || (reason == "other" && text == null) || (text?.length ?: 0) > NOTE_MAX) throw TapRefused("bad_choice")
        return tap(orderId, signedIn, Stop.CAME_BACK_HERE, null) { stop, payload ->
            payload.put("came_back_id", newId()).put("reason", reason).put("note", text)
            listOf(Command(Commands.CAME_BACK, payload, TapCard(stop.tokenLabel, "came_back", null)))
        }
    }

    /** false = too late (it may be on its way) or not there. */
    fun undo(tapId: String): Boolean = store.tx {
        val rows = store.queue().filter { it.tapId == tapId }.map { it.onBoot(phone.bootId()) }
        if (rows.isEmpty() || rows.any { it.sendAfter <= phone.elapsed() }) return@tx false
        rows.forEach { store.remove(it.seq) }
        val payments = rows.mapNotNull { it.doorPaymentId }
        store.photos().filter { it.doorPaymentId in payments }.forEach { store.removePhoto(it.photoId) } // its file: Photos.sweep
        mark(rows[0].tripId, rows[0].orderId, Stop.OUT, null)
        true
    }

    private class Command(val type: String, val payload: JSONObject, val card: TapCard)

    /** An order that was sent again is on two trips: the newest one counts. */
    private fun stopOf(orderId: String): Pair<Trip, Stop>? =
        store.trips().filter { t -> t.stops.any { it.orderId == orderId } }.maxByOrNull { it.dispatchedAt }?.let { t -> t to t.stops.first { it.orderId == orderId } }

    /** [build]: the commands in the order they go; the last one is the outcome, whose id is the tap's. */
    private fun tap(orderId: String, signedIn: String?, state: String, said: String?, paidBy: PaidBy? = null, build: (Stop, JSONObject) -> List<Command>): String = store.tx {
        val (trip, stop) = stopOf(orderId) ?: throw TapRefused("not_found")
        if (signedIn != null && signedIn != trip.staffId) throw TapRefused("other_rider")
        if (stop.state != Stop.OUT) throw TapRefused("already_done")
        val commands = build(stop, JSONObject().put("order_id", orderId).put("trip_id", trip.tripId))
        val ids = commands.map { newId() }
        val stamp = phone.stamp()
        commands.forEachIndexed { i, c ->
            store.add(
                Tap(
                    seq = 0, commandId = ids[i], tapId = ids.last(), staffId = trip.staffId, orderId = orderId, tripId = trip.tripId, type = c.type,
                    payload = c.payload.toString(), card = c.card, stamp = stamp, sendAfter = stamp.elapsed + UNDO_MS, fails = 0, retryAt = 0,
                    timerBoot = stamp.bootId,
                ),
            )
        }
        // a picture he took and did not use
        store.photos().filter { it.orderId == orderId && it.draft }.forEach { store.removePhoto(it.photoId) }
        mark(trip.tripId, orderId, state, said, paidBy)
        ids.last()
    }

    private fun mark(tripId: String, orderId: String, state: String, said: String?, paidBy: PaidBy? = null) = store.saveTrips(
        store.trips().map { t ->
            if (t.tripId != tripId) t else t.copy(stops = t.stops.map { if (it.orderId == orderId) it.copy(state = state, said = said, paidBy = paidBy) else it })
        },
    )
}
