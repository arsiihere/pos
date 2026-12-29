package pos.rider

import android.net.Network
import okhttp3.Dns
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * 12r RA-5, RA-7: a call to the paired hub over the staff Wi-Fi itself, also when that Wi-Fi has no internet and Android
 * would rather use mobile data. No Wi-Fi, another address or a redirect → no answer. Blocking.
 */
class HubHttp(private val origin: () -> String?, private val network: (Long) -> Network?, private val phone: Phone) : HubCall {
    private var bound: Pair<Network, OkHttpClient>? = null

    override fun call(request: HubRequest, connection: Long): HubAnswer {
        val sent = phone.elapsed()
        return try {
            execute(request, connection, if (request.jpeg == null) 10 else 30)?.use { HubAnswer.of(it.code, it.body?.string(), sent, phone.elapsed()) } ?: HubAnswer.none(sent, sent)
        } catch (_: Exception) {
            HubAnswer.none(sent, phone.elapsed())
        }
    }

    /** The answer's body into [dest]; false on any failure, and a part of a file does not stay. */
    fun download(request: HubRequest, connection: Long, dest: File): Boolean {
        val part = File(dest.parentFile, dest.name + ".part")
        return try {
            val ok = execute(request, connection, 10 * 60)?.use { r ->
                val body = r.body
                if (r.code != 200 || body == null) false else { part.outputStream().use { body.byteStream().copyTo(it) }; true }
            } ?: false
            ok && part.renameTo(dest)
        } catch (_: Exception) {
            false
        } finally {
            part.delete()
        }
    }

    /** null = no such address or no longer that connection: nothing was sent. */
    private fun execute(request: HubRequest, connection: Long, seconds: Long): Response? {
        val url = HubUrl.of(origin(), request.path) ?: return null
        val network = network(connection) ?: return null
        val b = Request.Builder().url(url).method(request.method, request.jpeg?.asRequestBody(JPEG) ?: request.body?.toRequestBody(JSON))
        request.headers.forEach { (k, v) -> b.header(k, v) }
        return client(network).newBuilder().callTimeout(seconds, TimeUnit.SECONDS).build().newCall(b.build()).execute()
    }

    /** One client per Wi-Fi connection: a pooled socket of the last one must not be used again. */
    @Synchronized
    private fun client(network: Network): OkHttpClient {
        bound?.let { (n, c) -> if (n == network) return c else c.connectionPool.evictAll() }
        return OkHttpClient.Builder()
            .socketFactory(network.socketFactory)
            .dns(object : Dns { override fun lookup(hostname: String) = network.getAllByName(hostname).toList() })
            .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
            .connectTimeout(3, TimeUnit.SECONDS)
            .build().also { bound = network to it }
    }

    private companion object {
        val JSON = "application/json".toMediaType()
        val JPEG = "image/jpeg".toMediaType()
    }
}
