package pos.rider

import org.json.JSONArray

/** What the loop tells the rider; each is one notification with sound. */
interface LoopSink {
    /** RA-4: after the commit, so the sound means "it is on the phone". */
    fun tripSaved(trip: Trip)
    /** RS-3: the session ended, or taps wait for his PIN. */
    fun pinNeeded(taps: Int)
    fun pinDone()
}

/**
 * What the service does after a round: [running] false = nothing left to do, stop; [locks] = hold the wake and Wi-Fi
 * locks (RA-3); [onWifi] = the paired hub answers.
 */
data class Tick(val running: Boolean, val nextMs: Long, val locks: Boolean, val onWifi: Boolean)

sealed class SignIn {
    data object Done : SignIn()
    /** RS-5: "Kashif is signed in. Take over?" */
    data class TakeOver(val name: String) : SignIn()
    /** RS-1: the PIN goes to the paired hub over the staff Wi-Fi, or nowhere. */
    data object NoWifi : SignIn()
    data class Refused(val code: String?) : SignIn()
}

sealed class SignOut {
    data object Done : SignOut()
    /** RS-5: "2 taps are not sent yet". */
    data class Unsent(val taps: Int) : SignOut()
}

/**
 * 12r RA-3, §3.4: one round of the service: send the taps, then read the trips. Every method runs on the one worker
 * thread; only [Taps] writes to the store from another one, and [Store.tx] keeps the two apart. No call is made inside a tx.
 * Path 1 (the staff Wi-Fi) is always tried first; without the hub there, path 2, the relay (§3.11).
 */
