package pos.rider

import org.json.JSONObject
import java.net.URI

/** What `/auth/pin` gave this phone for the relay (§6.12), new at each sign-in. [key] = 32 bytes. */
class RelayKey(val url: String, val token: String, val keyId: String, val key: ByteArray) {
    companion object {
        /** RA-7: an `https` address and nothing else, and only from the hub. null = no relay (the branch has it off). */
        fun of(url: String?, token: String?, keyId: String?, key: ByteArray?): RelayKey? {
            val u = try { URI(url ?: return null) } catch (_: Exception) { return null }
            if (u.scheme != "https" || u.host.isNullOrEmpty() || u.rawUserInfo != null || u.rawQuery != null || u.rawFragment != null) return null
            return if (token.isNullOrEmpty() || keyId.isNullOrEmpty() || key?.size != 32) null else RelayKey(url, token, keyId, key)
        }
    }
}

/** RL-6: one waiting question of each kind. [wire] as packages/events/src/rider-relay/wire.ts. */
enum class Slot(val wire: String) { TAP("tap"), TRIPS("trips"), TRACK("track") }

data class RelayUp(val slot: Slot, val msgId: String, val keyId: String, val sealed: ByteArray)

/** [sealed] null = the hub does not know the key (`unknown_key`). */
data class RelayDown(val msgId: String, val sealed: ByteArray?)

sealed class RelayReply {
    /** The phone has no internet itself: says nothing about the relay (RL-3). */
    data object Offline : RelayReply()
    /** The cloud did not answer, or refused: `RELAY_TOKEN_INVALID` too, which wipes nothing (RL-4). */
    data object NoAnswer : RelayReply()
    data class Down(val messages: List<RelayDown>) : RelayReply()
}

/** One blocking call to the cloud's mailbox. [RelayHttp] on the phone. */
fun interface RelayCall {
    fun call(key: RelayKey, up: RelayUp?, ack: List<String>): RelayReply
}

/** [answer] null = `unknown_key`. [tag] = what the question was asked with. */
class Got(val slot: Slot, val tag: Any, val answer: HubAnswer?)

/**
 * 12r §3.11, the phone's end: questions sealed for the hub, one of each kind, collected every 5 s. In memory only: the
 * queue and the points are the lasting copy (RL-5), and after a restart they are simply asked again.
 */
class RelayPath(private val phone: Phone, private val newId: () -> String, private val relay: RelayCall) {
    companion object {
        const val COLLECT_MS = 5_000L
        /** How long a question may stay without an answer: the hub asks every 5 s (RL-1). */
        const val TRY_MS = 30_000L
        /** RL-3: between tries neither sending nor collecting; never given up. */
        val WAITS_MS = longArrayOf(30_000, 60_000, 300_000)
    }

    private class Asked(val slot: Slot, val tag: Any, val context: SealContext, val up: RelayUp, var sent: Boolean = false)

    private val asked = LinkedHashMap<Slot, Asked>()
    private val ack = LinkedHashSet<String>()
    private var tryFrom: Long? = null
    private var waits = 0
    private var waitUntil: Long? = null
    private var stamp = phone.bootId()

    /** Messages that could not be opened, since the start; only counted (RL-3). */
    var dropped = 0
        private set

    /** The last question was answered: the relay works now. */
    @Volatile var live = false
        private set

    fun reset() {
        asked.clear(); ack.clear(); tryFrom = null; waits = 0; waitUntil = null; live = false
    }

    /** false = in a wait of RL-3. */
    fun open(): Boolean {
        val until = waitUntil ?: return true
        if (phone.elapsed() < until && phone.bootId() == stamp) return false
        waitUntil = null
        tryFrom = null
        asked.values.forEach { it.sent = false } // the same question under the same id: the hub answers it again, and runs it once
        return true
    }

    fun waiting(slot: Slot): Boolean = asked.containsKey(slot)

