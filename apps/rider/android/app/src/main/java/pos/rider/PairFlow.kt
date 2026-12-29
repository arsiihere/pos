package pos.rider

import org.json.JSONObject

/** A request that waits for its approval; [Vault] keeps it, so the code stays when the app is killed at the counter. */
data class Pending(val origin: String, val requestId: String, val secret: String, val code: String)

/**
 * 12r RP-1: hub address → `/health` → `POST /pair/requests` → the code → approved. On the worker thread, as [RiderLoop].
 * Answers a reason (below) or null = fine; a hub error code stands for itself. No device token is in any of these calls.
 */
class PairFlow(
    private val vault: Vault,
    private val store: Store,
    private val hubAt: (String) -> HubCall,
    private val wifi: () -> Long?,
    private val log: (String, Map<String, Any?>) -> Unit,
) {
    companion object {
        const val POLL_MS = 3_000L
        const val NO_WIFI = "no_wifi"
        const val NO_HUB = "no_hub"
        const val BAD_ADDRESS = "bad_address"
        const val GUEST = "guest"
        const val NOT_POS = "not_pos"
        const val HOST_NOT_ALLOWED = "host_not_allowed"
        const val STARTING = "starting"
        const val OTHER_BRANCH = "other_branch"
        const val ALREADY_PAIRED = "already_paired"
        /** "Approve this phone as a Rider phone". */
        const val NOT_RIDER = "not_rider"
        const val EXPIRED = "expired"

        /** 05b M-16's table for a `/health` answer; null = a POS hub that is ready. */
        fun check(a: HubAnswer): String? {
            if (a.status == null) return NO_HUB
            val d = a.data ?: return if (a.code == "HOST_NOT_ALLOWED") HOST_NOT_ALLOWED else NOT_POS
            return when {
                d.keys().asSequence().toList() == listOf("status") -> GUEST
                d.isNull("hub_version") -> NOT_POS
                d.optString("status", "") != "ready" || !d.optBoolean("provisioned") -> STARTING
                else -> null
            }
        }
    }

    val code: String? get() = vault.pending?.code

    /** Why the last request ended without a pairing: [NOT_RIDER] or [EXPIRED]. */
    @Volatile var error: String? = null
        private set

    /** A paired phone may only follow its own hub to a new address: everything on it stays. */
    fun setHub(address: String?): String? {
        val origin = HubUrl.typed(address) ?: return BAD_ADDRESS
        val connection = wifi() ?: return NO_WIFI
        val a = hubAt(origin).call(HubRequests.health(), connection)
        check(a)?.let { return it }
        val p = vault.pairing
        if (p != null) {
            if (a.data?.optString("branch_id", "") != p.branchId) return OTHER_BRANCH
            vault.pairing = p.copy(origin = origin)
        } else if (vault.pending?.origin != origin) {
            vault.pending = null
        }
        store.tx { store.set(Prefs.HUB, origin) }
        return null
    }

    fun start(deviceName: String): String? {
        if (vault.pairing != null) return ALREADY_PAIRED
        val origin = store.get(Prefs.HUB) ?: return NO_HUB
        val connection = wifi() ?: return NO_WIFI
        val a = hubAt(origin).call(PairRequests.create(deviceName), connection)
        if (a.status == null) return NO_HUB
        val d = a.data ?: return a.code ?: NO_HUB
        error = null
        vault.pending = Pending(origin, d.getString("request_id"), d.getString("poll_secret"), d.getString("display_code"))
        log("pair_requested", emptyMap())
        return null
    }

    /** true = ask again in [POLL_MS]. */
    fun poll(): Boolean {
        val w = vault.pending ?: return false
        val connection = wifi() ?: return true
        val a = hubAt(w.origin).call(PairRequests.poll(w.requestId, w.secret), connection)
        when (AnswerRule.of(a.status, a.code)) {
            Outcome.Retry -> return true
            is Outcome.Done -> Unit
            else -> return end(EXPIRED)
        }
        val d = a.data!!
        if (d.optString("status", "") != "approved") return true
        if (d.optString("device_type", "") != "rider") return end(NOT_RIDER)
        val pairing = pairing(w.origin, d) ?: return end(EXPIRED)
        vault.pairing = pairing // before the request is forgotten: the hub gives the token only while it lives
        return end(null)
    }

    /** null = fetched too late (the hub has forgotten the token), or an answer without its ids. */
    private fun pairing(origin: String, d: JSONObject): Pairing? =
        try { Pairing(origin, d.getString("device_id"), d.getString("device_token"), d.getString("tenant_id"), d.getString("branch_id")) } catch (_: Exception) { null }

    private fun end(why: String?): Boolean {
        error = why
        vault.pending = null
        log("pair_ended", mapOf("code" to (why ?: "paired")))
        return false
    }
}
