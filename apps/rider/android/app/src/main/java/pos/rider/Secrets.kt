package pos.rider

import org.json.JSONObject

/** RA-7: encrypted storage for the tokens. [PrefsSecrets] on the phone. */
interface Secrets {
    fun get(key: String): String?
    /** null removes it. true = written. */
    fun put(key: String, value: String?): Boolean
}

/** Who is signed in. [token] null = the session ended: his trip and taps stay, he enters his PIN again (RS-2, RS-3). */
data class Session(val staffId: String, val name: String, val token: String?)

/** Pairing and session, each one value, so that a token can never stand beside another rider's id. */
class Vault(private val secrets: Secrets) {
    var pairing: Pairing?
        get() = read("pairing") { Pairing(it.getString("origin"), it.getString("device_id"), it.getString("device_token"), it.getString("tenant_id"), it.getString("branch_id")) }
        set(p) = write("pairing", p?.let {
            JSONObject().put("origin", it.origin).put("device_id", it.deviceId).put("device_token", it.deviceToken).put("tenant_id", it.tenantId).put("branch_id", it.branchId)
        })

    var session: Session?
        get() = read("session") { Session(it.getString("staff_id"), it.getString("name"), it.str("token")) }
        set(s) = write("session", s?.let { JSONObject().put("staff_id", it.staffId).put("name", it.name).put("token", it.token) })

    /** RP-1: a pairing request that waits for its approval. */
    var pending: Pending?
        get() = read("pending") { Pending(it.getString("origin"), it.getString("request_id"), it.getString("secret"), it.getString("code")) }
        set(p) = write("pending", p?.let { JSONObject().put("origin", it.origin).put("request_id", it.requestId).put("secret", it.secret).put("code", it.code) })

    /** RL-3: the relay's key and token; as the session, only from a sign-in on the staff Wi-Fi. */
    var relay: RelayKey?
        get() = read("relay") { RelayKey.of(it.getString("url"), it.getString("token"), it.getString("key_id"), B64.decode(it.getString("key"))) }
        set(k) = write("relay", k?.let { JSONObject().put("url", it.url).put("token", it.token).put("key_id", it.keyId).put("key", B64.encode(it.key)) })

    fun clear() {
        session = null
        relay = null
        pending = null
        pairing = null
    }

    private fun <T> read(key: String, block: (JSONObject) -> T): T? = try { secrets.get(key)?.let { block(JSONObject(it)) } } catch (_: Exception) { null }

    private fun write(key: String, value: JSONObject?) {
        if (!secrets.put(key, value?.toString())) throw IllegalStateException("secure store not writable")
    }
}

/**
 * As apps/tablet (05b M-22): a store that may fail to open or to read (EncryptedSharedPreferences after an Android
 * update throws e.g. `AEADBadTagException`). A failure reads as nothing, never as a crash loop.
 */
class Tolerant<T : Any>(private val open: () -> T, private val reset: () -> Unit = {}) {
    private var value: T? = null

    private fun get(): T? = value ?: try { open().also { value = it } } catch (_: Exception) { null }

    @Synchronized
    fun <R> read(default: R, block: (T) -> R): R {
        val v = get() ?: return default
        return try { block(v) } catch (_: Exception) { default }
    }

    /** A store that cannot open is made new once ([reset]) and tried again. */
    @Synchronized
    fun write(block: (T) -> Unit): Boolean {
        val v = get() ?: run {
            try { reset() } catch (_: Exception) {}
            get()
        } ?: return false
        return try { block(v); true } catch (_: Exception) { false }
    }
}
