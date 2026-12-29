package pos.rider

import android.net.Network
import okhttp3.Dns
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

/**
 * 12r RA-5, RA-7: a call to the paired hub over the staff Wi-Fi itself, also when that Wi-Fi has no internet and Android
 * would rather use mobile data. No Wi-Fi, another address or a redirect → no answer. Blocking.
 */
class HubHttp(private val origin: () -> String?, private val wifi: () -> Network?, private val phone: Phone) : HubCall {
    private var bound: Pair<Network, OkHttpClient>? = null

    override fun call(request: HubRequest): HubAnswer {
        val sent = phone.elapsed()
        return try {
            val url = HubUrl.of(origin(), request.path)
            val network = wifi()
            if (url == null || network == null) return HubAnswer.none(sent, sent)
            val b = Request.Builder().url(url).method(request.method, request.body?.toRequestBody(JSON))
            request.headers.forEach { (k, v) -> b.header(k, v) }
            client(network).newCall(b.build()).execute().use { HubAnswer.of(it.code, it.body?.string(), sent, phone.elapsed()) }
        } catch (_: Exception) {
            HubAnswer.none(sent, phone.elapsed())
        }
    }

    /** One client per Wi-Fi connection: a pooled socket of the last one must not be used again. */
    @Synchronized
    private fun client(network: Network): OkHttpClient {
        bound?.let { (n, c) -> if (n == network) return c else c.connectionPool.evictAll() }
        return OkHttpClient.Builder()
            .socketFactory(network.socketFactory)
            .dns(object : Dns { override fun lookup(hostname: String) = network.getAllByName(hostname).toList() })
            .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
            .connectTimeout(3, TimeUnit.SECONDS).callTimeout(10, TimeUnit.SECONDS)
            .build().also { bound = network to it }
    }

    private companion object {
        val JSON = "application/json".toMediaType()
    }
}
