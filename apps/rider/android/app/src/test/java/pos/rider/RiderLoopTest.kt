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
        var tracking = false
        var onTrack: (JSONObject) -> HubAnswer = { b -> ok("""{"chunks":[${b.getJSONArray("chunks").objects().joinToString(",") { """{"chunk_id":"${it.getString("chunk_id")}","result":"stored"}""" }}]}""") }
        var onPhoto: (HubRequest) -> HubAnswer = { ok("""{"photo_at":1}""") }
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
                request.path.endsWith("/photo") -> onPhoto(request)
                request.path == "/delivery/track" -> onTrack(JSONObject(request.body!!))
                else -> onCommand(request)
            }
        }
        fun myTrips() = JSONObject().put("now_ms", phone.wall() + ahead).put("tracking", tracking).put("trips", JSONArray(trips.map { JSONObject(TripJson.encode(it)) })).toString()
        fun ok(data: String) = HubAnswer.of(200, """{"data":$data}""", phone.elapsed(), phone.elapsed())
        fun no(status: Int, code: String, details: String = "{}") = HubAnswer.of(status, """{"error":{"code":"$code","details":$details}}""", 0, 0)
    }
    private val hub = Hub()
    private val tracker = Tracker(store, phone, { Ulid.next(phone.wall()) }, store::hubTime)
    private val cloud = Cloud()
    private val pictures = java.nio.file.Files.createTempDirectory("photos").toFile()
    private val photos = Photos(store, pictures, phone, { Ulid.next(phone.wall()) }, { open -> open()?.use { it.readBytes() } })
    @org.junit.After fun clean() { pictures.deleteRecursively() }
    private val loop = RiderLoop(store, vault, phone, hub, { wifi }, sink = object : LoopSink {
        override fun tripSaved(trip: Trip) { said += "trip ${trip.stops.size}"; assertTrue("saved before it is said", store.trips().any { it.tripId == trip.tripId }) }
        override fun pinNeeded(taps: Int) { said += "pin $taps" }
        override fun pinDone() { said += "pin done" }
    }, updates = { idle += it }, relay = RelayPath(phone, { Ulid.next(phone.wall()) }, cloud), tracker = tracker, photos = photos) { ev, f -> logged += "$ev $f" }
    private val taps = Taps(store, phone) { Ulid.next(phone.wall()) }

    private val relayKey = ByteArray(32) { it.toByte() }

    /** The mailbox and the hub's worker behind it (apps/cloud/…/mailbox.ts, apps/hub/src/rider-relay/worker.ts), as far as a phone can see them. */
    private inner class Cloud : RelayCall {
        var offline = false
        var up = true
        var hubAsks = true
        var knowsKey = true
        /** The hub's answers are lost on the way. */
        var losesAnswers = false
        val asks = ArrayList<Pair<Slot, String>>()
        val acked = ArrayList<String>()
        var calls = 0
        private val waiting = LinkedHashMap<Slot, RelayUp>()
        private val ready = LinkedHashMap<String, RelayDown>()
        private val remembered = HashMap<String, RelayDown>()
        /** Waits for the hub: put it back to give a late answer. */
        val held = ArrayList<RelayDown>()
        var hold = false

        override fun call(key: RelayKey, up: RelayUp?, ack: List<String>): RelayReply {
            if (offline) return RelayReply.Offline
            calls++
            if (!this.up) return RelayReply.NoAnswer
            acked += ack
            ack.forEach(ready::remove)
            if (up != null) {
                val w = waiting[up.slot]
                if (w != null && up.slot != Slot.TRIPS && w.msgId != up.msgId) return RelayReply.NoAnswer
                waiting[up.slot] = up
                asks += up.slot to up.msgId
            }
            val now = ready.values.toList()
            if (hubAsks) hubAsk()
            return RelayReply.Down(now)
        }

        fun hubAsk() {
            for (u in waiting.values.sortedBy { it.slot }) {
                if (!knowsKey) { ready[u.msgId] = RelayDown(u.msgId, null); continue }
                val down = remembered.getOrPut(u.msgId) { RelayDown(u.msgId, run(u)) }
                if (losesAnswers) continue
                if (hold) held += down else ready[u.msgId] = down
            }
            waiting.clear()
        }

        fun release() { held.forEach { ready[it.msgId] = it }; held.clear() }
        fun putDown(d: RelayDown) { ready[d.msgId] = d }

        private fun run(u: RelayUp): ByteArray {
            val c = SealContext("DEV1", "K1", SealContext.UP, u.msgId)
            val e = JSONObject(String(Seal.open(relayKey, c, u.sealed)!!))
            assertTrue(e.keys().asSequence().toSet().minus(setOf("call", "device_token", "session_token", "queued_at", "query", "body")).isEmpty())
            assertEquals("dt", e.getString("device_token"))
            val headers = HashMap<String, String>()
            e.str("session_token")?.let { headers["X-Session-Token"] = it }
            e.long("queued_at")?.let { headers["X-Queued-At"] = "$it" }
            val path = when (val call = e.getString("call")) { "my-trips" -> "/queries/my-trips"; "track" -> "/delivery/track"; else -> "/commands/$call" }
            val a = hub.call(HubRequest(if (call(path)) "GET" else "POST", path, headers, e.optJSONObject("body")?.toString()), -1)
            val body = if (a.data != null) JSONObject().put("data", a.data) else JSONObject().put("error", JSONObject().put("code", a.code).put("details", a.details ?: JSONObject()))
            return Seal.seal(relayKey, c.copy(direction = SealContext.DOWN), JSONObject().put("status", a.status!!).put("body", body).toString().toByteArray())
        }
        private fun call(path: String) = path.startsWith("/queries")
    }

    /** Out of the restaurant, with mobile data and a relay key. */
    private fun ride() {
        vault.relay = RelayKey("https://cloud.example/v1/rider-relay/phone", "rt", "K1", relayKey)
        wifi = null
        hub.calls.clear(); cloud.asks.clear()
    }
    private fun rounds(n: Int, ms: Long = 5_000) = repeat(n) { loop.tick(); phone.pass(ms) }

    private fun saved() = said.toList().also { said.clear() }
    private fun card(i: Int = 0) = JSONObject(store.notices()[i].json)
    /** A tap whose 10 s are over. */
    private fun tapped(order: String, staff: String? = null) = taps.deliver(order, "cash", staff).also { phone.pass(Taps.UNDO_MS) }
    private fun onRoad(vararg stops: Stop, staff: String = "A") { hub.trips = listOf(trip("T1", *stops, staff = staff)); store.saveTrips(hub.trips) }

    // ---- door payments and their pictures (§3.7, §3.8)

    private val wallet = stop("D12", dues = listOf(Due("CASH", "Cash", "cash", 174_000), Due("JC", "JazzCash", "static_qr", 158_000)))
    private fun paid(picture: Boolean = true, number: String? = "0412 7788 31"): String {
        val photo = if (picture) { photos.begin("D12", "JC", null); photos.finish { "jpeg".byteInputStream() }!!.photoId } else null
        return taps.deliver(DeliverCall("D12", "JC", false, number, photo), null).also { phone.pass(Taps.UNDO_MS) }
    }

    @Test fun thePaymentThenDeliveredThenThePicture_toTheRowThatStands() {
        onRoad(wallet); loop.tick(); hub.paths()
        paid()
        hub.onCommand = { if (it.path.endsWith("record-door-payment")) hub.ok("""{"result":{"changed":false,"door_payment_id":"THEIRS","state":"live"}}""") else hub.ok("{}") }
        loop.tick()
        val calls = hub.calls.toList()
        assertEquals(listOf("/commands/record-door-payment", "/commands/mark-delivery-delivered", "/queries/my-trips", "/delivery/door-payments/THEIRS/photo"), hub.paths())
        assertEquals("st", calls[3].headers["X-Session-Token"])
        assertTrue(calls[3].jpeg != null && calls[3].body == null)
        assertTrue(store.photos().isEmpty() && store.queue().isEmpty())
        assertEquals("the file goes too", 0, pictures.walkTopDown().count { it.isFile })
        assertFalse(logged.any { "0412" in it || "THEIRS" in it })
    }

    @Test fun aRefusedPaymentDoesNotStopDelivered_andItsPictureGoes() {
        onRoad(wallet); paid()
        hub.onCommand = { if (it.path.endsWith("record-door-payment")) hub.no(409, "DELIVERY_STATE_CHANGED", """{"state":"delivered"}""") else hub.ok("{}") }
        loop.tick()
        assertEquals(2, hub.sent().size)
        assertSameJson("""{"token_label":"D12","what":"door","amount_minor":158000,"mode":"JazzCash"}""", card().getJSONObject("tap"))
        assertFalse("never the number", "0412" in store.notices()[0].json)
        assertTrue(store.photos().isEmpty() && hub.calls.none { it.path.endsWith("/photo") })
    }

    /** QA R-24: also without a trip. */
    @Test fun cashGivenBackIsKeptFromTheAnswer() {
        onRoad(wallet)
        hub.onTrips = { hub.ok("""{"now_ms":${phone.wall()},"tracking":false,"trips":[],"returned":[{"token_label":"D26","cash_minor":174000,"at":5,"by_name":"Sana"}]}""") }
        loop.tick()
        assertTrue(store.trips().isEmpty())
        assertEquals(174_000L, Returned.of(store, vault.session?.staffId).getJSONObject(0).getLong("cash_minor"))
    }

    @Test fun aPictureThatFailsHoldsNothingUp() {
        onRoad(wallet); paid()
        hub.onPhoto = { hub.no(503, "INTERNAL_ERROR") }
        loop.tick()
        assertTrue("/queries/my-trips" in hub.paths())
        loop.tick()
        assertFalse("not every 10 s", hub.paths().any { it.endsWith("/photo") })
        phone.pass(60_000)
        hub.onPhoto = { HubAnswer.none(0, 0) }
        assertFalse(loop.tick().onWifi)
        assertEquals(1, store.photos().size)
        phone.pass(60_000)
        hub.onPhoto = { hub.no(404, "DOOR_PAYMENT_NOT_FOUND") }
        loop.tick()
        assertTrue("404 is final", store.photos().isEmpty())
        assertTrue("and no card", store.notices().isEmpty())
    }

    /** M-2 of docs/reviews/12r_build_review1.md: small calls pass, the picture times out after 30 s. */
    @Test fun aPictureThatGetsNoAnswerDoesNotKeepTripsAway() {
        onRoad(wallet); paid()
        hub.trips = hub.trips + trip("T2", stop("D20"))
        var tried = 0
        hub.onPhoto = { tried++; phone.pass(30_000); HubAnswer.none(0, 0) }
        loop.tick()
        assertEquals(listOf("T1", "T2"), store.trips().map { it.tripId })
        assertEquals("trip 1", saved().last())
        hub.paths()
        repeat(20) { phone.pass(loop.tick().nextMs) }
        assertEquals("the trips at every round", 20, hub.paths().count { it == "/queries/my-trips" })
        assertTrue("$tried", tried in 2..6)
        assertEquals("kept", 1, store.photos().size)
    }

    @Test fun onTheRoadThePaymentGoesByRelay_thePictureWaitsForTheWifi() {
        onRoad(wallet); ride(); paid()
        rounds(4)
        assertTrue(store.queue().isEmpty())
        assertEquals(Photo.SEND, store.photos().single().state)
        assertTrue(hub.calls.none { it.path.endsWith("/photo") })
        wifi = 3; loop.tick()
        assertTrue(hub.calls.any { it.path.endsWith("/photo") })
    }

    @Test fun aPictureGoesOnlyUnderItsOwnRider_andWithHimWhenHeLeaves() {
        onRoad(wallet); ride(); paid(); rounds(4)
        vault.session = Session("B", "Kashif", "stb"); vault.relay = null
        wifi = 3; loop.tick()
        assertTrue(hub.calls.none { it.path.endsWith("/photo") })
        assertEquals(1, store.photos().size)
        hub.roster = listOf("B"); wifi = 4; loop.tick()
        assertTrue(store.photos().isEmpty())
    }

    @Test fun aRevokeTakesThePictures_andTheCardHasOneLinePerTap() {
        onRoad(wallet); paid()
        hub.onCommand = { hub.no(401, "DEVICE_REVOKED") }
        loop.tick()
        assertEquals(0, pictures.walkTopDown().count { it.isFile })
        assertSameJson("""{"token_label":"D12","what":"door","amount_minor":158000,"mode":"JazzCash"}""", card().getJSONArray("taps").objects().single())
    }

    @Test fun theRulesAreReadOncePerPersonAndPhone() {
        assertFalse(Rules.read(store, "A"))
        Rules.understood(store, "A"); Rules.understood(store, "A"); Rules.understood(store, "B")
        hub.onTrips = { hub.no(401, "DEVICE_REVOKED") }
        loop.tick()
        assertTrue(vault.pairing == null && Rules.read(store, "A") && Rules.read(store, "B"))
        assertFalse(Rules.read(store, "C"))
    }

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
        hub.onPin = { hub.no(401, "PIN_INVALID", """{"attempts_remaining":1}""") }
        assertEquals(SignIn.Refused("PIN_INVALID"), loop.signIn("A", "1234", false))
        hub.onPin = { hub.no(401, "PIN_INVALID", """{"attempts_remaining":0}""") }
        assertEquals("R-03: the last try has locked him", SignIn.Refused("PIN_LOCKED_OUT"), loop.signIn("A", "1234", true))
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
        store.set(Prefs.LANGUAGE, "ur"); store.set(Prefs.HUB, "http://192.168.1.10:3000"); store.set(Prefs.LOCATION_TOLD, "1"); Rules.understood(store, "A")
        hub.onTrips = { hub.no(401, "DEVICE_TOKEN_INVALID") }
        loop.tick()
        assertNull(vault.pairing)
        assertEquals(listOf("ur", "http://192.168.1.10:3000", "1", """["A"]"""), Prefs.KEPT.map { store.get(it) })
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

    // ---- the relay (§3.11, R25: the phone's part)

    @Test fun onTheRoadATapReachesTheHubAtOnce_underItsOwnTime() {
        onRoad(stop("D11"))
        loop.tick(); ride()
        val at = phone.wall
        val id = tapped("D11")
        hub.trips = listOf(trip("T1", stop("D11", state = "delivered")))
        rounds(2)
        assertEquals(listOf(id), hub.sent())
        val r = hub.calls.first()
        assertEquals("$at", r.headers["X-Queued-At"])
        assertEquals("st", r.headers["X-Session-Token"])
        assertEquals(at, JSONObject(r.body!!).getLong("occurred_at"))
        assertTrue(store.queue().isEmpty())
        assertNull("RT-3: accepted, so the customer goes", store.trips()[0].stops[0].contact)
        assertTrue(loop.onRelay())
        assertTrue("no Wi-Fi call was tried", hub.connections.all { it == 1L || it == -1L })
    }

    @Test fun wifiFirst_theRelayIsNotAskedWhileTheHubAnswersThere() {
        onRoad(stop("D11"))
        ride(); wifi = 1
        rounds(3)
        assertEquals(0, cloud.calls)
        hub.branch = "BR2" // somebody else's Wi-Fi
        wifi = 2
        rounds(2)
        assertTrue(cloud.calls > 0)
        assertTrue(hub.calls.none { it.path.startsWith("/queries") && it.headers.containsKey("Authorization") && hub.connections[hub.calls.indexOf(it)] == 2L })
    }

    @Test fun withoutAKeyOrATripNothingIsAsked() {
        onRoad(stop("D11")); wifi = null
        rounds(3)
        assertEquals("the branch has it off", 0, cloud.calls)
        ride(); store.saveTrips(emptyList())
        rounds(3)
        assertEquals(0, cloud.calls)
    }

    @Test fun tripsAreAskedOnceAMinute_answersCollectedEvery5s() {
        onRoad(stop("D11")); ride()
        assertEquals(5_000L, loop.tick().nextMs)
        phone.pass(5_000)
        assertEquals("nothing is awaited", 15_000L, loop.tick().nextMs)
        rounds(10)
        assertEquals(1, cloud.asks.size)
        phone.pass(10_000)
        rounds(2)
        assertEquals(listOf(Slot.TRIPS, Slot.TRIPS), cloud.asks.map { it.first })
    }

    @Test fun tapsGoOneAtATime_theNextAtOnceAfterItsAnswer() {
        onRoad(stop("D11"), stop("D12")); ride()
        val a = tapped("D11"); val b = tapped("D12")
        cloud.hold = true
        rounds(2)
        assertEquals("the second waits for the first one's answer", listOf(a), hub.sent())
        cloud.hold = false; cloud.release()
        loop.tick()
        assertEquals(listOf(a, b), hub.sent())
    }

    @Test fun anAnswerWithoutHubGivesWaitsOf30s60s5min_andNeverGivesUp() {
        onRoad(stop("D11")); ride(); tapped("D11"); cloud.hubAsks = false
        val busy = ArrayList<Long>() // the minutes in which the phone called
        val start = phone.elapsed
        while (phone.elapsed - start < 1_200_000) {
            val before = cloud.calls
            val t = loop.tick()
            if (cloud.calls > before) busy += (phone.elapsed - start) / 1_000
            phone.pass(minOf(t.nextMs, 5_000))
        }
        // a try of 30 s, then 30 s of silence, a try, 60 s, a try, 5 min, a try …
        val pauses = busy.zipWithNext { x, y -> y - x }.filter { it > 10 }
        assertEquals(listOf(30L, 60L, 300L, 300L), pauses.take(4))
        assertEquals("the same question under the same id", 1, cloud.asks.filter { it.first == Slot.TAP }.map { it.second }.toSet().size)
        assertEquals(1, store.queue().size)
        // the restaurant is back: live again by itself within 5 min, and the tap runs once
        cloud.hubAsks = true
        val back = phone.elapsed
        while (store.queue().isNotEmpty()) { phone.pass(minOf(loop.tick().nextMs, 5_000)); assertTrue(phone.elapsed - back <= 310_000) }
        assertEquals(1, hub.sent().size)
        assertEquals("back to normal", 5_000L, run { tapped0(); loop.tick().nextMs })
    }
    private fun tapped0() { onRoad(stop("D12")); tapped("D12") }

    @Test fun inAWaitNeitherSentNorCollected_alsoNotANewTap() {
        onRoad(stop("D11"), stop("D12")); ride(); cloud.up = false
        loop.tick()
        val calls = cloud.calls
        tapped("D11") // 10 s
        rounds(3)
        assertEquals(calls, cloud.calls)
        cloud.up = true
        rounds(3)
        assertEquals(1, hub.sent().size)
    }

    @Test fun noInternetOnThePhoneIsNoMissingAnswer() {
        onRoad(stop("D11")); ride(); tapped("D11"); cloud.offline = true
        rounds(100)
        cloud.offline = false
        rounds(2)
        assertTrue("sent as soon as there is data", store.queue().isEmpty())
    }

    @Test fun aLostRelayAnswerIsAskedAgain_andTheTapRunsOnce() {
        onRoad(stop("D11")); ride(); val id = tapped("D11"); cloud.losesAnswers = true
        rounds(6)
        cloud.losesAnswers = false
        rounds(20)
        assertEquals(listOf(id), hub.sent())
        assertTrue(store.queue().isEmpty())
    }

    @Test fun afterAnAnswerARetryHasANewMessage() {
        onRoad(stop("D11")); ride(); val id = tapped("D11")
        hub.onCommand = { hub.no(503, "SERVICE_UNAVAILABLE") }
        rounds(2)
        hub.onCommand = { hub.ok("{}") }
        rounds(3)
        assertEquals(setOf(id), hub.sent().toSet())
        assertTrue(cloud.asks.filter { it.first == Slot.TAP }.map { it.second }.toSet().size >= 2)
        assertTrue(store.queue().isEmpty())
    }

    @Test fun anAnswer6MinutesLateMovesNoTimeAndRemovesNoTrip() {
        onRoad(stop("D11"))
        hub.ahead = 1_000
        loop.tick()
        val clock = store.clock()
        ride(); cloud.hold = true
        hub.trips = emptyList() // what the hub said then
        loop.tick(); phone.pass(360_000)
        // he was at the restaurant meanwhile: a new trip came over the Wi-Fi
        cloud.hold = false
        hub.trips = listOf(trip("T1", stop("D11")), trip("T2", stop("D12")))
        wifi = 3; loop.tick()
        val atWifi = store.clock()
        wifi = null; hub.ahead = 999_999; cloud.hubAsks = false
        cloud.release()
        rounds(3)
        assertEquals(listOf("T1", "T2"), store.trips().map { it.tripId })
        assertEquals("only a direct answer sets the clock", atWifi, store.clock())
        assertEquals(clock!!.offsetBoot, atWifi!!.offsetBoot)
    }

    @Test fun aRelayAnswerIsUsedButNeverSetsTheClock() {
        onRoad(stop("D11")); loop.tick()
        val clock = store.clock()
        ride(); hub.ahead = 400_000
        hub.trips = listOf(trip("T1", stop("D11"), stop("D12")))
        rounds(2)
        assertEquals("the answer was applied", 2, store.trips()[0].stops.size)
        assertEquals(clock, store.clock())
    }

    @Test fun anOlderTripsAnswerDoesNotOpenAStopAgain() {
        onRoad(stop("D11")); ride(); cloud.hold = true
        rounds(1) // my-trips is answered "out", the answer is under way
        cloud.hold = false
        tapped("D11")
        cloud.hubAsks = true
        rounds(1) // the tap runs
        cloud.hubAsks = false
        rounds(1) // and its answer is here
        cloud.release()
        rounds(1)
        assertEquals("delivered_here", store.trips()[0].stops[0].state)
    }

    @Test fun theSameTapByWifiMeanwhile_theRelaysAnswerFindsNothing() {
        onRoad(stop("D11")); ride(); cloud.hold = true; tapped("D11")
        loop.tick()
        wifi = 4; loop.tick()
        assertTrue(store.queue().isEmpty())
        wifi = null; cloud.release()
        rounds(2)
        assertTrue(store.notices().isEmpty())
        assertEquals("one command_id, twice", 1, hub.sent().toSet().size)
    }

    @Test fun aKeyTheHubDoesNotKnow_silentOnTheRoad_thePinOnTheWifi() {
        onRoad(stop("D11")); ride(); tapped("D11"); cloud.knowsKey = false
        rounds(3)
        assertNull(vault.relay)
        assertTrue(saved().isEmpty())
        val calls = cloud.calls
        rounds(5)
        assertEquals(calls, cloud.calls)
        assertEquals(1, store.queue().size)
        wifi = 5; loop.tick()
        assertEquals(listOf("pin 1"), saved())
        hub.onPin = { hub.ok("""{"session_token":"st2","display_name":"Owais","relay":{"url":"https://cloud.example/r","token":"rt2","key_id":"K2","key":"${B64.encode(ByteArray(32) { 9 })}"}}""") }
        loop.signIn("A", "1234", false)
        assertEquals("K2", vault.relay!!.keyId)
    }

    @Test fun anEndedSessionOnTheRoadIsSilent() {
        onRoad(stop("D11")); ride(); tapped("D11")
        hub.onCommand = { hub.no(401, "SESSION_EXPIRED") }; hub.onTrips = { hub.no(401, "SESSION_EXPIRED") }
        rounds(3)
        assertNull(vault.session!!.token)
        assertTrue(saved().isEmpty())
        assertEquals(1, store.queue().size)
    }

    @Test fun aRevokeReachesThePhoneOverTheRelay_butNotFromAStranger() {
        onRoad(stop("D11")); ride(); tapped("D11"); cloud.hold = true
        rounds(1)
        val ask = cloud.asks.first { it.first == Slot.TAP }.second
        val forged = """{"status":403,"body":{"error":{"code":"DEVICE_REVOKED"}}}""".toByteArray()
        cloud.held.clear()
        val c = SealContext("DEV1", "K1", SealContext.DOWN, ask)
        for (bad in listOf(forged, Seal.seal(ByteArray(32) { 1 }, c, forged), Seal.seal(relayKey, c.copy(direction = SealContext.UP), forged), Seal.seal(relayKey, c.copy(msgId = "other"), forged))) {
            cloud.putDown(RelayDown(ask, bad))
            rounds(1)
            assertEquals("DEV1", vault.pairing!!.deviceId)
        }
        cloud.putDown(RelayDown(ask, Seal.seal(relayKey, c, forged)))
        rounds(1)
        assertNull(vault.pairing); assertNull(vault.relay)
        assertEquals("not_sent", card().getString("kind"))
    }

    @Test fun theRelayKeyComesAndGoesWithTheSession() {
        hub.onPin = { hub.ok("""{"session_token":"s","display_name":"O","relay":{"url":"http://cloud.example/r","token":"t","key_id":"K","key":"${B64.encode(relayKey)}"}}""") }
        loop.signIn("A", "1", false)
        assertNull("RA-7: never without https", vault.relay)
        ride(); wifi = 1
        hub.onPin = { hub.ok("""{"session_token":"s","display_name":"O","relay":null}""") }
        loop.signIn("A", "1", false)
        assertNull(vault.relay)
        ride(); wifi = 1
        loop.signOut()
        assertNull(vault.relay)
    }

    // ---- the road (GT-5, §6.9)

    private fun recorded(points: Int) {
        store.set(Prefs.LOCATION_TOLD, "1"); tracker.setOn(true)
        tracker.step("A", false, GpsEnv(true, true, true, false))
        repeat(points) { phone.pass(15_000); tracker.onFix(Fix(31.5 + it * 0.001, 74.3, 5f, null, false), phone.stamp()) }
    }

    @Test fun theRoadIsSentOverTheWifi_alsoWithAnEndedSession() {
        onRoad(stop("D11")); hub.tracking = true; recorded(3)
        vault.session = Session("A", "Owais", null)
        loop.tick()
        val r = hub.calls.single { it.path == "/delivery/track" }
        assertEquals(setOf("Authorization"), r.headers.keys)
        assertEquals(3, JSONObject(r.body!!).getJSONArray("chunks").getJSONObject(0).getJSONArray("points").length())
        assertFalse(tracker.hasBacklog())
    }

    @Test fun overTheRelayAtMostTwoChunksAMessage_andEvery30s() {
        onRoad(stop("D11")); hub.tracking = true; recorded(450); ride()
        loop.tick(); loop.tick()
        val first = hub.calls.filter { it.path == "/delivery/track" }
        assertEquals(1, first.size)
        assertEquals(2, JSONObject(first[0].body!!).getJSONArray("chunks").length())
        assertTrue("a full message fits 64 KB sealed", first[0].body!!.length * 4 / 3 < 60_000)
        rounds(20)
        assertFalse(tracker.hasBacklog())
    }

    /** 12r v0.10 §6.9: the hub keeps no more of this trip; sending it again would never help. */
    @Test fun aFullTripsChunkIsDropped_anUnknownResultIsNot() {
        onRoad(stop("D11")); hub.tracking = true; recorded(150)
        fun answer(result: String): (JSONObject) -> HubAnswer = { b -> hub.ok("""{"chunks":[${b.getJSONArray("chunks").objects().joinToString(",") { """{"chunk_id":"${it.getString("chunk_id")}","result":"$result"}""" }}]}""") }
        hub.onTrack = answer("something_new")
        loop.tick()
        assertTrue(tracker.hasBacklog())
        phone.pass(30_000)
        hub.onTrack = answer("trip_full")
        loop.tick()
        assertFalse(tracker.hasBacklog())
    }

    @Test fun switchedOffOnTheHubDeletesEverything_anUnreadableChunkHoldsNothingUp() {
        onRoad(stop("D11")); hub.tracking = true; recorded(150)
        hub.onTrack = { b -> if (b.getJSONArray("chunks").length() > 1 || b.toString().contains("31.501")) hub.no(400, "VALIDATION_FAILED") else hub.ok("""{"chunks":[{"chunk_id":"${b.getJSONArray("chunks").getJSONObject(0).getString("chunk_id")}","result":"not_your_trip"}]}""") }
        loop.tick()
        assertFalse(tracker.hasBacklog())
        recorded(3)
        phone.pass(30_000)
        hub.onTrack = { hub.no(409, "RIDER_TRACKING_OFF") }
        hub.tracking = true
        loop.tick()
        assertFalse(tracker.hasBacklog())
        assertNull(store.get(Tracker.ON))
        recorded(2); hub.tracking = false
        phone.pass(30_000); loop.tick()
        assertFalse("my-trips says off", tracker.hasBacklog())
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
        recorded(3); phone.pass(30_000); hub.onTrips = null; hub.tracking = true; loop.tick()
        val all = logged.joinToString()
        assertTrue(all.contains("track"))
        assertTrue(all.contains("D11"))
        for (secret in listOf("Omar", "0300", "Tower", "gate", "rude", "\"st\"", "dt,", "174000", "31.5", "74.3")) assertFalse(secret, all.contains(secret))
    }
}
