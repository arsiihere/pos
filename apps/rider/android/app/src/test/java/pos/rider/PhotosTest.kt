package pos.rider

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.nio.file.Files

/** 12r DP-4, PH-1: the picture is written down before the camera opens, and no file stays that has no row. */
class PhotosTest {
    private val dir: File = Files.createTempDirectory("photos").toFile()
    private val store = MemStore()
    private var ids = 0
    /** A "picture" is any text; "bad" is none. */
    private val shrink = Shrink { open -> open()?.use { it.readBytes() }?.takeIf { it.isNotEmpty() && String(it) != "bad" }?.let { "small ".toByteArray() + it } }
    private fun app() = Photos(store, dir, FakePhone(), { "P${++ids}" }, shrink)
    private val photos = app()
    private val dues = listOf(Due("CASH", "Cash", "cash", 174_000), Due("JC", "JazzCash", "static_qr", 158_000))

    init { store.saveTrips(listOf(trip("T1", stop("D12", dues = dues), stop("D13", dues = dues)))) }
    @After fun clean() { dir.deleteRecursively() }

    private fun shoot(p: Photo, what: String) = photos.cameraFile(p.photoId).writeText(what)
    private fun files() = dir.walkTopDown().filter { it.isFile }.map { it.name }.sorted().toList()
    private fun refused(why: String, block: () -> Unit) = try { block(); fail("expected $why") } catch (e: TapRefused) { assertEquals(why, e.why) }

    @Test fun takenShrunkAndTheBigOneGone() {
        val p = photos.begin("D12", "JC", " 0412 ")
        assertEquals("before the camera opens", listOf(p), store.photos())
        assertEquals(listOf("A", "0412", Photo.NEW), listOf(p.staffId, p.reference, p.state))
        shoot(p, "one")
        assertEquals(p.copy(state = Photo.READY), photos.finish())
        assertEquals("small one", photos.file(p.photoId).readText())
        assertEquals(listOf("P1.jpg"), files())
        assertFalse(photos.cameraFile(p.photoId).exists())
    }

    @Test fun aNewOneReplacesTheOldOne_aCancelledOneDoesNot() {
        shoot(photos.begin("D12", "JC", null), "one"); photos.finish()
        photos.begin("D12", "JC", null); photos.cancel()
        assertEquals(listOf("P1"), store.photos().map { it.photoId })
        photos.begin("D12", "JC", null)
        assertNull("an empty file is no picture", photos.finish())
        shoot(photos.begin("D12", "JC", null), "bad")
        assertNull(photos.finish())
        assertEquals(listOf("P1"), store.photos().map { it.photoId })
        photos.begin("D12", "JC", null)
        assertEquals("P5", photos.finish { "two".byteInputStream() }!!.photoId)
        assertEquals(listOf("P5"), store.photos().map { it.photoId })
        assertEquals(listOf("P5.jpg"), files())
    }

    /** M4 */
    @Test fun theAppIsEndedBehindTheCamera() {
        val p = photos.begin("D12", "JC", "0412")
        val again = app()
        again.recover(); again.sweep()
        assertEquals("still open: left alone", listOf(p), store.photos())
        shoot(p, "one")
        app().recover()
        assertEquals(listOf(p.copy(state = Photo.READY)), store.photos())
        assertEquals("small one", photos.file(p.photoId).readText())
        assertNull("Android's answer comes after", photos.finish())
        assertEquals(1, store.photos().size)
    }

    @Test fun onlyForAWalletOrCardOfAnOpenStop() {
        refused("bad_choice") { photos.begin("D12", "CASH", null) }
        refused("bad_choice") { photos.begin("D12", "NO", null) }
        refused("bad_choice") { photos.begin("D12", "JC", "1".repeat(41)) }
        refused("not_found") { photos.begin("D99", "JC", null) }
        store.saveTrips(listOf(trip("T1", stop("D12", state = "delivered", dues = dues))))
        refused("already_done") { photos.begin("D12", "JC", null) }
        assertTrue(store.photos().isEmpty())
    }

    @Test fun theStopIsMarkedWhileTheCameraIsOpen() {
        val p = photos.begin("D12", "JC", null)
        store.removePhoto(p.photoId) // as every tap does (Taps)
        shoot(p, "one")
        assertNull(photos.finish())
        photos.sweep()
        assertEquals(emptyList<String>(), files())
    }

    @Test fun orWhileItIsMadeSmall() {
        val slow = Photos(store, dir, FakePhone(), { "P${++ids}" }, { open -> store.photos().forEach { store.removePhoto(it.photoId) }; open()?.use { it.readBytes() } })
        slow.begin("D12", "JC", null)
        assertNull(slow.finish { "one".byteInputStream() })
        assertTrue(store.photos().isEmpty() && files().isEmpty())
    }

    @Test fun sweepKeepsWhatIsOnATapAndDropsTheRest() {
        for (o in listOf("D12", "D13")) { shoot(photos.begin(o, "JC", null), o); photos.finish() }
        store.savePhoto(store.photos()[0].copy(state = Photo.SEND, doorPaymentId = "DP"))
        File(dir, "x.jpg.part").writeText("x")
        store.saveTrips(emptyList())
        photos.sweep()
        assertEquals(listOf("P1"), store.photos().map { it.photoId })
        assertEquals(listOf("P1.jpg"), files())
        photos.drop("P1")
        assertEquals("on a tap: not his to remove any more", 1, store.photos().size)
    }

    @Test fun theSizes() {
        assertEquals(1280 to 960, PhotoRules.fit(4000, 3000, 1280))
        assertEquals(720 to 1280, PhotoRules.fit(1080, 1920, 1280))
        assertEquals(800 to 600, PhotoRules.fit(800, 600, 1280))
        assertEquals(1280 to 1, PhotoRules.fit(9000, 3, 1280))
        assertEquals(listOf(1, 1, 1, 2, 2, 4), listOf(800, 1280, 2559, 2560, 4000, 5120).map { PhotoRules.sample(it, 100) })
        val asked = ArrayList<Pair<Int, Int>>()
        val out = PhotoRules.smallest { e, q -> asked += e to q; ByteArray(if (e == 1280) 400 * 1024 + 1 else 400 * 1024) }
        assertEquals(400 * 1024, out!!.size)
        assertEquals(listOf(1280 to 85, 1280 to 70, 1280 to 55, 1280 to 40, 960 to 85), asked)
        assertNull(PhotoRules.smallest { _, _ -> ByteArray(500_000) })
        assertArrayEquals(ByteArray(3), PhotoRules.smallest { _, _ -> ByteArray(3) })
    }
}
