package pos.rider

import org.json.JSONObject
import java.io.File
import java.net.URI

/** What the approval gave this phone (RP-1, H-5): the hub's address and who it is there. */
data class Pairing(val origin: String, val deviceId: String, val deviceToken: String, val tenantId: String, val branchId: String)

data class HubRequest(val method: String, val path: String, val headers: Map<String, String> = emptyMap(), val body: String? = null,
    /** A picture instead of [body], as `image/jpeg`. */
    val jpeg: File? = null,
)

/** [status] null = no answer. The two times are the running clock's. Never logged: [data] has customer details. */
data class HubAnswer(val status: Int?, val code: String?, val details: JSONObject?, val data: JSONObject?, val sentElapsed: Long, val gotElapsed: Long) {
    companion object {
        fun none(sent: Long, got: Long) = HubAnswer(null, null, null, null, sent, got)

        /**
         * Every answer of the hub is `{ data }` or `{ error: { code } }`. Anything else below 500 is somebody else's (a
         * login page of another Wi-Fi) and counts as no answer: a tap must not leave the queue on it.
         */
        fun of(status: Int, body: String?, sent: Long, got: Long): HubAnswer {
            val o = try { JSONObject(body ?: "") } catch (_: Exception) { null }
            val error = o?.optJSONObject("error")
            val code = error?.optString("code", "")?.takeIf { it.isNotEmpty() }
            val data = o?.optJSONObject("data")
            if (status < 500 && (if (status in 200..299) data == null else code == null)) return none(sent, got)
            return HubAnswer(status, code, error?.optJSONObject("details"), data, sent, got)
        }
    }
}

/** One blocking call to the paired hub. [HubHttp] on the phone, a script in tests. */
fun interface HubCall {
    /**
     * Only over the Wi-Fi [connection] that `/health` was asked on: when the phone has moved to another one since, there is
     * no answer, and no token went out (RA-7).
     */
    fun call(request: HubRequest, connection: Long): HubAnswer
}

/** RA-7: Android's cleartext setting is fixed at build time, so the address is held here. */
object HubUrl {
    /** As a person types it: `192.168.1.10:3000`, with or without `http://`. */
    fun typed(input: String?): String? = input?.trim()?.let { origin(if ("://" in it) it else "http://$it") }

    /** `http://host:port` and nothing more, else null. */
    fun origin(input: String?): String? {
        val u = try { URI(input?.trim() ?: return null) } catch (_: Exception) { return null }
        if (u.scheme?.lowercase() != "http" || u.rawUserInfo != null || u.rawQuery != null || u.rawFragment != null) return null
        if (u.rawPath.orEmpty() !in setOf("", "/") || u.port !in 1..65535) return null
        val host = u.host?.lowercase()?.takeIf { it.isNotEmpty() } ?: return null
        return "http://$host:${u.port}"
    }

    /** The full address of [path] on the paired hub, or null when it would lead anywhere else. */
    fun of(origin: String?, path: String): String? {
        val base = origin(origin) ?: return null
        if (!path.startsWith("/") || path.startsWith("//")) return null
        val u = try { URI(base + path) } catch (_: Exception) { return null }
        return if ("http://${u.host}:${u.port}" == base) base + path else null
    }
}

/** RP-1: before there is a device token. */
object PairRequests {
    private const val NAME_MAX = 40

    fun create(deviceName: String) =
        HubRequest("POST", "/pair/requests", body = JSONObject().put("device_name", deviceName.trim().take(NAME_MAX).ifEmpty { "Rider phone" }).put("hardware_hint", "rider").toString())

    fun poll(requestId: String, secret: String) = HubRequest("GET", "/pair/requests/$requestId", mapOf("X-Poll-Secret" to secret))
}

/** The calls of 12r-plan phase 2. RA-9: none of them has an `X-Client-Version`. */
object HubRequests {
    /** RA-7: no token, it is asked before one may be sent. */
    fun health() = HubRequest("GET", "/health")

    fun roster(p: Pairing) = HubRequest("GET", "/queries/staff-roster", device(p))

    fun myTrips(p: Pairing, session: String) = HubRequest("GET", "/queries/my-trips", session(p, session))

    /** §7, RP-4: the hub picks the rider app's releases from the device's type. */
    fun latestApk(p: Pairing) = HubRequest("GET", "/app/android/latest", device(p))
    fun apk(p: Pairing, versionCode: Long) = HubRequest("GET", "/app/android/$versionCode.apk", device(p))

    fun pin(p: Pairing, staffId: String, pin: String, takeover: Boolean) =
        HubRequest("POST", "/auth/pin", device(p), JSONObject().put("staff_id", staffId).put("pin", pin).put("takeover", takeover).toString())

    fun logout(p: Pairing, session: String) = HubRequest("POST", "/auth/logout", session(p, session), "{}")

    /** [at] = the tap's hub time, worked out now, at the sending (RC-2). The same command_id on every try (RS-4). */
    fun command(t: Tap, p: Pairing, session: String, at: Long) = HubRequest(
        "POST", "/commands/" + Commands.path(t.type), session(p, session) + ("X-Queued-At" to at.toString()),
        commandBody(t, p, at).toString(),
    )

    fun commandBody(t: Tap, p: Pairing, at: Long): JSONObject =
        JSONObject()
            .put("command_id", t.commandId).put("command_type", t.type).put("tenant_id", p.tenantId).put("branch_id", p.branchId)
            .put("device_id", p.deviceId).put("actor_id", t.staffId).put("occurred_at", at).put("payload", JSONObject(t.payload))

    /** §6.5, PH-2. [doorPaymentId]: the row that stands at the hub (DP-9). */
    fun photo(p: Pairing, session: String, doorPaymentId: String, jpeg: File) = HubRequest("POST", "/delivery/door-payments/$doorPaymentId/photo", session(p, session), jpeg = jpeg)

    /** §6.9: the device token is enough, an ended session must not lose the trail. */
    fun track(p: Pairing, body: String) = HubRequest("POST", "/delivery/track", device(p), body)

    private fun device(p: Pairing) = mapOf("Authorization" to "Bearer ${p.deviceToken}")
    private fun session(p: Pairing, token: String) = device(p) + ("X-Session-Token" to token)
}

/**
 * RA-7: no token leaves the phone before `/health` named our branch, once per Wi-Fi connection and again after a failed
 * call. Another Wi-Fi with the same address range has another hub, or none.
 */
class HubGate {
    @Volatile private var good: Long? = null

    fun open(connection: Long): Boolean = good == connection

    fun onHealth(connection: Long, answer: HubAnswer, branchId: String): Boolean {
        val ours = answer.status == 200 && answer.data?.optString("branch_id", "") == branchId
        good = if (ours) connection else null
        return ours
    }

    fun onFailed() {
        good = null
    }
}
