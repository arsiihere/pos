package pos.rider

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** 12r §3.10: when the road is recorded, how often, and the gaps. */
class TrackerTest {
    private val store = MemStore()
    private val phone = FakePhone()
    private var ids = 0
    private fun make() = Tracker(store, phone, { "C${++ids}" }) { it.wall }
    private var gps = make()
    private var env = GpsEnv(onScreen = true, location = true, switchedOn = true, saver = false)
    private var staff: String? = "A"
    private var wifi = false
    private val hour = 3_600_000L

    @Before fun onATrip() {
        store.set(Prefs.LOCATION_TOLD, "1"); store.set(Tracker.ON, "1")
        store.saveTrips(listOf(trip("T1", stop("D11"), stop("D12"), dispatchedAt = phone.wall)))
    }

    private fun step() = gps.step(staff, wifi, env)
    private fun fix(lat: Double = 31.5, tapless: Boolean = true) = gps.onFix(Fix(lat, 74.3, 5f, 3.14159f, false), phone.stamp()).also { tapless.hashCode() }
    private fun ride(ms: Long, every: Long = 15_000, moving: Boolean = true) {
        var t = 0L
        while (t < ms) { phone.pass(every); t += every; step(); fix(if (moving) 31.5 + phone.elapsed / 1e8 else 31.5) }
    }
    private fun outcome(order: String, state: String = "delivered_here") =
        store.saveTrips(store.trips().map { t -> t.copy(stops = t.stops.map { if (it.orderId == order) it.copy(state = state) else it }) })
    private fun gaps() = store.track().filter { it.reason != null }.map { Triple(it.reason, (it.to!!.wall - it.at.wall) / 1_000, it.tripId) }
    private fun points() = store.track().count { it.fix != null }

    // ---- GT-1, GT-6 – GT-8: when

    @Test fun nothingWithoutTheSettingOrBeforeHeWasTold() {
        store.set(Tracker.ON, null)
        assertEquals(Gps.Off, step())
        store.set(Tracker.ON, "1"); store.set(Prefs.LOCATION_TOLD, null)
        assertEquals(Gps.Off, step())
        assertFalse(fix())
        phone.pass(hour); step()
        assertTrue("not even a gap", store.track().isEmpty())
    }

    @Test fun onlyDuringATripOfTheSignedInRider() {
        assertEquals(Gps.On(15_000), step())
        staff = "B"
        assertEquals("another person signed in", Gps.Off, step())
        staff = null
        assertEquals("signed out", Gps.Off, step())
        staff = "A"
        store.saveTrips(emptyList())
        assertEquals(Gps.Off, step())
        assertEquals(0, points())
    }

    @Test fun backOnTheStaffWifiWithEveryStopDone() {
        step(); outcome("D11")
        wifi = true
        assertTrue("one stop is still out", step() is Gps.On)
        wifi = false; outcome("D12")
        assertTrue("on his way back", step() is Gps.On)
        wifi = true
        assertEquals(Gps.Off, step())
        wifi = false
        assertEquals("and it does not start again", Gps.Off, step())
    }

    @Test fun anHourAfterTheLastOutcome() {
        step(); outcome("D11"); outcome("D12"); step()
        phone.pass(hour - 1); assertTrue(step() is Gps.On)
        phone.pass(1); assertEquals(Gps.Off, step())
    }

    @Test fun fourHoursAfterDispatchWithAForgottenTap() {
        step(); outcome("D11")
        phone.pass(4 * hour - 1); assertTrue(step() is Gps.On)
        phone.pass(1); assertEquals(Gps.Off, step())
        assertFalse(fix())
    }

    @Test fun hisNewestOpenTrip() {
        step(); ride(60_000)
        store.saveTrips(store.trips() + trip("T2", stop("D13"), dispatchedAt = phone.wall))
        ride(30_000)
        assertEquals(setOf("T1", "T2"), store.track().map { it.tripId }.toSet())
        assertEquals("T2", store.track().last().tripId)
        outcome("D13"); step()
        assertEquals("T2 is done, not over", "T2", run { ride(15_000); store.track().last().tripId })
    }

    // ---- GT-2: the start

    @Test fun itStartsOnlyOnTheScreen_thenGoesOnInThePocket() {
        env = env.copy(onScreen = false)
        assertEquals(Gps.Wait, step())
        env = env.copy(onScreen = true)
        assertTrue(step() is Gps.On)
        env = env.copy(onScreen = false)
        assertTrue(step() is Gps.On)
    }

