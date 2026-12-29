package pos.rider

/** The hub's commands a rider's tap becomes. */
object Commands {
    const val DELIVERED = "MarkDeliveryDelivered"
    const val CAME_BACK = "MarkDeliveryCameBack"
    const val DOOR_PAYMENT = "RecordDoorPayment"

    /** `mark-delivery-delivered`: the last part of its route, and its name on the relay. */
    fun path(type: String) = type.replace(Regex("(?<=[a-z])(?=[A-Z])"), "-").lowercase()
}

/** What a card may say about a tap: never a name, phone, address, note or number. */
data class TapCard(
    val tokenLabel: String, val what: String, val amountMinor: Long?,
    /** "JazzCash", with [what] = `door`. */
    val mode: String? = null,
)

/**
 * One queued command. [sendAfter] and [retryAt] are on the running clock of the boot [timerBoot].
 * [tapId] joins the commands of one tap: the command_id of its outcome.
 */
data class Tap(
    val seq: Long,
    val commandId: String,
    val tapId: String,
    val staffId: String,
    val orderId: String,
    val tripId: String,
    val type: String,
    val payload: String,
    val card: TapCard,
    val stamp: Stamp,
    val sendAfter: Long,
    val fails: Int,
    val retryAt: Long,
    val timerBoot: Int,
) {
    /** The running clock starts again at a reboot: a wait set before it is over, or it could last for days. */
    fun onBoot(bootId: Int): Tap = if (timerBoot == bootId) this else copy(sendAfter = 0, retryAt = 0, timerBoot = bootId)

    /** Of a [Commands.DOOR_PAYMENT]: the id this phone gave the payment. */
    val doorPaymentId: String? get() = if (type == Commands.DOOR_PAYMENT) org.json.JSONObject(payload).getString("door_payment_id") else null

    /** RS-4: it goes on being tried, but holds up neither other orders nor the sign-out. */
    val stuck: Boolean get() = fails >= QueuePlan.STUCK_FAILS
}

sealed class Next {
    data object Idle : Next()
    data class Wait(val until: Long) : Next()
    data class Send(val tap: Tap) : Next()
}

/** 12r RS-4: the rider's own taps, oldest first, one at a time. */
object QueuePlan {
    const val STUCK_FAILS = 5
    const val STUCK_RETRY_MS = 5 * 60_000L

    /** [rows] after [Tap.onBoot]; [now] = the running clock. */
    fun next(rows: List<Tap>, signedInStaff: String?, now: Long): Next {
        val held = HashSet<String>()
        for (r in rows.filter { it.staffId == signedInStaff }.sortedBy { it.seq }) {
            if (r.sendAfter > now) return Next.Wait(r.sendAfter) // the 10 s of Undo; later taps wait too: the order is kept
            if (r.orderId in held) continue
            if (r.stuck && r.retryAt > now) {
                held += r.orderId
                continue
            }
            return Next.Send(r)
        }
        return Next.Idle
    }

    /** After a Retry answer: only a server error counts, never "no network" or a waiting answer. */
    fun failed(t: Tap, status: Int?, now: Long, bootId: Int): Tap {
        if (status == null || status !in 500..599) return t
        val fails = t.fails + 1
        return t.copy(fails = fails, retryAt = if (fails >= STUCK_FAILS) now + STUCK_RETRY_MS else t.retryAt, timerBoot = bootId)
    }
}
