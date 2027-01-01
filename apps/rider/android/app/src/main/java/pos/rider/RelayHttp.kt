package pos.rider

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/** 12r §6.12 `POST /v1/rider-relay/phone`, over whatever internet the phone has (RA-5). Only `https` ([RelayKey.of]). Blocking; logs nothing. */
class RelayHttp(private val app: Context) : RelayCall {
    private val client = OkHttpClient.Builder()
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .connectTimeout(5, TimeUnit.SECONDS).callTimeout(15, TimeUnit.SECONDS)
        .build()

    override fun call(key: RelayKey, up: RelayUp?, ack: List<String>): RelayReply {
        if (!internet()) return RelayReply.Offline
        return try {
            val body = JSONObject().put("ack", JSONArray(ack))
            if (up != null) body.put("up", JSONObject().put("slot", up.slot.wire).put("msg_id", up.msgId).put("key_id", up.keyId).put("sealed", B64.encode(up.sealed)))
            val request = Request.Builder().url(key.url).method("POST", body.toString().toRequestBody(JSON)).header("Authorization", "Bearer ${key.token}").build()
            client.newCall(request).execute().use { r ->
                if (r.code != 200) return RelayReply.NoAnswer
                RelayReply.Down(RelayWire.down(r.body?.string() ?: ""))
            }
        } catch (_: Exception) {
            RelayReply.NoAnswer
        }
    }

    private fun internet(): Boolean {
        val cm = app.getSystemService(ConnectivityManager::class.java)
        val c = cm.getNetworkCapabilities(cm.activeNetwork ?: return false) ?: return false
        return c.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && c.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }

    private companion object {
        val JSON = "application/json".toMediaType()
    }
}
