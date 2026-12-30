package pos.rider

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 12r RT-1, RT-3, RL-6: the hub's trips on top of the phone's. */
class TripMergeTest {
    /** RT-4: "not cash" is known from the tap, and from the hub on a phone that did not make it. */
    @Test fun howHePaidStays() {
        val jc = PaidBy("JazzCash", "static_qr", 158_000)
        fun paid(mine: Stop, answer: Stop) = TripMerge.apply(Stored(0, listOf(trip("T1", mine))), listOf(trip("T1", answer)), emptyList(), 1, 0)!!.stored.trips[0].stops[0].paidBy
        val delivered = stop("D12", state = "delivered")
        assertEquals(jc, paid(stop("D12"), delivered.copy(paidBy = jc)))
        assertEquals("he said cash; the counter typed a wallet", jc, paid(stop("D12", state = Stop.DELIVERED_HERE, said = "cash"), delivered.copy(paidBy = jc)))
        assertEquals("the hub knows no payment: it is cash to bring", null, paid(stop("D12", state = Stop.DELIVERED_HERE).copy(paidBy = jc), delivered))
        assertEquals("a mode without a name keeps the phone's", jc, paid(stop("D12", state = Stop.DELIVERED_HERE).copy(paidBy = jc), delivered.copy(paidBy = PaidBy("", "", 158_000))))
        assertEquals(PaidBy("", "", 158_000), paid(stop("D12"), delivered.copy(paidBy = PaidBy("", "", 158_000))))
    }

    /** RT-4, v0.11 (R-01, R-05): the same cash and bags on every phone of his. */
    @Test fun theHubsWordAboutTheMoneyAndTheBag() {
        fun one(mine: Stop?, answer: Stop, taps: List<Tap> = emptyList()) =
            merge(if (mine == null) none else Stored(1, listOf(trip("T1", mine))), listOf(trip("T1", answer)), taps)!!.stored.trips.single().stops.single()
        val phone2 = one(null, stop("D11", state = "delivered", said = "cash"))
        assertEquals("a phone that made no tap", "cash", phone2.said)
        assertEquals("waiting", one(null, stop("D11", state = "came_back").copy(bag = "waiting")).bag)
        assertEquals("over what the phone remembers", "here", one(stop("D11", state = "came_back").copy(bag = "waiting"), stop("D11", state = "came_back").copy(bag = "here")).bag)
        val cash = stop("D11", state = Stop.DELIVERED_HERE, said = "cash")
        assertEquals("the counter marked it Came back: he still has that cash", "cash", one(cash, stop("D11", state = "came_back").copy(bag = "here")).said)
        val jc = PaidBy("JazzCash", "static_qr", 158_000)
        val waiting = one(cash, stop("D11", state = "delivered", said = "already_paid").copy(paidBy = jc), listOf(tap(1, "D11", trip = "T1")))
        assertEquals("his own waiting tap goes first", listOf(Stop.DELIVERED_HERE, "cash", null), listOf(waiting.state, waiting.said, waiting.paidBy))
    }

    private val now = 1_798_500_000_000L
    private fun merge(stored: Stored, answer: List<Trip>, taps: List<Tap> = emptyList(), seq: Long = stored.appliedSeq + 1) =
        TripMerge.apply(stored, answer, taps, seq, now)
    private val none = Stored(0, emptyList())

    @Test fun anOldAnswerIsDropped() {
        val s = Stored(5, listOf(trip("T1", stop("D11"))))
        assertNull(merge(s, emptyList(), seq = 5))
        assertNull(merge(s, emptyList(), seq = 4))
        assertNotNull(merge(s, emptyList(), seq = 6))
    }

    @Test fun aNewTripIsStoredAndAnnouncedOnceWithItsStops() {
        val t = trip("T1", stop("D11"), stop("D12"), stop("D13"))
        val m = merge(none, listOf(t))!!
        assertEquals(Stored(1, listOf(t)), m.stored)
        assertEquals(listOf(t), m.newTrips)
        assertTrue(merge(m.stored, listOf(t))!!.newTrips.isEmpty())
    }

    @Test fun withoutAQueuedTapTheHubsStateAndAmountsWin() {
        val s = Stored(1, listOf(trip("T1", stop("D11", state = "delivered_here"))))
        val a = stop("D11", state = "out", dues = listOf(Due("CASH", "Cash", "cash", 150_000)))
        assertEquals(listOf(a), merge(s, listOf(trip("T1", a)))!!.stored.trips.single().stops)
    }

    @Test fun aQueuedTapKeepsTheLocalState_theAmountsAreStillRefreshed() {
        val s = Stored(1, listOf(trip("T1", stop("D11", state = "delivered_here", said = "cash"))))
        val a = stop("D11", dues = listOf(Due("CASH", "Cash", "cash", 150_000)))
        val got = merge(s, listOf(trip("T1", a)), listOf(tap(1, "D11", trip = "T1")))!!.stored.trips.single().stops.single()
        assertEquals("delivered_here", got.state)
        assertEquals(150_000L, got.dues.single().dueMinor)
    }

    @Test fun aTapOfAnEarlierTripDoesNotHoldTheNewOne() {
        val got = merge(none, listOf(trip("T2", stop("D11"))), listOf(tap(1, "D11", trip = "T1")))!!
        assertEquals("out", got.stored.trips.single().stops.single().state)
    }

    @Test fun whatHeSaidStaysForCashToBring() {
        val s = Stored(1, listOf(trip("T1", stop("D11", state = "delivered_here", said = "cash"))))
        assertEquals("cash", merge(s, listOf(trip("T1", stop("D11", state = "delivered"))))!!.stored.trips.single().stops.single().said)
    }

    @Test fun anAcceptedOutcomeWipesTheCustomer() {
        for (state in listOf("delivered", "came_back", "settled")) {
            val got = merge(none, listOf(trip("T1", stop("D11", state = state))))!!.stored.trips.single().stops.single()
            assertNull(got.contact)
            assertTrue(got.items.isEmpty())
        }
    }

    @Test fun aMissingTripStaysOnlyWhileItHasQueuedTaps() {
        val s = Stored(1, listOf(trip("T1", stop("D11", state = "delivered_here")), trip("T2", stop("D12"))))
        assertEquals(listOf("T1"), merge(s, emptyList(), listOf(tap(1, "D11", trip = "T1")))!!.stored.trips.map { it.tripId })
    }

    @Test fun aStopMissingFromItsTripStaysOnlyWhileItsTapIsQueued() {
        val s = Stored(1, listOf(trip("T1", stop("D11", state = "delivered_here"), stop("D12"), stop("D13"))))
        val got = merge(s, listOf(trip("T1", stop("D13"))), listOf(tap(1, "D11", trip = "T1")))!!.stored.trips.single()
        assertEquals(setOf("D11", "D13"), got.stops.map { it.orderId }.toSet())
    }

    @Test fun twelveHoursAfterDispatchTheCustomerIsWiped() {
        val at = now - 12 * 3_600_000L
        val old = trip("T1", stop("D11"), dispatchedAt = at)
        assertNotNull(TripMerge.wipeOld(listOf(old), now - 1).single().stops.single().contact)
        val wiped = TripMerge.wipeOld(listOf(old), now).single().stops.single()
        assertNull(wiped.contact)
        assertEquals("out", wiped.state) // the stop stays, he can still mark it
        assertNull("a poll does not bring it back", merge(none, listOf(old))!!.stored.trips.single().stops.single().contact)
    }
}
