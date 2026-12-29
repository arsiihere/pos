package pos.rider

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 12r §3.2 - §3.5, §3.9, §10.2: the service's loop against a scripted hub. */
class RiderLoopTest {
    private val store = MemStore()
    private val phone = FakePhone()
    private val vault = Vault(MemSecrets()).apply {
        pairing = Pairing("http://192.168.1.10:3000", "DEV1", "dt", "TEN", "BR1")
        session = Session("A", "Owais", "st")
    }
    private var wifi: Long? = 1L
    private val said = ArrayList<String>()
    private val logged = ArrayList<String>()
    private val idle = ArrayList<Long>()

    /** What the hub has and how it answers; every call is kept. */
    private inner class Hub : HubCall {
        val calls = ArrayList<HubRequest>()
        val connections = ArrayList<Long>()
        var branch: String? = "BR1"
        /** How far the phone's wall clock is behind the hub's. */
        var ahead = 0L
        var trips = listOf<Trip>()
        var roster = listOf("A", "B")
        var onCommand: (HubRequest) -> HubAnswer = { ok("{}") }
        var onTrips: (() -> HubAnswer)? = null
        var onPin: (JSONObject) -> HubAnswer = { ok("""{"session_token":"st2","staff_id":"${it.getString("staff_id")}","display_name":"Kashif"}""") }
        var during: () -> Unit = {}
        fun paths() = calls.map { it.path }.also { calls.clear() }
        fun sent() = calls.filter { it.path.startsWith("/commands/") }.map { JSONObject(it.body!!).getString("command_id") }

        override fun call(request: HubRequest, connection: Long): HubAnswer {
            connections += connection
            calls += request
            during()
            return when {
                request.path == "/health" -> if (branch == null) HubAnswer.none(0, 0) else ok("""{"status":"ready","branch_id":"$branch"}""")
                request.path == "/queries/staff-roster" -> ok("""{"staff":[${roster.joinToString(",") { """{"staff_id":"$it","display_name":"Name $it"}""" }}]}""")
                request.path == "/queries/my-trips" -> onTrips?.invoke() ?: ok(myTrips())
                request.path == "/auth/pin" -> onPin(JSONObject(request.body!!))
                request.path == "/auth/logout" -> ok("{}")
                else -> onCommand(request)
            }
        }
        fun myTrips() = JSONObject().put("now_ms", phone.wall() + ahead).put("trips", JSONArray(trips.map { JSONObject(TripJson.encode(it)) })).toString()
        fun ok(data: String) = HubAnswer.of(200, """{"data":$data}""", phone.elapsed(), phone.elapsed())
        fun no(status: Int, code: String, details: String = "{}") = HubAnswer.of(status, """{"error":{"code":"$code","details":$details}}""", 0, 0)
    }
    private val hub = Hub()
    private val loop = RiderLoop(store, vault, phone, hub, { wifi }, sink = object : LoopSink {
        override fun tripSaved(trip: Trip) { said += "trip ${trip.stops.size}"; assertTrue("saved before it is said", store.trips().any { it.tripId == trip.tripId }) }
        override fun pinNeeded(taps: Int) { said += "pin $taps" }
        override fun pinDone() { said += "pin done" }
    }, updates = { idle += it }) { ev, f -> logged += "$ev $f" }
    private val taps = Taps(store, phone) { Ulid.next(phone.wall()) }

    private fun saved() = said.toList().also { said.clear() }
    private fun card(i: Int = 0) = JSONObject(store.notices()[i].json)
    /** A tap whose 10 s are over. */
    private fun tapped(order: String, staff: String? = null) = taps.deliver(order, "cash", staff).also { phone.pass(Taps.UNDO_MS) }
    private fun onRoad(vararg stops: Stop, staff: String = "A") { hub.trips = listOf(trip("T1", *stops, staff = staff)); store.saveTrips(hub.trips) }

    // ---- path, token

    @Test fun aNewTripIsSavedThenAnnounced() {
        hub.trips = listOf(trip("T1", stop("D11"), stop("D12"), stop("D13")))
        val t = loop.tick()
        assertEquals(listOf("/health", "/queries/my-trips"), hub.paths())
        assertEquals(listOf("trip 3"), saved())
        assertEquals(hub.trips, store.trips())
        assertEquals(Tick(running = true, nextMs = 10_000, locks = true, onWifi = true), t)
        loop.tick()
        assertEquals("health once per connection", listOf("/queries/my-trips"), hub.paths())
        assertTrue(saved().isEmpty())
    }

    @Test fun noTokenLeavesWhenHealthNamesAnotherBranchOrNobodyAnswers() {
        onRoad(stop("D11")); tapped("D11")
        for (b in listOf("BR2", null)) {
            hub.branch = b
            assertEquals(Tick(running = true, nextMs = 15_000, locks = true, onWifi = false), loop.tick())
        }
        assertEquals(listOf("/health", "/health"), hub.calls.map { it.path })
        assertTrue(hub.calls.all { it.headers.isEmpty() })
        assertEquals(1, store.queue().size)
    }

