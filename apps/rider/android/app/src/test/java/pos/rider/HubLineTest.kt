package pos.rider

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread

/** QA R-50: which call is asked a second time. A small hub of our own: [answers] says for each line how many calls it answers before it is dead. */
class HubLineTest {
    private val server = ServerSocket(0, 10, InetAddress.getLoopbackAddress())
    private val client = OkHttpClient.Builder().retryOnConnectionFailure(false).build()

    /** "line method", in the order they came. */
    private val seen = CopyOnWriteArrayList<String>()

    private fun hub(vararg answers: Int) {
        thread(isDaemon = true) {
            for ((line, n) in answers.withIndex()) {
                val socket = try { server.accept() } catch (_: IOException) { return@thread }
                thread(isDaemon = true) { socket.use { serve(it, line + 1, n) } }
            }
        }
    }

    private fun serve(socket: Socket, line: Int, answers: Int) {
        val input = socket.getInputStream().bufferedReader()
        var left = answers
        while (true) {
            val first = input.readLine() ?: return
            var length = 0
            while (true) {
                val h = input.readLine() ?: return
                if (h.isEmpty()) break
                if (h.startsWith("Content-Length:", ignoreCase = true)) length = h.substringAfter(":").trim().toInt()
            }
            repeat(length) { input.read() }
            seen += "$line ${first.substringBefore(" ")}"
            if (left-- == 0) return // dead: closed without a word
            socket.getOutputStream().run { write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok".toByteArray()); flush() }
        }
    }

    private fun ask(post: Boolean = false): String {
        val b = Request.Builder().url("http://${server.inetAddress.hostAddress}:${server.localPort}/x")
        if (post) b.post("{}".toRequestBody())
        return HubLine.send(client, b.build(), 5).use { it.body!!.string() }
    }

    @After fun close() {
        client.connectionPool.evictAll()
        server.close()
    }

    @Test fun aGetOnADeadOldLineIsAskedOnceMoreOnANewOne() {
        hub(1, 1)
        assertEquals("ok", ask())
        assertEquals("ok", ask())
        assertEquals(listOf("1 GET", "1 GET", "2 GET"), seen.toList())
    }

    @Test fun onlyOnce() {
        hub(1, 0, 1)
        ask()
        assertThrows(IOException::class.java) { ask() }
        assertEquals(listOf("1 GET", "1 GET", "2 GET"), seen.toList())
    }

    @Test fun aNewLineThatDiesIsNotTriedAgain() {
        hub(0, 1)
        assertThrows(IOException::class.java) { ask() }
        assertEquals(listOf("1 GET"), seen.toList())
    }

    @Test fun aTapIsNeverSentTwice() {
        hub(1, 1)
        ask()
        assertThrows(IOException::class.java) { ask(post = true) }
        assertEquals(listOf("1 GET", "1 POST"), seen.toList())
    }
}
