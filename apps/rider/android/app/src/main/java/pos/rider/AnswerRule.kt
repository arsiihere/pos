package pos.rider

/** What the phone does with an answer to a tap. */
sealed class Outcome {
    /** The tap is done. */
    data object Done : Outcome()
    /** The tap stays and is sent again. */
    data object Retry : Outcome()
    /** The session ended: the tap stays and waits for the PIN. */
    data object NeedPin : Outcome()
    data object Revoked : Outcome()
    /** Final: the tap leaves the queue, a card stays. */
    data class Refused(val code: String?) : Outcome()
}

/** 12r RC-3. The code is read before the status: a session answer is 401 or 403 by route. */
object AnswerRule {
    private val WAIT = setOf("GUEST_NETWORK_FORBIDDEN", "HUB_NOT_PROVISIONED", "HOST_NOT_ALLOWED")
    private val PIN = setOf("SESSION_EXPIRED", "SESSION_INVALID")
    private val REVOKED = setOf("DEVICE_REVOKED", "DEVICE_TOKEN_INVALID")

    /** [status] null = no answer. */
    fun of(status: Int?, code: String?): Outcome = when {
        status == null -> Outcome.Retry
        status in 200..299 -> Outcome.Done
        code in PIN -> Outcome.NeedPin
        code in REVOKED -> Outcome.Revoked
        code in WAIT || status == 426 || status == 429 -> Outcome.Retry
        status in 400..499 -> Outcome.Refused(code)
        else -> Outcome.Retry
    }
}
