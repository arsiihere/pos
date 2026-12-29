package pos.rider

import org.json.JSONArray
import org.json.JSONObject

/** 12r §8.2 `state()` and event `state`: one object for the screens, never a token. Typed in apps/client/src/features/rider/native.ts. */
object RiderState {
    data class Version(val name: String, val code: Int, val update: UpdateState)

    fun of(store: Store, vault: Vault, phone: Phone, onWifi: Boolean, pairError: String?, version: Version): JSONObject = store.tx {
        JSONObject()
            .put("version", JSONObject().put("name", version.name).put("code", version.code).put("update", version.update.wire))
            .put("language", store.get(Prefs.LANGUAGE) ?: "en")
            .put("network", if (onWifi) "wifi" else "none")
            .put("hub", store.get(Prefs.HUB).orNull())
            .put("paired", vault.pairing != null)
            .put("pairing", JSONObject().put("code", vault.pending?.code.orNull()).put("error", pairError.orNull()))
            .put("people", JSONArray(People.of(store).map { JSONObject().put("staff_id", it.staffId).put("name", it.name) }))
            .put("session", vault.session?.let { JSONObject().put("staff_id", it.staffId).put("name", it.name).put("signed_in", it.token != null) }.orNull())
            .put("trips", JSONArray(store.trips().map(TripJson::json)))
            .put("queue", JSONArray(taps(store, phone)))
            .put("notices", JSONArray(store.notices().map { JSONObject(it.json).put("id", it.id) }))
    }

    /** One per tap, however many commands it has. `undo_ms` = what is left of the 10 s. */
    private fun taps(store: Store, phone: Phone): List<JSONObject> =
        store.queue().map { it.onBoot(phone.bootId()) }.groupBy { it.tapId }.map { (id, rows) ->
            JSONObject().put("command_id", id).put("staff_id", rows[0].staffId).put("order_id", rows[0].orderId).put("trip_id", rows[0].tripId)
                .put("undo_ms", rows.minOf { it.sendAfter - phone.elapsed() }.coerceAtLeast(0)).put("stuck", rows.any { it.stuck })
        }

    private fun Any?.orNull(): Any = this ?: JSONObject.NULL
}