    @Test fun withoutWifiNothingIsCalled() {
        wifi = null
        assertEquals(Tick(running = true, nextMs = 15_000, locks = false, onWifi = false), loop.tick())
        assertTrue(hub.calls.isEmpty())
    }

    @Test fun healthIsAskedAgainOnANewConnectionAndAfterAFailedCall() {
        loop.tick(); hub.paths()
        wifi = 2
        loop.tick()
        assertEquals("/health", hub.paths().first())
        hub.onTrips = { HubAnswer.none(0, 0) }
        loop.tick(); hub.paths(); hub.onTrips = null
        loop.tick()
        assertEquals("/health", hub.paths().first())
    }

    // ---- taps

    @Test fun tapsGoOldestFirstBeforeTheTripsAreRead() {
        onRoad(stop("D11"), stop("D12"))
        val a = tapped("D11"); val b = tapped("D12")
        loop.tick()
        assertEquals(listOf(a, b), hub.sent())
        assertEquals("/queries/my-trips", hub.paths().last())
        assertTrue(store.queue().isEmpty())
    }

    @Test fun aTapInItsUndoTimeWaits_andWakesTheLoopWhenItIsOver() {
        onRoad(stop("D11"))
        taps.deliver("D11", "cash", null)
        phone.pass(4_000)
        val t = loop.tick()
        assertTrue(hub.sent().isEmpty())
        assertEquals(6_000L, t.nextMs)
        assertEquals("the hub still says out", "delivered_here", store.trips()[0].stops[0].state)
    }

    @Test fun aLostAnswerIsSentAgainWithTheSameIdAndTheTapsOwnTime() {
        onRoad(stop("D11"))
        hub.ahead = 3_600_000
        loop.tick() // the clock is known
        val at = phone.wall + 3_600_000
        val id = tapped("D11")
        hub.onCommand = { HubAnswer.none(0, 0) }
        loop.tick()
        assertEquals("stops this round", "/commands/mark-delivery-delivered", hub.calls.last().path)
        phone.pass(3_600_000); phone.wall -= 86_400_000 // he changed the phone's clock
        hub.onCommand = { hub.ok("{}") }
        loop.tick()
        assertEquals(listOf(id, id), hub.sent())
        assertEquals(listOf("$at", "$at"), hub.calls.mapNotNull { it.headers["X-Queued-At"] })
        assertTrue(store.queue().isEmpty())
    }

    @Test fun aRefusedTapLeavesAsACardAndTheNextOneStillGoes() {
        onRoad(stop("D11"), stop("D12"))
        val a = tapped("D11"); val b = tapped("D12")
        hub.onCommand = { if (JSONObject(it.body!!).getString("command_id") == a) hub.no(409, "DELIVERY_STATE_CHANGED", """{"state":"came_back"}""") else hub.ok("{}") }
        loop.tick()
        assertEquals(listOf(a, b), hub.sent())
        assertTrue(store.queue().isEmpty())
        assertEquals(listOf("refused", "came_back"), listOf("kind", "state").map { card().getString(it) })
    }

    @Test fun aTapThatAlwaysFailsDoesNotHoldTheOtherOrders() {
        onRoad(stop("D11"), stop("D12"))
        val a = tapped("D11"); val b = tapped("D12")
        hub.onCommand = { if (JSONObject(it.body!!).getString("command_id") == a) hub.no(500, "INTERNAL_ERROR") else hub.ok("{}") }
        repeat(6) { loop.tick(); phone.pass(10_000) }
        assertEquals(List(5) { a } + b, hub.sent())
        assertTrue(store.queue().single().stuck)
        phone.pass(5 * 60_000)
        loop.tick()
        assertEquals(a, hub.sent().last())
    }

    @Test fun aTapMadeWhileTheHubAnswersKeepsItsState() {
        onRoad(stop("D11"))
        hub.during = { if (hub.calls.last().path == "/queries/my-trips" && store.queue().isEmpty()) taps.deliver("D11", "cash", null) }
        loop.tick()
        assertEquals("delivered_here", store.trips()[0].stops[0].state)
    }

    @Test fun afterARebootATapStillGoes() {
        onRoad(stop("D11"))
        val id = taps.deliver("D11", "cash", null)
        phone.boot = 8; phone.elapsed = 30_000
        loop.tick()
        assertEquals(listOf(id), hub.sent())
    }

    // ---- session