    @Test fun killedInThePocket_theGapSaysSo() {
        step(); ride(60_000)
        phone.pass(300_000)
        gps = make(); env = env.copy(onScreen = false)
        assertEquals(Gps.Wait, step())
        phone.pass(300_000)
        env = env.copy(onScreen = true); step()
        phone.pass(10_000); fix()
        assertEquals(listOf(Triple("app_closed", 610L, "T1")), gaps())
    }

    @Test fun afterARebootTheGapHasTheRightLength() {
        step(); ride(60_000)
        phone.boot = 8; phone.elapsed = 20_000; phone.wall += 240_000
        gps = make(); step(); fix()
        assertEquals(listOf(Triple("app_closed", 240L, "T1")), gaps())
        assertEquals(5, points())
    }

    // ---- GT-3: how often

    @Test fun every15sMoving_every60sStill() {
        step(); ride(120_000)
        assertEquals(Gps.On(15_000), step())
        val moving = points()
        assertEquals(8, moving)
        ride(300_000, moving = false)
        assertEquals(Gps.On(60_000), step())
        assertTrue("${points() - moving}", points() - moving in 5..10)
    }

    @Test fun aTapGetsOneExtraPointWithItsId() {
        step(); ride(300_000, moving = false)
        val before = points()
        gps.onTap("c9")
        assertEquals("the next fix, at once", Gps.On(0), step())
        phone.pass(2_000); assertTrue(fix())
        assertEquals(before + 1, points())
        assertEquals("c9", store.track().last().tap)
        assertEquals(Gps.On(60_000), step())
        gps.onTap("c10"); gps.onUndo("c10")
        assertEquals(Gps.On(60_000), step())
    }

    /** §6.9, word for word: apps/client/e2e/12r-rider.spec.ts sends this very chunk to a real hub. */
    @Test fun aChunkAsTheHubReadsIt() {
        val at = Stamp(phone.elapsed, phone.boot, 1_798_500_000_000)
        store.addTrack(TrackRow(0, "T1", "A", at, null, Fix(31.5204149, 74.3587111, 12.4f, 4.26f, true), "C1", null))
        store.addTrack(TrackRow(0, "T1", "A", at, null, Fix(31.52, 74.36, 8f, null, false), null, null))
        store.addTrack(TrackRow(0, "T1", "A", at, at.copy(wall = at.wall + 5_000), null, null, "no_gps"))
        val body = JSONObject(gps.batch(1).single().body)
        assertEquals(setOf("chunk_id", "trip_id", "staff_id", "points", "gaps"), body.keys().asSequence().toSet())
        assertEquals(listOf("T1", "A"), listOf(body.getString("trip_id"), body.getString("staff_id")))
        val (one, two) = body.getJSONArray("points").objects()
        assertSameJson("""{"t":1798500000000,"lat":31.52041,"lng":74.35871,"acc":12,"spd":4.3,"mock":true,"tap":"C1"}""", one)
        assertSameJson("""{"t":1798500000000,"lat":31.52,"lng":74.36,"acc":8}""", two)
        assertSameJson("""{"from":1798500000000,"to":1798500005000,"reason":"no_gps"}""", body.getJSONArray("gaps").objects().single())
    }

    // ---- GT-4: gaps

    @Test fun theReasonOfASilence() {
        fun silence(e: GpsEnv, first: GpsEnv = env): String? {
            store.removeTrack(store.track().map { it.seq })
            fix(); phone.pass(60_000); gps.step(staff, wifi, e); phone.pass(90_000); gps.step(staff, wifi, first); fix()
            return gaps().singleOrNull()?.first
        }
        step(); phone.pass(15_000)
        assertEquals("no_gps", silence(env))
        assertEquals("location_off", silence(env.copy(switchedOn = false)))
        assertEquals("location_off", silence(env.copy(location = false)))
        assertEquals("battery_saver", silence(env.copy(saver = true)))
    }

    @Test fun twoMinutesAreNoGap() {
        step(); phone.pass(15_000); fix()
        phone.pass(120_000); step(); fix()
        assertTrue(gaps().isEmpty())
        phone.pass(120_001); step(); fix()
        assertEquals(1, gaps().size)
    }

