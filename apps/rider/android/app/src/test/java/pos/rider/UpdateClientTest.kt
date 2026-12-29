package pos.rider

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.security.MessageDigest

/** 12r §7 Update (12r-plan 2.8). The policy and the files as 05b M-15; the window is this app's own. */
class UpdateClientTest {
    private val dir = Files.createTempDirectory("upd").toFile()
    @After fun tearDown() { dir.deleteRecursively() }

    private val apk = "fake apk bytes".toByteArray()
    private fun sha(b: ByteArray) = MessageDigest.getInstance("SHA-256").digest(b).joinToString("") { "%02x".format(it) }
    private var latest: Latest = Latest.Found(Release("0.1.6", 6, sha(apk)))
    private var bytes: ByteArray? = apk
    private var asked = 0
    private var downloads = 0
    private val installs = ArrayList<String>()
    private var out = false
    private var now = 1_000_000L
    private val states = ArrayList<UpdateState>()

    private val io = object : UpdateIo {
        override fun latest(connection: Long): Latest { asked++; return this@UpdateClientTest.latest }
        override fun download(release: Release, dest: File, connection: Long): Boolean { downloads++; dest.writeBytes(bytes ?: return false); return true }
        override fun install(apk: File) { installs += apk.name }
    }
    private fun client(current: Long = 5) = UpdateClient(current, dir, io, { now }, { out }, { it.run() }, { states += it }) { _, _ -> }

    @Test fun aNewerOneIsFetchedCheckedAndOffered() {
        val c = client()
        c.tick(1)
        assertEquals(UpdateState.READY, c.state)
        assertEquals(listOf(UpdateState.DOWNLOADING, UpdateState.READY), states)
        assertTrue("it waits for the rider", installs.isEmpty())
        assertTrue(c.install())
        assertEquals(listOf("6.apk"), installs)
        assertEquals(UpdateState.INSTALLING, c.state)
    }

    @Test fun sameOrOlderOrNone() {
        for (l in listOf(Latest.Found(Release("x", 5, sha(apk))), Latest.Found(Release("x", 4, sha(apk))), Latest.None, Latest.Failed)) {
            latest = l
            val c = client(); c.tick(1)
            assertEquals(UpdateState.NONE, c.state)
            assertFalse(c.install())
        }
        assertEquals(0, downloads)
    }

    @Test fun askedOncePerConnectionAndHourly() {
        latest = Latest.None
        val c = client()
        c.tick(1); c.tick(1)
        assertEquals(1, asked)
        c.tick(2)
        assertEquals(2, asked)
        now += 3_600_000
        c.tick(2)
        assertEquals(3, asked)
    }

    @Test fun nothingWhileATripIsOpen() {
        val c = client()
        out = true
        c.tick(1)
        assertEquals(0, asked)
        out = false; c.tick(1)
        out = true
        assertEquals("a trip came after the download", UpdateState.NONE, c.state)
        assertFalse(c.install())
        out = false
        assertEquals(UpdateState.READY, c.state)
    }

    @Test fun aWrongChecksumOrABrokenDownloadLeavesNoFile() {
        for (b in listOf("other".toByteArray(), null)) {
            bytes = b
            val c = client(); c.tick(1)
            assertEquals(UpdateState.NONE, c.state)
            assertTrue(dir.listFiles()!!.isEmpty())
        }
    }

    @Test fun afterARestartTheFileIsNotFetchedAgain_andAnInstalledOneIsRemoved() {
        client().tick(1)
        val c = client(); c.tick(1)
        assertEquals(1, downloads)
        assertEquals(UpdateState.READY, c.state)
        client(current = 6)
        assertTrue(dir.listFiles()!!.isEmpty())
    }

    @Test fun refusedByTheRiderItCanBeTriedAgain() {
        val c = client(); c.tick(1); c.install()
        c.ended()
        assertEquals(UpdateState.READY, c.state)
        assertTrue(c.install())
        latest = Latest.None; now += 3_600_000
        c.ended(); c.tick(1)
        assertEquals("withdrawn on the hub", UpdateState.NONE, c.state)
    }

    @Test fun theHubsAnswer() {
        fun of(status: Int, body: String) = Latest.of(HubAnswer.of(status, body, 0, 0))
        assertEquals(Latest.Found(Release("0.1.7", 7, "ab")), of(200, """{"data":{"version_name":"0.1.7","version_code":7,"sha256":"ab","staged_device_id":null}}"""))
        assertEquals(Latest.None, of(404, """{"error":{"code":"ROUTE_NOT_FOUND"}}"""))
        assertEquals(Latest.Failed, of(200, """{"data":{"version_code":7}}"""))
        assertEquals(Latest.Failed, of(403, """{"error":{"code":"DEVICE_TYPE_NOT_ALLOWED"}}"""))
        assertNull(HubAnswer.of(200, "<html>", 0, 0).status)
    }
}
