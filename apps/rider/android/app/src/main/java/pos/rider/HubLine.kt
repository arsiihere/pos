package pos.rider

import okhttp3.Call
import okhttp3.Connection
import okhttp3.EventListener
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Proxy
import java.util.concurrent.TimeUnit

/**
 * 12r QA R-50: a line kept open from an earlier call may be dead without the phone knowing. Then a GET is asked once more, on
 * a new line; never when an answer had begun, and never anything but a GET: a tap has its own queue (RS-4).
 */
object HubLine {
    fun send(client: OkHttpClient, request: Request, seconds: Long): Response {
        val line = Line()
        val one = client.newBuilder().callTimeout(seconds, TimeUnit.SECONDS).eventListener(line).build()
        return try {
            one.newCall(request).execute()
        } catch (e: IOException) {
            if (request.method != "GET" || !line.old || line.answered) throw e
            client.connectionPool.evictAll()
            one.newCall(request).execute()
        }
    }

    private class Line : EventListener() {
        @Volatile private var made = false
        @Volatile private var got = false
        @Volatile var answered = false
            private set
        val old: Boolean get() = got && !made

        override fun connectStart(call: Call, inetSocketAddress: InetSocketAddress, proxy: Proxy) { made = true }
        override fun connectionAcquired(call: Call, connection: Connection) { got = true }
        override fun responseHeadersEnd(call: Call, response: Response) { answered = true }
    }
}