    @Test fun locationRefusedTheWholeTrip_isOneGap_andBlocksNothing() {
        env = env.copy(location = false)
        repeat(20) { assertEquals(Gps.Off, step()); phone.pass(60_000) }
        outcome("D11"); outcome("D12"); wifi = true; step()
        assertEquals(listOf(Triple("location_off", 1_200L, "T1")), gaps())
        assertEquals(0, points())
    }

    /** QA R-83 (GT-4, GT-6, GL-1): the board says why while he is out, not only when it is over. */
    @Test fun anOpenSilenceIsReportedWhileItLasts() {
        fun told(): JSONObject? = gps.batch(5).singleOrNull()?.let { c ->
            val b = JSONObject(c.body)
            assertEquals(listOf("T1", "A", 0), listOf(b.getString("trip_id"), b.getString("staff_id"), b.getJSONArray("points").length()))
            gps.settled(listOf(c.chunkId))
            b.getJSONArray("gaps").objects().single()
        }
        env = env.copy(location = false)
        val from = phone.wall
        step(); phone.pass(120_000); step()
        assertEquals("2 min are no gap", null, told())
        phone.pass(15_000); step()
        assertSameJson("""{"from":$from,"to":${phone.wall},"reason":"location_off"}""", told()!!)
        phone.pass(45_000); step()
        assertEquals("once a minute", null, told())
        phone.pass(15_000); step()
        assertSameJson("""{"from":$from,"to":${phone.wall},"reason":"location_off"}""", told()!!)
        env = env.copy(location = true); step(); phone.pass(1_000); fix()
        assertEquals("over: the whole silence, once more", listOf(Triple("location_off", 196L, "T1")), gaps())
    }

    /** Without a path nothing piles up, and after GT-1's end nothing is reported. */
    @Test fun oneReportWaitsAtMost_andNoneAfterFourHours() {
        env = env.copy(location = false); step()
        repeat(30) { phone.pass(60_000); step(); gps.batch(5) }
        assertEquals(1, gps.batch(5).size)
        gps.settled(gps.batch(5).map { it.chunkId })
        phone.pass(4 * hour)
        assertTrue(gps.batch(5).isEmpty())
    }

    // ---- GT-5: chunks

    @Test fun aChunkIsOneTripInTimeOrder_100RowsAtMost_theNewestFirst() {
        step(); ride(250 * 15_000)
        val first = gps.batch(5)
        assertEquals(listOf(100, 100, 50), first.map { JSONObject(it.body).getJSONArray("points").length() })
        val b = JSONObject(first[0].body)
        assertEquals(listOf("T1", "A", first[0].chunkId), listOf("trip_id", "staff_id", "chunk_id").map { b.getString(it) })
        val t = b.getJSONArray("points").objects().map { it.getLong("t") }
        assertEquals(t.sorted(), t)
        assertEquals("the newest point is in the first chunk", phone.wall, t.last())
        assertEquals("made once", first, gps.batch(5))
        gps.settled(first.take(1).map { it.chunkId })
        assertEquals(first.drop(1), gps.batch(5))
        ride(30_000)
        assertEquals(2, JSONObject(gps.batch(1).single().body).getJSONArray("points").length())
    }

    @Test fun aPointAsTheHubReadsIt() {
        step(); phone.pass(15_000)
        gps.onTap("c1")
        gps.onFix(Fix(31.5204123, 74.3587456, 12.6f, 4.26f, true), phone.stamp())
        phone.pass(15_000); gps.onFix(Fix(31.6, 74.4, 5f, null, false), phone.stamp())
        val p = JSONObject(gps.batch(1).single().body).getJSONArray("points")
        assertSameJson("""{"t":${phone.wall - 15_000},"lat":31.52041,"lng":74.35875,"acc":13,"spd":4.3,"mock":true,"tap":"c1"}""", p.getJSONObject(0))
        assertSameJson("""{"t":${phone.wall},"lat":31.6,"lng":74.4,"acc":5}""", p.getJSONObject(1))
    }

    @Test fun sevenDaysAtMost() {
        step(); ride(60_000); gps.batch(1); ride(30_000)
        phone.pass(7 * 24 * hour + 60_000)
        assertTrue(gps.batch(5).isEmpty())
        assertFalse(gps.hasBacklog())
    }
}
