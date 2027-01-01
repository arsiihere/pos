package pos.rider

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 12r §8.2 `state()`: one object. The shape is apps/client/src/features/rider/native.ts `RiderState`. */
class RiderStateTest {
    private val store = MemStore()
    private val vault = Vault(MemSecrets())
    private val phone = FakePhone()
    private fun state(wifi: Boolean = true) = JSONObject(RiderState.of(store, vault, phone, if (wifi) "wifi" else "none", "expired", RiderState.Version("0.1.7", 7, UpdateState.READY), RiderState.Permissions(true, false, true, false), false).toString())

    @Test fun aNewPhone() {
        val s = state(wifi = false)
        assertEquals(setOf("tracking", "version", "permissions", "language", "network", "hub", "paired", "pairing", "people", "session", "trips", "queue", "photos", "notices", "returned", "hub_ms"), s.keys().asSequence().toSet())
        assertSameJson("""{"name":"0.1.7","code":7,"update":"ready"}""", s.getJSONObject("version"))
        assertSameJson("""{"notifications":true,"battery":false,"exact_alarms":true,"location":false}""", s.getJSONObject("permissions"))
        assertSameJson("""{"on":false,"told":false,"recording":false}""", s.getJSONObject("tracking"))
        assertEquals(listOf("en", "none"), listOf(s.getString("language"), s.getString("network")))
        assertTrue(s.isNull("hub") && s.isNull("session"))
        assertFalse(s.getBoolean("paired"))
        assertEquals("expired", s.getJSONObject("pairing").getString("error"))
        assertTrue(s.getJSONObject("pairing").isNull("code"))
    }

    /** QA R-24: his alone, also for the one who signs in after him. */
    @Test fun cashGivenBackIsHisAlone() {
        Returned.save(store, "A", JSONArray("""[{"token_label":"D26","cash_minor":174000,"at":5,"by_name":"Sana"}]"""))
        assertEquals(0, state().getJSONArray("returned").length())
        vault.session = Session("A", "Owais", "t")
        store.saveClock(ClockState(5_000, phone.bootId(), 5_000))
        assertEquals("the hub's clock, not the phone's", store.hubTime(phone.stamp()), state().getLong("hub_ms"))
        assertEquals("D26", state().getJSONArray("returned").getJSONObject(0).getString("token_label"))
        vault.session = Session("B", "Kashif", "t")
        assertEquals(0, state().getJSONArray("returned").length())
    }

    @Test fun onATrip() {
        vault.pairing = Pairing("http://192.168.1.10:3000", "DEV1", "dtoken", "TEN", "BR1")
        vault.session = Session("A", "Owais", "stoken")
        vault.pending = Pending("http://192.168.1.10:3000", "R", "psecret", "K7M2QX")
        store.set(Prefs.HUB, "http://192.168.1.10:3000"); store.set(Prefs.LANGUAGE, "ur")
        People.save(store, listOf(Person("A", "Owais")))
        store.saveTrips(listOf(trip("T1", stop("D11"), stop("D12"))))
        val id = Taps(store, phone) { Ulid.next(1) }.deliver("D11", "cash", "A")
        store.addNotice(Cards.notSent("Kashif", listOf(tap(1, "D9"))))
        store.savePhoto(Photo("P1", "A", "D12", "JC", "0412", 5, Photo.READY, null)); store.savePhoto(Photo("P2", "A", "D11", "JC", null, 5, Photo.SEND, "DP"))
        phone.pass(4_000)
        val s = state()
        assertSameJson("""{"staff_id":"A","name":"Owais","signed_in":true,"rules_read":false}""", s.getJSONObject("session"))
        assertEquals("K7M2QX", s.getJSONObject("pairing").getString("code"))
        assertEquals(listOf("wifi", "ur", "http://192.168.1.10:3000"), listOf("network", "language", "hub").map { s.getString(it) })
        val t = s.getJSONArray("trips").getJSONObject(0)
        assertEquals("A", t.getString("staff_id"))
        assertEquals(listOf("delivered_here", "out"), t.getJSONArray("stops").objects().map { it.getString("state") })
        val p = s.getJSONArray("photos").objects().single() // not the one that is on a tap already
        assertSameJson("""{"photo_id":"P1","order_id":"D12","mode_id":"JC","reference":"0412","at":5,"ready":true}""", p)
        val q = s.getJSONArray("queue").getJSONObject(0)
        assertEquals(id, q.getString("command_id"))
        assertEquals(6_000L, q.getLong("undo_ms"))
        assertFalse(q.getBoolean("stuck"))
        val n = s.getJSONArray("notices").getJSONObject(0)
        assertEquals("not_sent", n.getString("kind"))
        assertTrue(n.getLong("id") > 0)
        for (secret in listOf("dtoken", "stoken", "psecret")) assertFalse(s.toString().contains(secret))
        phone.boot = 8
        assertEquals("a reboot ends the undo", 0L, state().getJSONArray("queue").getJSONObject(0).getLong("undo_ms"))
        vault.session = Session("A", "Owais", null)
        assertFalse(state().getJSONObject("session").getBoolean("signed_in"))
    }
}
