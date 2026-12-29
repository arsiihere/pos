package pos.rider

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 12r RP-1: address → /health → request → code → approved. */
class PairFlowTest {
    private val store = MemStore()
    private val secrets = MemSecrets()
    private val vault = Vault(secrets)
    private var wifi: Long? = 1L
    private val calls = ArrayList<Pair<String, HubRequest>>()
    private var health = ok("""{"status":"ready","provisioned":true,"hub_version":"1.0","branch_id":"BR1"}""")
    private var created = ok("""{"request_id":"R1","poll_secret":"ps","display_code":"K7M2QX","expires_at":1}""")
    private var polled = ok("""{"status":"pending"}""")
    private val flow = flow()

    private fun flow() = PairFlow(vault, store, { origin -> HubCall { r, _ ->
        calls += origin to r
        when { r.path == "/health" -> health; r.method == "POST" -> created; else -> polled }
    } }, { wifi }) { _, _ -> }

    private fun ok(data: String) = HubAnswer.of(200, """{"data":$data}""", 0, 0)
    private fun no(status: Int, code: String) = HubAnswer.of(status, """{"error":{"code":"$code","details":{}}}""", 0, 0)
    private fun approved(type: String = "rider", token: String = "\"dt\"") =
        ok("""{"status":"approved","device_id":"DEV1","device_token":$token,"device_type":"$type","tenant_id":"TEN","branch_id":"BR1"}""")
    private val origin = "http://192.168.1.10:3000"

    @Test fun theWholeWay() {
        assertNull(flow.setHub("192.168.1.10:3000"))
        assertEquals(origin, store.get(Prefs.HUB))
        assertNull(flow.start("Owais phone"))
        val body = JSONObject(calls.last().second.body!!)
        assertEquals(listOf("Owais phone", "rider"), listOf(body.getString("device_name"), body.getString("hardware_hint")))
        assertEquals("K7M2QX", flow.code)
        assertTrue(flow.poll())
        assertNull(vault.pairing)
        polled = approved()
        assertFalse("asked no more", flow.poll())
        assertEquals("ps", calls.last().second.headers["X-Poll-Secret"])
        assertEquals(Pairing(origin, "DEV1", "dt", "TEN", "BR1"), vault.pairing)
        assertNull(flow.code); assertNull(flow.error)
        assertTrue(calls.all { it.first == origin })
    }

    @Test fun theAddressIsCheckedBeforeItIsKept() {
        fun why(address: String, answer: HubAnswer = health): String? { health = answer; return flow.setHub(address) }
        assertEquals("bad_address", why("192.168.1.10"))
        assertTrue(calls.isEmpty())
        assertEquals("no_hub", why("192.168.1.10:3000", HubAnswer.none(0, 0)))
        assertEquals("guest", why("192.168.1.10:3000", ok("""{"status":"ready"}""")))
        assertEquals("not_pos", why("192.168.1.10:3000", ok("""{"hello":1,"status":"ready"}""")))
        assertEquals("host_not_allowed", why("192.168.1.10:3000", no(403, "HOST_NOT_ALLOWED")))
        assertEquals("starting", why("192.168.1.10:3000", ok("""{"status":"starting","provisioned":true,"hub_version":"1"}""")))
        assertEquals("starting", why("192.168.1.10:3000", ok("""{"status":"ready","provisioned":false,"hub_version":"1"}""")))
        wifi = null
        assertEquals("no_wifi", why("192.168.1.10:3000"))
        assertNull(store.get(Prefs.HUB))
    }

    @Test fun anApprovalAsAnotherKindIsRefused() {
        flow.setHub(origin); flow.start("x")
        polled = approved(type = "tablet")
        assertFalse(flow.poll())
        assertNull(vault.pairing)
        assertEquals("not_rider", flow.error)
        assertNull(flow.code)
        assertFalse("its token is not kept", secrets.map.values.any { it.contains("dt") })
        assertNull("he may ask again", flow.start("x"))
        assertNull(flow.error)
    }

    @Test fun anExpiredCode() {
        flow.setHub(origin); flow.start("x")
        polled = no(404, "PAIRING_REQUEST_NOT_FOUND")
        assertFalse(flow.poll())
        assertEquals("expired", flow.error)
        flow.start("x")
        polled = approved(token = "null") // fetched too late: the hub has forgotten it
        assertFalse(flow.poll())
        assertEquals("expired", flow.error)
        assertNull(vault.pairing)
    }

    @Test fun noAnswerKeepsAsking() {
        flow.setHub(origin); flow.start("x")
        for (a in listOf(HubAnswer.none(0, 0), no(503, "SERVICE_UNAVAILABLE"))) { polled = a; assertTrue(flow.poll()) }
        wifi = null
        assertTrue(flow.poll())
        assertEquals("K7M2QX", flow.code)
    }

    @Test fun theCodeSurvivesTheAppBeingKilled() {
        flow.setHub(origin); flow.start("x")
        val again = flow()
        assertEquals("K7M2QX", again.code)
        polled = approved()
        assertFalse(again.poll())
        assertEquals("DEV1", vault.pairing!!.deviceId)
    }

    @Test fun startAnswersWhyNot() {
        assertEquals("no_hub", flow.start("x"))
        flow.setHub(origin)
        created = no(429, "IP_LOCKED_OUT")
        assertEquals("IP_LOCKED_OUT", flow.start("x"))
        created = HubAnswer.none(0, 0)
        assertEquals("no_hub", flow.start("x"))
        assertNull(flow.code)
        assertFalse(flow.poll())
    }

    @Test fun aPairedPhoneMayFollowItsHubToANewAddress_neverToAnotherBranch() {
        vault.pairing = Pairing(origin, "DEV1", "dt", "TEN", "BR1")
        assertEquals("already_paired", flow.start("x"))
        assertNull(flow.setHub("192.168.1.77:3000"))
        assertEquals("http://192.168.1.77:3000", vault.pairing!!.origin)
        health = ok("""{"status":"ready","provisioned":true,"hub_version":"1","branch_id":"BR2"}""")
        assertEquals("other_branch", flow.setHub("192.168.1.88:3000"))
        assertEquals("http://192.168.1.77:3000", vault.pairing!!.origin)
        assertTrue("no token to find out", calls.all { it.second.headers.isEmpty() })
    }
}
