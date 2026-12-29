package pos.rider

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

/** The cards of RC-3, §3.9 (a revoked phone) and RS-6: facts for the screens to word, never customer details. */
class CardsTest {
    @Test fun aRefusedTap() {
        val o = JSONObject(Cards.refused(tap(1, "D12"), HubAnswer(409, "DELIVERY_STATE_CHANGED", JSONObject("""{"state":"delivered"}"""), null, 0, 0), 77))
        assertEquals(listOf("refused", "DELIVERY_STATE_CHANGED", "delivered"), listOf("kind", "code", "state").map { o.getString(it) })
        assertEquals(77L, o.getLong("at"))
        assertEquals(TapCard("D12", "cash", 174_000), Cards.tapCard(o.getJSONObject("tap")))
        assertFalse(JSONObject(Cards.refused(tap(1, "D12"), HubAnswer(403, "PERMISSION_DENIED", null, null, 0, 0), 77)).has("state"))
    }

    @Test fun tapsThatWereNeverSent() {
        val o = JSONObject(Cards.notSent("Owais", listOf(tap(1, "D11"), tap(2, "D12").copy(card = TapCard("D12", "came_back", null)))))
        assertEquals("not_sent", o.getString("kind"))
        assertEquals("Owais", o.getString("rider"))
        assertEquals(listOf(TapCard("D11", "cash", 174_000), TapCard("D12", "came_back", null)), o.optJSONArray("taps").objects().map(Cards::tapCard))
        assertFalse(JSONObject(Cards.notSent(null, listOf(tap(1, "D11")))).has("rider"))
    }
}