    /** A new question; one of the same kind that still waits is given up (a newer `my-trips`, RL-6). */
    fun ask(deviceId: String, key: RelayKey, slot: Slot, tag: Any, envelope: JSONObject) {
        val context = SealContext(deviceId, key.keyId, SealContext.UP, newId())
        val sealed = Seal.seal(key.key, context, envelope.toString().toByteArray())
        asked[slot] = Asked(slot, tag, context, RelayUp(slot, context.msgId, key.keyId, sealed))
    }

    /** Sends what is new, collects what is there. Empty = nothing yet. */
    fun exchange(key: RelayKey): List<Got> {
        if (!open() || asked.isEmpty()) return emptyList()
        val got = ArrayList<Got>()
        val questions: List<Asked?> = asked.values.filter { !it.sent }.ifEmpty { listOf(null) }
        for (q in questions) {
            val acks = ack.toList()
            when (val r = relay.call(key, q?.up, acks)) {
                RelayReply.Offline -> { tryFrom = null; return got }
                RelayReply.NoAnswer -> { giveUpForNow(); return got }
                is RelayReply.Down -> {
                    ack.removeAll(acks.toSet())
                    q?.sent = true
                    r.messages.forEach { take(key, it)?.let(got::add) }
                }
            }
        }
        val now = phone.elapsed()
        if (got.isNotEmpty()) {
            waits = 0
            live = true
            tryFrom = now
        } else if (asked.isNotEmpty() && now - (tryFrom ?: now.also { tryFrom = it }) >= TRY_MS) {
            giveUpForNow()
        }
        return got
    }

    /** The time until [exchange] has something to do; null = nothing is asked. */
    fun nextMs(): Long? = when {
        waitUntil != null -> (waitUntil!! - phone.elapsed()).coerceAtLeast(0)
        asked.isEmpty() -> null
        else -> COLLECT_MS
    }

    private fun take(key: RelayKey, m: RelayDown): Got? {
        ack += m.msgId
        val q = asked.values.firstOrNull { it.context.msgId == m.msgId } ?: return null // of a question given up, or from before a restart
        if (m.sealed == null) {
            asked.remove(q.slot)
            return Got(q.slot, q.tag, null)
        }
        val plain = Seal.open(key.key, q.context.copy(direction = SealContext.DOWN), m.sealed)
        val answer = try {
            JSONObject(String(plain!!)).let { HubAnswer.of(it.getInt("status"), it.opt("body")?.toString(), 0, 0) }
        } catch (_: Exception) {
            dropped++
            return null
        }
        asked.remove(q.slot)
        return Got(q.slot, q.tag, answer)
    }

    private fun giveUpForNow() {
        live = false
        stamp = phone.bootId()
        waitUntil = phone.elapsed() + WAITS_MS[minOf(waits, WAITS_MS.size - 1)]
        waits++
    }
}

/** RL-2: the envelope names a call; it holds no path, method or header. The hub's table is apps/hub/src/rider-relay/worker.ts. */
object RelayRequests {
    fun myTrips(p: Pairing, session: String): JSONObject = envelope("my-trips", p, session)

    fun command(t: Tap, p: Pairing, session: String, at: Long): JSONObject =
        envelope(Commands.path(t.type), p, session).put("queued_at", at).put("body", HubRequests.commandBody(t, p, at))

    /** §6.9: the device token is enough. */
    fun track(p: Pairing, body: JSONObject): JSONObject = envelope("track", p, null).put("body", body)

    private fun envelope(call: String, p: Pairing, session: String?): JSONObject =
        JSONObject().put("call", call).put("device_token", p.deviceToken).put("session_token", session)
}

object RelayWire {
    /** `{ data: { down: [{ msg_id, key_id, sealed } | { msg_id, error: 'unknown_key' }] } }`. Throws on anything else. */
    fun down(body: String): List<RelayDown> = JSONObject(body).getJSONObject("data").getJSONArray("down").objects().map {
        RelayDown(it.getString("msg_id"), if (it.str("error") == "unknown_key") null else B64.decode(it.getString("sealed")) ?: ByteArray(0))
    }
}