    @Test fun anEndedSessionKeepsTheTapsAndSaysItOnce() {
        onRoad(stop("D11"), stop("D12"), stop("D13"))
        tapped("D11"); tapped("D12"); tapped("D13")
        hub.onCommand = { hub.no(401, "SESSION_EXPIRED") }
        loop.tick(); loop.tick()
        assertEquals(1, hub.sent().size)
        assertEquals(3, store.queue().size)
        assertEquals(listOf("pin 3"), saved())
        assertEquals(Session("A", "Owais", null), vault.session)
    }

    @Test fun anEndedSessionWithoutATripStopsTheService() {
        hub.onTrips = { hub.no(403, "SESSION_INVALID") }
        loop.tick()
        assertEquals(listOf("pin 0"), saved())
        assertFalse(loop.tick().running)
        assertFalse(loop.wanted())
    }

    @Test fun tapsMadeWithoutASession_saySoOnTheStaffWifiOnly() {
        vault.session = Session("A", "Owais", null)
        onRoad(stop("D11"))
        tapped("D11")
        wifi = null
        loop.tick()
        assertTrue(saved().isEmpty())
        wifi = 2
        loop.tick()
        assertEquals(listOf("pin 1"), saved())
        assertEquals(SignIn.Done, loop.signIn("A", "1234", false))
        loop.tick()
        assertEquals(listOf("pin done"), saved())
        assertTrue(store.queue().isEmpty())
    }

    @Test fun anotherRidersSessionNeverSendsHisTaps_andHisCustomersAreWiped() {
        onRoad(stop("D11"))
        tapped("D11")
        assertEquals(SignIn.Done, loop.signIn("B", "1234", true))
        assertNull(store.trips()[0].stops[0].contact)
        hub.trips = emptyList()
        loop.tick()
        assertTrue(hub.sent().isEmpty())
        assertEquals("A", store.queue().single().staffId)
        assertEquals("T1", store.trips().single().tripId)
        loop.signIn("A", "1234", true)
        loop.tick()
        assertEquals(1, hub.sent().size)
    }

    @Test fun signInAnswers() {
        hub.onPin = { hub.no(409, "DEVICE_SESSION_ACTIVE", """{"staff_id":"B","display_name":"Kashif","can_take_over":true}""") }
        assertEquals(SignIn.TakeOver("Kashif"), loop.signIn("A", "1234", false))
        hub.onPin = { hub.no(401, "PIN_INVALID") }
        assertEquals(SignIn.Refused("PIN_INVALID"), loop.signIn("A", "1234", false))
        hub.onPin = { HubAnswer.none(0, 0) }
        assertEquals(SignIn.NoWifi, loop.signIn("A", "1234", false))
        assertEquals("the old session stands", "st", vault.session!!.token)
        hub.calls.clear(); wifi = null
        assertEquals(SignIn.NoWifi, loop.signIn("A", "1234", false))
        wifi = 5; hub.branch = "BR2"
        assertEquals(SignIn.NoWifi, loop.signIn("A", "1234", false))
        assertFalse("RS-1: no PIN to a stranger", hub.calls.any { it.path == "/auth/pin" })
    }

    @Test fun signOutIsRefusedWhileHisTapsAreUnsent() {
        onRoad(stop("D11"), stop("D12"))
        tapped("D11"); tapped("D12")
        assertEquals(SignOut.Unsent(2), loop.signOut())
        assertEquals("st", vault.session!!.token)
        store.queue().forEach { store.update(it.copy(fails = 5)) }
        assertEquals("a tap that cannot be sent does not hold him", SignOut.Done, loop.signOut())
        assertNull(vault.session)
        assertEquals(2, store.queue().size)
        assertEquals("/auth/logout", hub.paths().last())
    }

    // ---- revoke, unlisted, wipe

    @Test fun aRevokedPhoneWipesItselfAndKeepsOneCard() {
        onRoad(stop("D11"))
        tapped("D11")
        hub.onCommand = { hub.no(403, "DEVICE_REVOKED") }
        assertFalse(loop.tick().running)
        assertNull(vault.pairing); assertNull(vault.session)
        assertTrue(store.trips().isEmpty() && store.queue().isEmpty())
        assertEquals("not_sent", card().getString("kind"))
        assertFalse(store.notices().single().json.contains("Omar"))
    }

    @Test fun noAnswerNeverWipes() {
        onRoad(stop("D11"))
        tapped("D11")
        for (a in listOf(HubAnswer.none(0, 0), hub.no(503, "SERVICE_UNAVAILABLE"), hub.no(403, "GUEST_NETWORK_FORBIDDEN"))) {
            hub.onCommand = { a }; hub.onTrips = { a }
            loop.tick()
        }
        assertEquals(1, store.queue().size)
        assertEquals(1, store.trips().size)
        assertTrue(store.notices().isEmpty())
    }

