package pos.rider

import org.json.JSONArray
import org.json.JSONObject

/** 12r §8.2 `state()` and event `state`: one object for the screens, never a token. Typed in apps/client/src/features/rider/native.ts. */
object RiderState {
    /** The first run (RA-3): true = granted, or this Android does not ask for it. */
    data class Permissions(val notifications: Boolean, val battery: Boolean, val exactAlarms: Boolean, val location: Boolean)
    data class Version(val name: String, val code: Int, val update: UpdateState)

    fun of(store: Store, vault: Vault, phone: Phone, network: String, pairError: String?, version: Version, permissions: Permissions, recording: Boolean): JSONObject = store.tx {
        JSONObject()
            .put("version", JSONObject().put("name", version.name).put("code", version.code).put("update", version.update.wire))
            .put("permissions", JSONObject().put("notifications", permissions.notifications).put("battery", permissions.battery).put("exact_alarms", permissions.exactAlarms).put("location", permissions.location))
            .put("tracking", JSONObject().put("on", store.get(Tracker.ON) == "1").put("told", store.get(Prefs.LOCATION_TOLD) != null).put("recording", recording))
            .put("language", store.get(Prefs.LANGUAGE) ?: "en")
            .put("network", network)
            .put("hub", store.get(Prefs.HUB).orNull())
            .put("paired", vault.pairing != null)
            .put("pairing", JSONObject().put("code", vault.pending?.code.orNull()).put("error", pairError.orNull()))
            .put("people", JSONArray(People.of(store).map { JSONObject().put("staff_id", it.staffId).put("name", it.name) }))
            .put("session", vault.session?.let { JSONObject().put("staff_id", it.staffId).put("name", it.name).put("signed_in", it.token != null).put("rules_read", Rules.read(store, it.staffId)) }.orNull())
            .put("trips", JSONArray(store.trips().map(TripJson::json)))
            .put("queue", JSONArray(taps(store, phone)))
            .put("photos", JSONArray(store.photos().filter { it.draft }.map { JSONObject().put("photo_id", it.photoId).put("order_id", it.orderId).put("mode_id", it.modeId).put("reference", it.reference).put("at", it.at).put("ready", it.state == Photo.READY) }))
            .put("notices", JSONArray(store.notices().map { JSONObject(it.json).put("id", it.id) }))
            .put("hub_ms", store.hubTime(phone.stamp()))
            .put("returned", Returned.of(store, vault.session?.staffId))
    }

    /** One per tap, however many commands it has. `undo_ms` = what is left of the 10 s. */
    private fun taps(store: Store, phone: Phone): List<JSONObject> =
        store.queue().map { it.onBoot(phone.bootId()) }.groupBy { it.tapId }.map { (id, rows) ->
            JSONObject().put("command_id", id).put("staff_id", rows[0].staffId).put("order_id", rows[0].orderId).put("trip_id", rows[0].tripId)
                .put("undo_ms", rows.minOf { it.sendAfter - phone.elapsed() }.coerceAtLeast(0)).put("stuck", rows.any { it.stuck })
        }

    private fun Any?.orNull(): Any = this ?: JSONObject.NULL
}
