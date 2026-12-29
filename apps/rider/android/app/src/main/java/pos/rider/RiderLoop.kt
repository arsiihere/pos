package pos.rider

import org.json.JSONObject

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
 * Path 1 (the staff Wi-Fi) only; the relay joins in 12r-plan phase 7.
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
    /** §7: order id, command type and code only. */
    private val log: (String, Map<String, Any?>) -> Unit,
) {
    companion object {
        const val ON_WIFI_MS = 10_000L
        const val ELSEWHERE_MS = 15_000L
        private const val CLOCK = "clock"
        private const val APPLIED = "applied_seq"
        private fun nameKey(staffId: String) = "name:$staffId"
    }

    private val gate = HubGate()
    private var rosterAsked: Long? = null
    private var pinAsked: Long? = null
    private var pinSaid = false

    private sealed class Step {
        data object Ok : Step()
        data object Stop : Step()
    }

    /** RA-3: somebody is signed in, or a trip is on the phone. The watchdog and the boot ask this too. */
    fun wanted(): Boolean = vault.pairing != null && (vault.session?.token != null || store.trips().isNotEmpty())

    fun tick(): Tick {
        wipeOld()
        if (!wanted()) return Tick(running = false, nextMs = 0, locks = false, onWifi = false)
        val connection = path()
        if (connection != null) round(connection)
        val on = connection != null && gate.open(connection)
        val running = wanted()
        return Tick(running, if (running) wait(on) else 0, locks = running && ((on && vault.session?.token != null) || tripOpen()), onWifi = on)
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
                vault.session = session
                rosterAsked = null; pinAsked = null; pinSaid = false
                sink.pinDone()
                log("signed_in", emptyMap())
                SignIn.Done
            }
            is Outcome.Refused ->
                if (o.code == "DEVICE_SESSION_ACTIVE") SignIn.TakeOver(a.details?.str("display_name") ?: "") else SignIn.Refused(o.code)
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
        if (s?.token == null) return askPin(connection)
        if (sendTaps(s, s.token, connection) == Step.Ok && readTrips(s, s.token, connection) == Step.Ok && !store.stopsOut()) updates(connection)
    }

    /** RS-4: one at a time; the first answer that is not final ends the round. */
    private fun sendTaps(s: Session, token: String, connection: Long): Step {
        while (true) {
            val p = vault.pairing ?: return Step.Stop
            val now = phone.elapsed()
            val next = QueuePlan.next(store.queue().map { it.onBoot(phone.bootId()) }, s.staffId, now)
            val tap = (next as? Next.Send)?.tap ?: return Step.Ok
            val at = HubClock.toHub(clock(), tap.stamp)
            val a = hub.call(HubRequests.command(tap, p, token, at), connection)
            log("tap", mapOf("order_id" to tap.orderId, "type" to tap.type, "status" to a.status, "code" to a.code))
            when (settle(a)) {
                is Outcome.Done -> store.tx { store.remove(tap.seq) }
                is Outcome.Refused -> store.tx { store.addNotice(Cards.refused(tap, a, at)); store.remove(tap.seq) }
                Outcome.Retry -> { store.tx { store.update(QueuePlan.failed(tap, a.status, phone.elapsed(), phone.bootId())) }; return Step.Stop }
                Outcome.NeedPin, Outcome.Revoked -> return Step.Stop
            }
        }
    }

    private fun readTrips(s: Session, token: String, connection: Long): Step {
        val p = vault.pairing ?: return Step.Stop
        val a = hub.call(HubRequests.myTrips(p, token), connection)
        if (settle(a) != Outcome.Done) { log("my_trips", mapOf("status" to a.status, "code" to a.code)); return Step.Stop }
        val now: Long
        val trips: List<Trip>
        try {
            now = a.data!!.getLong("now_ms")
            trips = TripJson.fromAnswer(a.data, s.staffId)
        } catch (_: Exception) { // its text may quote the answer: never logged
            log("my_trips", mapOf("code" to "UNREADABLE"))
            return Step.Stop
        }
        val new = store.tx {
            val stored = Stored(store.get(APPLIED)?.toLong() ?: 0, store.trips())
            // the queue is read here, not before the call: he may have tapped meanwhile
            val m = TripMerge.apply(stored, trips, store.queue(), stored.appliedSeq + 1, now) ?: return@tx emptyList()
            if (m.stored.trips != stored.trips) store.saveTrips(m.stored.trips)
            store.set(APPLIED, m.stored.appliedSeq.toString())
            HubClock.onWifiAnswer(clock(), now, a.sentElapsed, a.gotElapsed, phone.bootId(), phone.wall())?.let(::saveClock)
            m.newTrips
        }
        new.forEach { log("trip_saved", mapOf("stops" to it.stops.size)); sink.tripSaved(it) }
        return Step.Ok
    }

    /** What every answer under a session means for the phone itself. */
    private fun settle(a: HubAnswer): Outcome = AnswerRule.of(a.status, a.code).also {
        when (it) {
            Outcome.Retry -> gate.onFailed()
            Outcome.NeedPin -> { vault.session = vault.session?.copy(token = null); wifi()?.let(::askPin) }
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
        val owners = (store.queue().map { it.staffId } + store.trips().map { it.staffId }).toSet() - setOfNotNull(live)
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
        vault.clear()
        sink.pinDone()
        log("revoked", emptyMap())
    }

    // ---------------------------------------------------------------- small reads

    /** RT-3, with or without a hub. */
    private fun wipeOld() = store.tx {
        val trips = store.trips()
        val kept = TripMerge.wipeOld(trips, HubClock.toHub(clock(), phone.stamp()))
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

    private fun clock(): ClockState? = store.get(CLOCK)?.let { JSONObject(it) }?.let { ClockState(it.getLong("offset"), it.getInt("boot"), it.getLong("wall")) }

    private fun saveClock(c: ClockState) = store.set(CLOCK, JSONObject().put("offset", c.offset).put("boot", c.offsetBoot).put("wall", c.wallOffset).toString())
}
