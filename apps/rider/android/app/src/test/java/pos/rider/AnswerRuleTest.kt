package pos.rider

import org.junit.Assert.assertEquals
import org.junit.Test

/** 12r RC-3, one case per answer class. */
class AnswerRuleTest {
    private fun of(status: Int?, code: String? = null) = AnswerRule.of(status, code)

    @Test fun twoHundredIsDone() {
        assertEquals(Outcome.Done, of(200))
        assertEquals(Outcome.Done, of(204))
    }

    @Test fun noAnswerAnd5xxAreRetried() {
        for (s in listOf(null, 500, 502, 503)) assertEquals(Outcome.Retry, of(s))
        assertEquals(Outcome.Retry, of(503, "SERVICE_UNAVAILABLE"))
    }

    @Test fun waitingAnswersAreRetried() {
        assertEquals(Outcome.Retry, of(426, "CLIENT_UPGRADE_REQUIRED"))
        assertEquals(Outcome.Retry, of(429, "RATE_LIMITED"))
        assertEquals(Outcome.Retry, of(403, "GUEST_NETWORK_FORBIDDEN"))
        assertEquals(Outcome.Retry, of(409, "HUB_NOT_PROVISIONED"))
        assertEquals(Outcome.Retry, of(403, "HOST_NOT_ALLOWED"))
    }

    @Test fun anEndedSessionAsksForThePin_theCodeDecidesNotTheStatus() {
        for (s in listOf(401, 403)) for (c in listOf("SESSION_EXPIRED", "SESSION_INVALID")) assertEquals(Outcome.NeedPin, of(s, c))
    }

    @Test fun aRevokedDevice() {
        for (s in listOf(401, 403)) for (c in listOf("DEVICE_REVOKED", "DEVICE_TOKEN_INVALID")) assertEquals(Outcome.Revoked, of(s, c))
    }

    @Test fun anyOther4xxIsFinal() {
        assertEquals(Outcome.Refused("DELIVERY_STATE_CHANGED"), of(409, "DELIVERY_STATE_CHANGED"))
        assertEquals(Outcome.Refused("PERMISSION_DENIED"), of(403, "PERMISSION_DENIED"))
        assertEquals(Outcome.Refused(null), of(404))
    }

    @Test fun aRedirectNeverLosesATap() = assertEquals(Outcome.Retry, of(302))
}
