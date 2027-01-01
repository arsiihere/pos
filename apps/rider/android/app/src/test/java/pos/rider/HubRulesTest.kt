package pos.rider

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 12r RA-7, RA-9: where a call may go, what it carries, and when a token may be sent at all. */
class HubRulesTest {
    private val pairing = Pairing("http://192.168.1.10:3000", "DEV1", "dtoken", "TEN", "BR1")

    @Test fun onlyThePairedAddress() {
        assertEquals("http://192.168.1.10:3000/health", HubUrl.of("http://192.168.1.10:3000", "/health"))
        for (path in listOf("", "health", "//evil.example/x", "@evil.example/", ":80/x", "/a\\b", "http://evil.example/"))
            assertNull(path, HubUrl.of("http://192.168.1.10:3000", path))
        for (origin in listOf(null, "", "192.168.1.10:3000", "https://192.168.1.10:3000", "http://192.168.1.10", "http://u@192.168.1.10:3000", "http://192.168.1.10:3000/x"))
            assertNull(origin, HubUrl.of(origin, "/health"))
    }

    @Test fun theAddressAsHeTypesIt() {
        for (t in listOf("192.168.1.10:3000", " http://192.168.1.10:3000/ ")) assertEquals("http://192.168.1.10:3000", HubUrl.typed(t))
        for (t in listOf(null, "", "192.168.1.10", "https://192.168.1.10:3000", "a b:3000")) assertNull(t, HubUrl.typed(t))
    }

    @Test fun healthCarriesNoToken() = assertTrue(HubRequests.health().headers.isEmpty())

    @Test fun noCallCarriesAClientVersion() {
        val all = listOf(
            HubRequests.health(), HubRequests.roster(pairing), HubRequests.myTrips(pairing, "s"), HubRequests.logout(pairing, "s"),
            HubRequests.pin(pairing, "A", "1234", false), PairRequests.create("x"), PairRequests.poll("R", "s"), HubRequests.latestApk(pairing), HubRequests.apk(pairing, 7), HubRequests.command(tap(1, "D11"), pairing, "s", 5),
        )
        for (r in all) assertFalse(r.path, r.headers.keys.any { it.equals("X-Client-Version", ignoreCase = true) })
    }

    @Test fun theEnvelopeOfATap() {
        val t = tap(1, "D11", payload = """{"order_id":"D11","trip_id":"T1","rider_said":"cash"}""")
        val r = HubRequests.command(t, pairing, "stoken", 1_798_500_000_123)
        assertEquals("POST", r.method)
        assertEquals("/commands/mark-delivery-delivered", r.path)
        assertEquals(mapOf("Authorization" to "Bearer dtoken", "X-Session-Token" to "stoken", "X-Queued-At" to "1798500000123"), r.headers)
        val b = JSONObject(r.body!!)
        assertEquals(setOf("command_id", "command_type", "tenant_id", "branch_id", "device_id", "actor_id", "occurred_at", "payload"), b.keys().asSequence().toSet())
        assertEquals(listOf("c1", "MarkDeliveryDelivered", "TEN", "BR1", "DEV1", "A"),
            listOf("command_id", "command_type", "tenant_id", "branch_id", "device_id", "actor_id").map { b.getString(it) })
        assertEquals(1_798_500_000_123, b.getLong("occurred_at"))
        assertEquals("cash", b.getJSONObject("payload").getString("rider_said"))
        assertEquals("/commands/mark-delivery-came-back", HubRequests.command(tap(1, "D11", type = Commands.CAME_BACK), pairing, "s", 5).path)
    }

    private fun answer(status: Int, body: String?) = HubAnswer.of(status, body, 0, 0)

    @Test fun theHubsAnswerIsRead() {
        assertEquals("BR1", answer(200, """{"data":{"branch_id":"BR1"}}""").data!!.getString("branch_id"))
        val r = answer(409, """{"error":{"code":"DELIVERY_STATE_CHANGED","message":"x","details":{"state":"delivered"}}}""")
        assertEquals(listOf(409, "DELIVERY_STATE_CHANGED", "delivered"), listOf(r.status, r.code, r.details!!.getString("state")))
    }

    @Test fun anAnswerThatIsNotTheHubsIsNoAnswer_soNoTapLeavesOnIt() {
        for (body in listOf(null, "", "<html>Log in</html>", "{}", "[]")) {
            assertNull(answer(200, body).status)
            assertNull(answer(404, body).status)
        }
        assertEquals("a server error stays one", 502, answer(502, "<html>").status)
    }

    private fun health(branch: String?) = answer(200, if (branch == null) """{"data":{"status":"ready"}}""" else """{"data":{"status":"ready","branch_id":"$branch"}}""")

    @Test fun noTokenBeforeHealthNamesOurBranch() {
        val g = HubGate()
        assertFalse(g.open(1))
        assertFalse("another branch", g.onHealth(1, health("BR2"), "BR1"))
        assertFalse(g.open(1))
        assertFalse("the guest Wi-Fi's answer has no branch", g.onHealth(1, health(null), "BR1"))
        assertFalse("no answer", g.onHealth(1, HubAnswer.none(0, 0), "BR1"))
        assertTrue(g.onHealth(1, health("BR1"), "BR1"))
        assertTrue(g.open(1))
    }

    @Test fun askedAgainOnANewConnectionAndAfterAFailedCall() {
        val g = HubGate()
        g.onHealth(1, health("BR1"), "BR1")
        assertFalse(g.open(2))
        g.onHealth(2, health("BR1"), "BR1")
        g.onFailed()
        assertFalse(g.open(2))
    }

    @Test fun ulidsAreTheHubsShapeAndNeverRepeat() {
        val ids = List(2_000) { Ulid.next(1_798_500_000_000) }
        assertTrue(ids.all { Regex("^[0-7][0-9A-HJKMNP-TV-Z]{25}$").matches(it) })
        assertEquals(ids.size, ids.toSet().size)
        assertEquals("0000000001", Ulid.next(1).take(10))
    }
}