    @Test fun tapsOfARiderNoLongerListedBecomeACard() {
        onRoad(stop("D11"), stop("D12"), staff = "A")
        tapped("D11"); tapped("D12")
        loop.signIn("B", "1234", true)
        hub.trips = emptyList(); hub.roster = listOf("B")
        loop.tick(); loop.tick()
        assertTrue(store.queue().isEmpty() && store.trips().isEmpty())
        assertEquals("Owais", card().getString("rider"))
        assertEquals(2, card().optJSONArray("taps")!!.length())
        assertEquals(1, store.notices().size)
        assertEquals("asked once per connection", 1, hub.calls.count { it.path == "/queries/staff-roster" })
    }

    @Test fun anEmptyRosterProvesNothing() {
        onRoad(stop("D11")); tapped("D11")
        vault.session = null; hub.roster = emptyList()
        loop.tick()
        assertEquals(1, store.queue().size)
    }

    @Test fun twelveHoursAfterDispatchTheCustomerGoes_hubOrNoHub() {
        onRoad(stop("D11"))
        wifi = null
        loop.tick()
        assertEquals(OMAR, store.trips()[0].stops[0].contact)
        phone.wall = store.trips()[0].dispatchedAt + 12 * 3_600_000L
        loop.tick()
        assertNull(store.trips()[0].stops[0].contact)
    }

    @Test fun anUnpairedPhoneDoesNothing() {
        vault.clear()
        assertFalse(loop.tick().running)
        assertTrue(hub.calls.isEmpty())
    }

    @Test fun anAnswerItCannotReadChangesNothing() {
        onRoad(stop("D11"))
        hub.onTrips = { hub.ok("""{"now_ms":1,"trips":[{"trip_id":"T1"}]}""") }
        loop.tick()
        assertEquals(1, store.trips()[0].stops.size)
    }

    // ---- people, updates

    @Test fun aCallNamesTheConnectionThatHealthWasAskedOn() {
        hub.during = { if (hub.calls.last().path == "/health") wifi = 2 } // he walks into another Wi-Fi meanwhile
        loop.tick()
        assertEquals(listOf(1L, 1L), hub.connections)
    }

    @Test fun thePhonesPeopleAreReadForThePinScreen_andSurviveNoAnswer() {
        vault.session = null
        assertTrue(loop.readPeople())
        assertEquals(listOf(Person("A", "Name A"), Person("B", "Name B")), People.of(store))
        wifi = null
        assertFalse(loop.readPeople())
        assertEquals(2, People.of(store).size)
    }

    @Test fun aRevokeKeepsTheLanguageAndTheAddress() {
        store.set(Prefs.LANGUAGE, "ur"); store.set(Prefs.HUB, "http://192.168.1.10:3000")
        hub.onTrips = { hub.no(401, "DEVICE_TOKEN_INVALID") }
        loop.tick()
        assertNull(vault.pairing)
        assertEquals(listOf("ur", "http://192.168.1.10:3000"), Prefs.KEPT.map { store.get(it) })
        assertTrue(People.of(store).isEmpty())
    }

    @Test fun anUpdateIsLookedForOnlyOnTheWifiWithNoStopOut() {
        onRoad(stop("D11"))
        loop.tick()
        assertTrue(idle.isEmpty())
        tapped("D11")
        hub.onCommand = { hub.no(500, "INTERNAL_ERROR") }
        repeat(5) { loop.tick() }
        hub.trips = listOf(trip("T1", stop("D11", state = "out")))
        loop.tick()
        assertEquals("a stuck tap never blocks it", listOf(1L), idle)
        wifi = null; loop.tick()
        assertEquals(1, idle.size)
    }

    // ---- locks, logs

    @Test fun theLocksAreHeldOnTheHubsWifiOrWhileATripIsOpen() {
        wifi = null
        store.saveTrips(listOf(trip("T1", stop("D11", state = "delivered"))))
        assertFalse(loop.tick().locks)
        store.saveTrips(listOf(trip("T1", stop("D11"))))
        assertTrue(loop.tick().locks)
        taps.deliver("D11", "cash", null)
        assertTrue("until the last tap is sent", loop.tick().locks)
    }

    @Test fun logsHaveNoCustomerAndNoToken() {
        onRoad(stop("D11"), stop("D12")); tapped("D11")
        taps.cameBack("D12", "other", "Omar was rude", null); phone.pass(10_000)
        hub.onCommand = { hub.no(409, "DELIVERY_STATE_CHANGED") }
        loop.tick()
        hub.onTrips = { hub.ok("""{"now_ms":"Omar","trips":[]}""") }
        loop.tick()
        val all = logged.joinToString()
        assertTrue(all.contains("D11"))
        for (secret in listOf("Omar", "0300", "Tower", "gate", "rude", "\"st\"", "dt,", "174000")) assertFalse(secret, all.contains(secret))
    }
}
