package pos.rider

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** 12r RA-6, RT-5, RC-4, RC-7: what a tap writes, before the screen says "Saved". */
class TapsTest {
    private val store = MemStore()
    private val phone = FakePhone()
    private var ids = 0
    private val taps = Taps(store, phone) { "ID${++ids}" }

    private fun refused(why: String, block: () -> Unit) {
        val before = store.queue()
        try { block(); fail("expected $why") } catch (e: TapRefused) { assertEquals(why, e.why) }
        assertEquals(before, store.queue())
    }
    private fun stateOf(order: String) = store.trips().flatMap { it.stops }.single { it.orderId == order }.state

    @Test fun deliveredIsQueuedAndMarkedInOneTransaction() {
        store.saveTrips(listOf(trip("T1", stop("D11"))))
        val id = taps.deliver("D11", "cash", null)
        val row = store.queue().single()
        assertEquals(id, row.commandId)
        assertEquals(id, row.tapId)
        assertEquals(Commands.DELIVERED, row.type)
        assertSameJson("""{"order_id":"D11","trip_id":"T1","rider_said":"cash"}""", JSONObject(row.payload))
        assertEquals("A", row.staffId)
        assertEquals(Stamp(phone.elapsed, 7, phone.wall), row.stamp)
        assertEquals(phone.elapsed + 10_000, row.sendAfter)
        assertEquals(TapCard("D11", "cash", 174_000), row.card)
        assertEquals("delivered_here", stateOf("D11"))
        assertEquals("cash", store.trips()[0].stops[0].said)
        assertEquals(1, store.commits)
    }

    @Test fun aFailedWriteLeavesNothingBehind() {
        store.saveTrips(listOf(trip("T1", stop("D11"))))
        val broken = Taps(object : Store by store { override fun saveTrips(trips: List<Trip>) = error("disk full") }, phone) { "X" }
        try { broken.deliver("D11", "cash", null); fail() } catch (_: IllegalStateException) {}
        assertTrue(store.queue().isEmpty())
        assertEquals("out", stateOf("D11"))
    }

    @Test fun aPaidOrderSaysNothingAboutMoney() {
        store.saveTrips(listOf(trip("T1", stop("D11").copy(paid = true))))
        refused("bad_choice") { taps.deliver("D11", "cash", null) }
        taps.deliver("D11", null, null)
        assertFalse(JSONObject(store.queue().single().payload).has("rider_said"))
        assertNull(store.queue().single().card.amountMinor)
    }

    @Test fun alreadyPaidOnlyOnAnOrderSentAgain() {
        store.saveTrips(listOf(trip("T1", stop("D11"), stop("D12").copy(sentAgain = true))))
        refused("bad_choice") { taps.deliver("D11", "already_paid", null) }
        refused("bad_choice") { taps.deliver("D11", null, null) }
        taps.deliver("D12", "already_paid", null)
        assertEquals("already_paid", JSONObject(store.queue().single().payload).getString("rider_said"))
    }

    @Test fun theScreensCall() {
        val wallet = Due("JC", "JazzCash", "static_qr", 158_000)
        val s = stop("D11").let { it.copy(dues = it.dues + wallet, sentAgain = true) }
        store.saveTrips(listOf(trip("T1", s, stop("D12").copy(paid = true), s.copy(orderId = "D13"))))
        fun call(order: String, mode: String? = null, paid: Boolean = false, ref: String? = null, photo: String? = null) = DeliverCall(order, mode, paid, ref, photo)
        refused("not_built") { taps.deliver(call("D11", "JC"), null) }
        refused("not_built") { taps.deliver(call("D11", "CASH", ref = "123"), null) }
        refused("not_built") { taps.deliver(call("D11", "CASH", photo = "P"), null) }
        refused("bad_choice") { taps.deliver(call("D11", "NO"), null) }
        refused("bad_choice") { taps.deliver(call("D11", "CASH", paid = true), null) }
        refused("bad_choice") { taps.deliver(call("D11"), null) }
        taps.deliver(call("D11", "CASH"), null)
        taps.deliver(call("D12"), null)
        taps.deliver(call("D13", paid = true), null)
        assertEquals(listOf("cash", "delivered", "already_paid"), store.queue().map { it.card.what })
    }

    @Test fun cameBackHasAReasonAndForOtherANote() {
        store.saveTrips(listOf(trip("T1", stop("D11"), stop("D12"))))
        refused("bad_choice") { taps.cameBack("D11", "bored", null, null) }
        refused("bad_choice") { taps.cameBack("D11", "other", "  ", null) }
        refused("bad_choice") { taps.cameBack("D11", "other", "x".repeat(201), null) }
        taps.cameBack("D11", "refused", null, null)
        taps.cameBack("D12", "other", " Gate closed ", null)
        val (a, b) = store.queue().map { JSONObject(it.payload) }
        assertEquals("refused", a.getString("reason"))
        assertFalse(a.has("note"))
        assertEquals("Gate closed", b.getString("note"))
        assertTrue(a.getString("came_back_id") != store.queue()[0].commandId)
        assertEquals("came_back_here", stateOf("D11"))
        assertEquals("the card never carries the note", TapCard("D12", "came_back", null), store.queue()[1].card)
    }

    @Test fun aStopIsMarkedOnce() {
        store.saveTrips(listOf(trip("T1", stop("D11"))))
        taps.deliver("D11", "cash", null)
        refused("already_done") { taps.deliver("D11", "cash", null) }
        refused("already_done") { taps.cameBack("D11", "refused", null, null) }
        refused("not_found") { taps.deliver("D99", "cash", null) }
    }

    @Test fun anOrderSentAgainIsMarkedOnItsNewTrip() {
        store.saveTrips(listOf(trip("T1", stop("D11", state = "came_back")), trip("T2", stop("D11"), dispatchedAt = 1_798_499_500_000L)))
        taps.deliver("D11", "cash", null)
        assertEquals("T2", store.queue().single().tripId)
    }

    @Test fun theTapBelongsToTheRiderOfTheTrip_anotherSignedInRiderCannotMakeIt() {
        store.saveTrips(listOf(trip("T1", stop("D11"), staff = "A")))
        refused("other_rider") { taps.deliver("D11", "cash", signedIn = "B") }
        taps.deliver("D11", "cash", signedIn = null) // RS-2: the session ended on the road
        assertEquals("A", store.queue().single().staffId)
    }

    @Test fun undoInside10s() {
        store.saveTrips(listOf(trip("T1", stop("D11"), stop("D12"))))
        val id = taps.deliver("D11", "cash", null)
        phone.pass(9_999)
        assertTrue(taps.undo(id))
        assertTrue(store.queue().isEmpty())
        assertEquals("out", stateOf("D11"))
        assertNull(store.trips()[0].stops[0].said)
        assertFalse("twice", taps.undo(id))
    }

    @Test fun noUndoAfter10sOrAfterAReboot() {
        store.saveTrips(listOf(trip("T1", stop("D11"), stop("D12"))))
        val a = taps.deliver("D11", "cash", null)
        phone.pass(10_000)
        assertFalse(taps.undo(a))
        val b = taps.deliver("D12", "cash", null)
        phone.boot = 8; phone.elapsed = 1_000 // the running clock is far behind the stored time
        assertFalse(taps.undo(b))
        assertEquals(2, store.queue().size)
    }
}
