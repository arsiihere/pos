package pos.rider

import org.json.JSONArray
import org.json.JSONObject

/** The `my-trips` answer (12r §6.6) → [Trip], and a trip as the phone stores it. */
object TripJson {
    /** [data] = the answer's `data`; its trips are the caller's own. Throws on a shape it does not know. */
    fun fromAnswer(data: JSONObject, staffId: String): List<Trip> = data.getJSONArray("trips").objects().map { trip(it, staffId) }

    /** §3.7a "The rider is told" (QA R-24): the cash given back to him in the last 7 days, as the screens show it. */
    fun returned(data: JSONObject): JSONArray = JSONArray(
        data.optJSONArray("returned").objects().map {
            JSONObject().put("token_label", it.getString("token_label")).put("cash_minor", it.getLong("cash_minor")).put("at", it.getLong("at")).put("by_name", it.str("by_name"))
        },
    )

    fun decode(json: String): Trip = JSONObject(json).let { trip(it, it.getString("staff_id")) }

    fun encode(t: Trip): String = json(t).toString()

    fun json(t: Trip): JSONObject = JSONObject()
        .put("trip_id", t.tripId).put("staff_id", t.staffId).put("dispatched_at", t.dispatchedAt).put("float_minor", t.floatMinor)
        .put("stops", JSONArray(t.stops.map(::stopJson)))

    private fun trip(o: JSONObject, staffId: String) =
        Trip(o.getString("trip_id"), staffId, o.getLong("dispatched_at"), o.long("float_minor") ?: 0, o.getJSONArray("stops").objects().map(::stop))

    private fun stop(o: JSONObject): Stop = stopOf(o).let { it.copy(paidBy = paidBy(o, it.dues)) }

    /** As stored, or from the hub's `door_payment`, which names the mode by its id only; not in [dues] = no name. */
    private fun paidBy(o: JSONObject, dues: List<Due>): PaidBy? {
        o.optJSONObject("paid_by")?.let { return PaidBy(it.getString("label"), it.getString("kind"), it.getLong("amount_minor")) }
        val d = o.optJSONObject("door_payment") ?: return null
        val mode = dues.firstOrNull { it.modeId == d.str("mode_id") }
        return PaidBy(mode?.label ?: "", mode?.kind ?: "", d.getLong("shown_minor"))
    }

    private fun stopOf(o: JSONObject) = Stop(
        orderId = o.getString("order_id"),
        tokenLabel = o.getString("token_label"),
        state = o.getString("state"),
        said = o.str("said") ?: o.str("rider_said"), // as stored, or the hub's name for it
        contact = Contact(o.str("customer_name"), o.str("phone"), o.str("area_name"), o.str("address_text"), o.str("landmark"), o.str("note"))
            .takeIf { it != Contact(null, null, null, null, null, null) },
        promisedAt = o.long("promised_at"),
        items = o.optJSONArray("items").objects().map { Item(it.getInt("qty"), it.getString("name")) },
        paid = o.optBoolean("paid"),
        sentAgain = o.optBoolean("sent_again"),
        dues = o.optJSONArray("dues").objects().map { Due(it.getString("mode_id"), it.getString("label"), it.getString("kind"), it.getLong("due_minor")) },
        paysWithMinor = o.long("pays_with_minor"),
        changeMinor = o.long("change_minor"),
        bag = o.str("bag"),
    )

    /** put(name, null) leaves the name out. */
    private fun stopJson(s: Stop) = JSONObject()
        .put("order_id", s.orderId).put("token_label", s.tokenLabel).put("state", s.state).put("said", s.said).put("bag", s.bag)
        .put("customer_name", s.contact?.name).put("phone", s.contact?.phone).put("area_name", s.contact?.area)
        .put("address_text", s.contact?.address).put("landmark", s.contact?.landmark).put("note", s.contact?.note)
        .put("promised_at", s.promisedAt)
        .put("items", JSONArray(s.items.map { JSONObject().put("qty", it.qty).put("name", it.name) }))
        .put("paid", s.paid).put("sent_again", s.sentAgain)
        .put("dues", JSONArray(s.dues.map { JSONObject().put("mode_id", it.modeId).put("label", it.label).put("kind", it.kind).put("due_minor", it.dueMinor) }))
        .put("pays_with_minor", s.paysWithMinor).put("change_minor", s.changeMinor)
        .put("paid_by", s.paidBy?.let { JSONObject().put("label", it.label).put("kind", it.kind).put("amount_minor", it.amountMinor) })
}

fun JSONObject.str(key: String): String? = if (isNull(key)) null else getString(key)
fun JSONObject.long(key: String): Long? = if (isNull(key)) null else getLong(key)
fun JSONArray?.objects(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).map { getJSONObject(it) }