class RiderLoop(
    private val store: Store,
    private val vault: Vault,
    private val phone: Phone,
    private val hub: HubCall,
    /** The number of the current Wi-Fi connection, null without one. */
    private val wifi: () -> Long?,
    private val sink: LoopSink,
    /** §7: signed in on the hub's Wi-Fi with no stop out: the moment for an app update. */
    private val updates: (Long) -> Unit = {},
    private val relay: RelayPath,
    private val tracker: Tracker,
    private val photos: Photos,
    /** §7: order id, command type and code only. */
    private val log: (String, Map<String, Any?>) -> Unit,
) {
    companion object {
        const val ON_WIFI_MS = 10_000L
        private const val MIN_MS = 250L
        const val ELSEWHERE_MS = 15_000L
        /** RA-3: `my-trips` over the relay, while a trip is open. */
        const val RELAY_TRIPS_MS = 60_000L
        /** After a picture that got a 5xx or no answer: on a weak Wi-Fi each try takes 30 s. */
        private const val PHOTO_WAIT_MS = 60_000L
        private const val WIFI_CHUNKS = 5
        private const val RELAY_CHUNKS = 2
        private const val TRACK_CALLS = 4
        private const val APPLIED = "applied_seq"
        private val FINAL_CHUNK = setOf("stored", "not_your_trip", "trip_full")
        private fun nameKey(staffId: String) = "name:$staffId"
    }

    private val gate = HubGate()
    private var rosterAsked: Long? = null
    private var pinAsked: Long? = null
    private var pinSaid = false
    /** Every `my-trips` question of either path has the next number; an answer older than the last one applied is dropped (RL-6). */
    private var lastSeq = store.get(APPLIED)?.toLong() ?: 0
    private var relayTripsAt: Long? = null
    private var trackAt: Long? = null
    private var trackSingly = false
    private var photoFailed: Long? = null

    private class SentTap(val commandId: String, val at: Long)

    private sealed class Step {
        data object Ok : Step()
        data object Stop : Step()
    }

    /** RA-3: somebody is signed in, or a trip is on the phone. The watchdog and the boot ask this too. */
    fun wanted(): Boolean = vault.pairing != null && (vault.session?.token != null || store.trips().isNotEmpty())

    fun tick(): Tick {
        wipeOld()
        photos.sweep()
        if (!wanted()) return Tick(running = false, nextMs = 0, locks = false, onWifi = false)
        val connection = path()
        if (connection != null) round(connection) else if (wanted()) relayRound()
        val on = connection != null && gate.open(connection)
        val running = wanted()
        return Tick(running, if (running) minOf(wait(on), if (on) Long.MAX_VALUE else relay.nextMs() ?: Long.MAX_VALUE).coerceAtLeast(MIN_MS) else 0, locks = running && ((on && vault.session?.token != null) || tripOpen() || tracker.recording), onWifi = on)
    }

    fun signIn(staffId: String, pin: String, takeover: Boolean): SignIn {
        val p = vault.pairing ?: return SignIn.NoWifi
        val connection = path() ?: return SignIn.NoWifi
        val a = hub.call(HubRequests.pin(p, staffId, pin, takeover), connection)
        return when (val o = AnswerRule.of(a.status, a.code)) {
            is Outcome.Done -> {
                val session = Session(staffId, a.data!!.str("display_name") ?: "", a.data.getString("session_token"))
                val before = vault.session
                store.tx {
                    before?.let { store.set(nameKey(it.staffId), it.name) }
                    store.set(nameKey(staffId), session.name)
                    // RS-5: the phone changed hands: the other rider's taps stay, his customers do not
                    val trips = store.trips()
                    if (trips.any { it.staffId != staffId }) store.saveTrips(trips.map { t -> if (t.staffId == staffId) t else t.copy(stops = t.stops.map { it.wiped() }) })
                }
                vault.relay = a.data.optJSONObject("relay")?.let { RelayKey.of(it.str("url"), it.str("token"), it.str("key_id"), it.str("key")?.let(B64::decode)) }
                relay.reset()
                relayTripsAt = null
                vault.session = session
                rosterAsked = null; pinAsked = null; pinSaid = false
                sink.pinDone()
                log("signed_in", emptyMap())
                SignIn.Done
            }
            is Outcome.Refused ->
                when {
                    o.code == "DEVICE_SESSION_ACTIVE" -> SignIn.TakeOver(a.details?.str("display_name") ?: "")
                    // the last wrong PIN is still PIN_INVALID at the hub, but it has locked him (as 02b QR3-5 on the staff sign-in)
                    o.code == "PIN_INVALID" && a.details?.long("attempts_remaining") == 0L -> SignIn.Refused("PIN_LOCKED_OUT")
                    else -> SignIn.Refused(o.code)
                }
            Outcome.Revoked -> { revoke(); SignIn.Refused(a.code) }
            else -> if (a.status == null) { gate.onFailed(); SignIn.NoWifi } else SignIn.Refused(a.code)
        }
    }

    fun signOut(): SignOut {
        val s = vault.session ?: return SignOut.Done
        val unsent = unsentTaps(s.staffId)
        if (unsent > 0) return SignOut.Unsent(unsent)
        val p = vault.pairing
        val connection = if (p != null && s.token != null) path() else null
        if (p != null && s.token != null && connection != null) {
            val a = hub.call(HubRequests.logout(p, s.token), connection)
            if (AnswerRule.of(a.status, a.code) == Outcome.Revoked) { revoke(); return SignOut.Done }
        }
        // the phone is signed out also when the hub did not hear it: there the session ends by itself (RS-3)
        store.tx { store.set(nameKey(s.staffId), s.name) }
        vault.session = null
        vault.relay = null
        relay.reset()
        log("signed_out", emptyMap())
        return SignOut.Done
    }

    /** The paired hub answered at the last call on this Wi-Fi. */
    fun onWifi(): Boolean = wifi()?.let(gate::open) ?: false

    /** RP-2: the names for the PIN screen; false = no answer, the old ones stand. */
    fun readPeople(): Boolean {
        val p = vault.pairing ?: return false
        val connection = path() ?: return false
        val a = hub.call(HubRequests.roster(p), connection)
        return when (settle(a)) {
            is Outcome.Done -> savePeople(a) != null
            else -> false
        }
    }

    // ---------------------------------------------------------------- one round

    /** The Wi-Fi connection on which the paired hub answers, or null. No token was sent to find out (RA-7). */
    private fun path(): Long? {
        val branch = vault.pairing?.branchId ?: return null
        val connection = wifi() ?: return null
        return connection.takeIf { gate.open(it) || gate.onHealth(it, hub.call(HubRequests.health(), it), branch) }
    }

    private fun round(connection: Long) {
        if (rosterAsked != connection && checkRoster(connection) == Step.Stop) return
        val s = vault.session
        if (s?.token == null) {
            askPin(connection)
            sendTrack(connection)
            return
        }
        if (sendTaps(s, s.token, connection) == Step.Ok && readTrips(s, s.token, connection) == Step.Ok && sendPhotos(s, s.token, connection) == Step.Ok) {
            sendTrack(connection)
            if (!store.stopsOut()) updates(connection)
        }
    }

    /** RS-4: one at a time; the first answer that is not final ends the round. */
    private fun sendTaps(s: Session, token: String, connection: Long): Step {
        while (true) {
            val p = vault.pairing ?: return Step.Stop
            val now = phone.elapsed()
            val next = QueuePlan.next(store.queue().map { it.onBoot(phone.bootId()) }, s.staffId, now)
            val tap = (next as? Next.Send)?.tap ?: return Step.Ok
            val at = store.hubTime(tap.stamp)
            val a = hub.call(HubRequests.command(tap, p, token, at), connection)
            if (!answered(tap, a, at, direct = true)) return Step.Stop
        }
    }

    /** What the hub said to one tap, by either path. true = it left the queue. */
    private fun answered(tap: Tap, a: HubAnswer, at: Long, direct: Boolean): Boolean {
        log("tap", mapOf("order_id" to tap.orderId, "type" to tap.type, "path" to if (direct) "wifi" else "relay", "status" to a.status, "code" to a.code))
        val o = settle(a, direct)
        when (o) {
            is Outcome.Done -> store.tx {
                store.remove(tap.seq)
                photoOf(tap)?.let { // DP-9: the counter may have typed this payment first; then its row stands
                    store.savePhoto(it.copy(state = Photo.SEND, doorPaymentId = a.data?.optJSONObject("result")?.str("door_payment_id") ?: it.doorPaymentId))
                }
                // RT-3: accepted, so the customer goes now and not at the next poll
                val left = store.queue().any { it.tripId == tap.tripId && it.orderId == tap.orderId }
                if (!left) store.saveTrips(store.trips().map { t -> if (t.tripId != tap.tripId) t else t.copy(stops = t.stops.map { if (it.orderId == tap.orderId) it.wiped() else it }) })
            }
            is Outcome.Refused -> store.tx { store.addNotice(Cards.refused(tap, a, at)); store.remove(tap.seq); photoOf(tap)?.let { store.removePhoto(it.photoId) } }
            Outcome.Retry -> store.tx { store.update(QueuePlan.failed(tap, a.status, phone.elapsed(), phone.bootId())) }
            Outcome.NeedPin, Outcome.Revoked -> Unit
        }
        if (o != Outcome.Done && o !is Outcome.Refused) return false
        // an answer to a my-trips asked before this tap still says "out"
        if (vault.pairing != null) store.tx { store.set(APPLIED, lastSeq.toString()) }
        return true
    }

    private fun photoOf(tap: Tap): Photo? = tap.doorPaymentId?.let { id -> store.photos().firstOrNull { it.state == Photo.TAPPED && it.doorPaymentId == id } }

    /** PH-2, RL-6: after their payments and the trips, over the staff Wi-Fi only. The hub's no is final, and nothing waits for a picture. */
    private fun sendPhotos(s: Session, token: String, connection: Long): Step {
        if (!over(photoFailed, PHOTO_WAIT_MS)) return Step.Ok
        for (photo in store.photos().filter { it.state == Photo.SEND && it.staffId == s.staffId }) {
            val p = vault.pairing ?: return Step.Stop
            val file = photos.file(photo.photoId)
            val o = if (file.length() == 0L) Outcome.Done else {
                val a = hub.call(HubRequests.photo(p, token, photo.doorPaymentId ?: continue, file), connection)
                log("photo", mapOf("order_id" to photo.orderId, "status" to a.status, "code" to a.code))
                if (AnswerRule.of(a.status, a.code) == Outcome.Retry) {
                    photoFailed = phone.elapsed()
                    if (a.status != null) return Step.Ok
                }
                settle(a)
            }
            if (o != Outcome.Done && o !is Outcome.Refused) return Step.Stop
            photoFailed = null
            store.tx { store.removePhoto(photo.photoId) }
            photos.sweep()
        }
        return Step.Ok
    }

    private fun readTrips(s: Session, token: String, connection: Long): Step {
        val p = vault.pairing ?: return Step.Stop
        val seq = ++lastSeq
        return tripsAnswered(hub.call(HubRequests.myTrips(p, token), connection), s.staffId, seq, direct = true)
    }

    private fun tripsAnswered(a: HubAnswer, staffId: String, seq: Long, direct: Boolean): Step {
        if (settle(a, direct) != Outcome.Done) { log("my_trips", mapOf("status" to a.status, "code" to a.code)); return Step.Stop }
        val now: Long
        val trips: List<Trip>
        val returned: JSONArray
        try {
            // RC-2: only a direct answer says what time it is; one of the relay may be minutes old
            now = if (direct) a.data!!.getLong("now_ms") else store.hubTime(phone.stamp())
            trips = TripJson.fromAnswer(a.data!!, staffId)
            returned = TripJson.returned(a.data)
        } catch (_: Exception) { // its text may quote the answer: never logged
            log("my_trips", mapOf("code" to "UNREADABLE"))
            return Step.Stop
        }
        val new = store.tx {
            val stored = Stored(store.get(APPLIED)?.toLong() ?: 0, store.trips())
            // the queue is read here, not before the call: he may have tapped meanwhile
            val m = TripMerge.apply(stored, trips, store.queue(), seq, now) ?: return@tx emptyList()
            if (m.stored.trips != stored.trips) store.saveTrips(m.stored.trips)
            store.set(APPLIED, m.stored.appliedSeq.toString())
            Returned.save(store, staffId, returned)
            if (direct) HubClock.onWifiAnswer(store.clock(), now, a.sentElapsed, a.gotElapsed, phone.bootId(), phone.wall())?.let(store::saveClock)
            m.newTrips
        }
        tracker.setOn(a.data.optBoolean("tracking"))
        new.forEach { log("trip_saved", mapOf("stops" to it.stops.size)); sink.tripSaved(it) }
        return Step.Ok
    }

    // ---------------------------------------------------------------- the relay (§3.11)

    private fun relayRound() {
        val p = vault.pairing ?: return
        val key = vault.relay ?: return
        do {
            if (!relay.open()) return
            val s = vault.session
            val token = s?.token
            if (token != null && !relay.waiting(Slot.TAP)) {
                val next = QueuePlan.next(store.queue().map { it.onBoot(phone.bootId()) }, s.staffId, phone.elapsed())
                if (next is Next.Send) {
                    val at = store.hubTime(next.tap.stamp)
                    relay.ask(p.deviceId, key, Slot.TAP, SentTap(next.tap.commandId, at), RelayRequests.command(next.tap, p, token, at))
                }
            }
            if (token != null && tripOpen() && over(relayTripsAt, RELAY_TRIPS_MS)) {
                relayTripsAt = phone.elapsed()
                relay.ask(p.deviceId, key, Slot.TRIPS, s.staffId to ++lastSeq, RelayRequests.myTrips(p, token))
            }
            if (!relay.waiting(Slot.TRACK) && over(trackAt, Tracker.SEND_MS)) {
                val chunks = tracker.batch(if (trackSingly) 1 else RELAY_CHUNKS)
                if (chunks.isNotEmpty()) {
                    trackAt = phone.elapsed()
                    relay.ask(p.deviceId, key, Slot.TRACK, chunks.map { it.chunkId }, RelayRequests.track(p, tracker.body(chunks)))
                }
            }
            val got = relay.exchange(key)
            for (g in got) if (!relayAnswered(g)) return
        } while (got.any { it.slot == Slot.TAP }) // the next tap at once
    }

    /** false = the relay is over for now: revoked, or a key the hub does not know. */
    private fun relayAnswered(g: Got): Boolean {
        if (g.answer == null) { // a restored hub (RL-3): the PIN at the next staff Wi-Fi brings a new key
            log("relay", mapOf("code" to "unknown_key"))
            vault.relay = null
            vault.session = vault.session?.copy(token = null)
            relay.reset()
            return false
        }
        when (val tag = g.tag) {
            // sent by the Wi-Fi meanwhile, or taken back: nothing to do
            is SentTap -> store.queue().firstOrNull { it.commandId == tag.commandId }?.let { answered(it.onBoot(phone.bootId()), g.answer, tag.at, direct = false) }
            is Pair<*, *> -> tripsAnswered(g.answer, tag.first as String, tag.second as Long, direct = false)
            is List<*> -> trackAnswered(tag.map { it as String }, g.answer, direct = false)
        }
        return vault.pairing != null
    }

    /** The relay answered lately; the screens' `network`. */
    fun onRelay(): Boolean = !onWifi() && vault.relay != null && relay.live

    // ---------------------------------------------------------------- the road (GT-5)

    private fun sendTrack(connection: Long) {
        if (!over(trackAt, Tracker.SEND_MS)) return
        trackAt = phone.elapsed()
        repeat(TRACK_CALLS) {
            val p = vault.pairing ?: return
            val chunks = tracker.batch(if (trackSingly) 1 else WIFI_CHUNKS)
            if (chunks.isEmpty()) return
            if (!trackAnswered(chunks.map { it.chunkId }, hub.call(HubRequests.track(p, tracker.body(chunks).toString()), connection), direct = true)) return
        }
    }

    /** true = go on with the next ones. Never logged beyond a count: these are positions (§7). */
    private fun trackAnswered(ids: List<String>, a: HubAnswer, direct: Boolean): Boolean {
        log("track", mapOf("chunks" to ids.size, "status" to a.status, "code" to a.code))
        when (AnswerRule.of(a.status, a.code)) {
            is Outcome.Done -> {
                val final = a.data?.optJSONArray("chunks").objects().filter { it.str("result") in FINAL_CHUNK }.mapNotNull { it.str("chunk_id") }.filter { it in ids }
                tracker.settled(final)
                trackSingly = false
                return final.isNotEmpty()
            }
            is Outcome.Refused -> when {
                a.code == "RIDER_TRACKING_OFF" -> tracker.off()
                a.code != "VALIDATION_FAILED" -> Unit // kept, 7 days at most
                ids.size == 1 -> { tracker.settled(ids); return true } // one the hub cannot read must not hold the others
                else -> { trackSingly = true; return true }
            }
            Outcome.Revoked -> revoke()
            Outcome.Retry -> if (direct) gate.onFailed()
            Outcome.NeedPin -> Unit // no session is asked for here
        }
        return false
    }

    /** What every answer under a session means for the phone itself. */
    private fun settle(a: HubAnswer, direct: Boolean = true): Outcome = AnswerRule.of(a.status, a.code).also {
        when (it) {
            Outcome.Retry -> if (direct) gate.onFailed()
            // RS-3: on the road it is silent; the sound comes on the staff Wi-Fi
            Outcome.NeedPin -> { vault.session = vault.session?.copy(token = null); if (direct) wifi()?.let(::askPin) }
            Outcome.Revoked -> revoke()
            else -> Unit
        }
    }

    /** RS-3: once per Wi-Fi connection while taps wait; without taps only once. */
    private fun askPin(connection: Long) {
        val taps = unsentTaps(vault.session?.staffId)
        if (if (taps > 0) pinAsked == connection else pinSaid || vault.session == null) return
        pinAsked = connection
        pinSaid = true
        sink.pinNeeded(taps)
    }

    /** RS-6: what a person who left the phone's list still has here can never be sent: a card for the counter. */
    private fun checkRoster(connection: Long): Step {
        val live = vault.session?.takeIf { it.token != null }?.staffId
        val owners = (store.queue().map { it.staffId } + store.trips().map { it.staffId } + store.photos().map { it.staffId }).toSet() - setOfNotNull(live)
        if (owners.isEmpty()) return Step.Ok
        val a = hub.call(HubRequests.roster(vault.pairing ?: return Step.Stop), connection)
        when (AnswerRule.of(a.status, a.code)) {
            is Outcome.Done -> Unit
            Outcome.Revoked -> { revoke(); return Step.Stop }
            Outcome.Retry -> { gate.onFailed(); return Step.Stop }
            else -> return Step.Ok
        }
        rosterAsked = connection
        val listed = savePeople(a)?.map { it.staffId } ?: return Step.Ok
        if (listed.isEmpty()) return Step.Ok // an emptied list revokes the phone (RP-3); this is a hub that has not read its people yet
        for (gone in owners - listed.toSet()) {
            store.tx {
                val taps = store.queue().filter { it.staffId == gone }
                val name = vault.session?.takeIf { it.staffId == gone }?.name ?: store.get(nameKey(gone))
                if (taps.isNotEmpty()) store.addNotice(Cards.notSent(name, taps))
                taps.forEach { store.remove(it.seq) }
                store.photos().filter { it.staffId == gone }.forEach { store.removePhoto(it.photoId) }
                store.saveTrips(store.trips().filter { it.staffId != gone })
            }
            if (vault.session?.staffId == gone) vault.session = null
        }
        return Step.Ok
    }

    private fun savePeople(a: HubAnswer): List<Person>? {
        val people = try { a.data!!.getJSONArray("staff").objects().map { Person(it.getString("staff_id"), it.getString("display_name")) } } catch (_: Exception) { return null }
        if (people != People.of(store)) store.tx { People.save(store, people) }
        return people
    }

    /** §7, §3.9: only an answer of the hub leads here. One card stays for what was not sent. */
    private fun revoke() {
        store.tx {
            val taps = store.queue()
            if (taps.isNotEmpty()) store.addNotice(Cards.notSent(null, taps))
            val kept = Prefs.KEPT.associateWith { store.get(it) }
            store.wipe()
            kept.forEach { (k, v) -> store.set(k, v) }
        }
        photos.sweep()
        vault.clear()
        relay.reset()
        sink.pinDone()
        log("revoked", emptyMap())
    }

    // ---------------------------------------------------------------- small reads

    /** RT-3, with or without a hub. */
    private fun wipeOld() = store.tx {
        val trips = store.trips()
        val kept = TripMerge.wipeOld(trips, store.hubTime(phone.stamp()))
        if (kept != trips) store.saveTrips(kept)
    }

    /** Not those that fail again and again (RS-4). */
    private fun unsentTaps(staffId: String?): Int =
        store.queue().filter { !it.stuck && (staffId == null || it.staffId == staffId) }.map { it.tapId }.toSet().size

    private fun tripOpen(): Boolean = store.stopsOut() || store.queue().any { !it.stuck }

    private fun wait(on: Boolean): Long {
        val usual = if (on) ON_WIFI_MS else ELSEWHERE_MS
        val now = phone.elapsed()
        val next = QueuePlan.next(store.queue().map { it.onBoot(phone.bootId()) }, vault.session?.staffId, now)
        return if (on && next is Next.Wait) minOf(usual, next.until - now) else usual
    }

    private fun over(since: Long?, ms: Long): Boolean = since == null || phone.elapsed() - since !in 0 until ms
}
