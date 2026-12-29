package pos.rider

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** What every [Store] keeps to. Gradle runs it on [MemStore]; [SqliteStore] needs Android (run by hand, 12r-plan 2.9). */
abstract class StoreContract {
    abstract fun open(): Store

    @Test fun everythingIsReadBackAsWritten() {
        val s = open()
        val t = trip("T1", stop("D11", said = "cash"), stop("D12").copy(contact = null, promisedAt = 5, paysWithMinor = 300_000, changeMinor = 1), float = 100_000)
        val u = trip("T2", stop("O'Neil \"؟\" عمر"), staff = "B")
        s.tx { s.saveTrips(listOf(t, u)); s.set("k", "v") }
        assertEquals(listOf(t, u), s.trips())
        assertEquals("v", s.get("k"))
        s.set("k", "w"); assertEquals("w", s.get("k"))
        s.set("k", null); assertNull(s.get("k"))
        s.saveTrips(listOf(u)); assertEquals(listOf(u), s.trips())
    }

    @Test fun theQueueKeepsItsOrderAndNeverReusesANumber() {
        val s = open()
        s.add(tap(0, "D11").copy(commandId = "a", card = TapCard("D11", "came_back", null)))
        s.add(tap(0, "D12").copy(commandId = "b", stamp = Stamp(1, 2, 3), sendAfter = 9_000_000_000))
        val (a, b) = s.queue()
        assertEquals(tap(0, "D11").copy(seq = a.seq, commandId = "a", card = TapCard("D11", "came_back", null)), a)
        assertEquals(tap(0, "D12").copy(seq = b.seq, commandId = "b", stamp = Stamp(1, 2, 3), sendAfter = 9_000_000_000), b)
        s.update(b.copy(fails = 5, retryAt = 77, sendAfter = 0, timerBoot = 9))
        assertEquals(b.copy(fails = 5, retryAt = 77, sendAfter = 0, timerBoot = 9), s.queue()[1])
        s.remove(b.seq)
        s.add(tap(0, "D13").copy(commandId = "c"))
        assertTrue(s.queue()[1].seq > b.seq)
        assertEquals(listOf("a", "c"), s.queue().map { it.commandId })
    }

    @Test fun aFailedTransactionWritesNothing() {
        val s = open()
        s.set("k", "before")
        try {
            s.tx { s.tx { s.add(tap(0, "D11")); s.saveTrips(listOf(trip("T1"))) }; s.set("k", "after"); s.addNotice("{}"); error("killed") }
            fail()
        } catch (_: IllegalStateException) {}
        assertEquals("before", s.get("k"))
        assertTrue(s.queue().isEmpty() && s.trips().isEmpty() && s.notices().isEmpty())
    }

    @Test fun theRoadAndItsChunks() {
        val s = open()
        val point = TrackRow(0, "T1", "A", Stamp(1, 2, 3), null, Fix(31.52041, 74.35871, 12.5f, 4.25f, true), "c1", null)
        val gap = TrackRow(0, "T1", "A", Stamp(1, 2, 3), Stamp(4, 5, 6), null, null, "no_gps")
        s.addTrack(point); s.addTrack(gap); s.addTrack(point.copy(fix = Fix(-1.0, -2.0, 0f, null, false), tap = null))
        assertEquals(listOf(point, gap), s.track().take(2).map { it.copy(seq = 0) })
        s.removeTrack(s.track().take(2).map { it.seq })
        assertEquals(Fix(-1.0, -2.0, 0f, null, false), s.track().single().fix)
        s.removeTrack(emptyList())
        s.addChunk(Chunk("X", "{}", 5)); s.addChunk(Chunk("B", """{"a":1}""", 6))
        assertEquals(listOf(Chunk("X", "{}", 5), Chunk("B", """{"a":1}""", 6)), s.chunks())
        s.removeChunk("X")
        assertEquals("B", s.chunks().single().chunkId)
    }

    @Test fun picturesAreSavedOnceAndChanged() {
        val s = open()
        val a = Photo("P1", "A", "D12", "JC", "0412 7788 31", 5, Photo.NEW, null)
        val b = Photo("P2", "B", "D13", "CARD", null, 6, Photo.READY, null)
        s.savePhoto(a); s.savePhoto(b)
        assertEquals(listOf(a, b), s.photos())
        s.savePhoto(a.copy(reference = null, state = Photo.SEND, doorPaymentId = "DP1"))
        assertEquals(listOf(a.copy(reference = null, state = Photo.SEND, doorPaymentId = "DP1"), b), s.photos())
        s.removePhoto("P1")
        assertEquals(listOf(b), s.photos())
    }

    @Test fun aWipeLeavesOnlyTheNotices() {
        val s = open()
        s.savePhoto(Photo("P1", "A", "D12", "JC", null, 5, Photo.NEW, null))
        s.addTrack(TrackRow(0, "T1", "A", Stamp(1, 2, 3), Stamp(4, 5, 6), null, null, "no_gps")); s.addChunk(Chunk("X", "{}", 5))
        s.set("k", "v"); s.add(tap(0, "D11")); s.saveTrips(listOf(trip("T1"))); s.addNotice("""{"a":1}""")
        s.wipe()
        assertNull(s.get("k"))
        assertTrue(s.queue().isEmpty() && s.trips().isEmpty() && s.track().isEmpty() && s.chunks().isEmpty() && s.photos().isEmpty())
        val n = s.notices().single()
        assertEquals("""{"a":1}""", n.json)
        s.removeNotice(n.id)
        assertTrue(s.notices().isEmpty())
    }
}
