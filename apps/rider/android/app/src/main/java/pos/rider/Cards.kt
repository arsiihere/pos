package pos.rider

import org.json.JSONArray
import org.json.JSONObject

/** What a [Notice] says: labels, amounts and codes; the screens word it in the rider's language. Never customer details. */
object Cards {
    fun tapJson(c: TapCard): JSONObject = JSONObject().put("token_label", c.tokenLabel).put("what", c.what).put("amount_minor", c.amountMinor).put("mode", c.mode)
    fun tapCard(o: JSONObject) = TapCard(o.getString("token_label"), o.getString("what"), o.long("amount_minor"), o.str("mode"))

    /** RC-3: "D12: the counter marked this Delivered". [at] = when he tapped, hub time. */
    fun refused(t: Tap, a: HubAnswer, at: Long): String =
        JSONObject().put("kind", "refused").put("tap", tapJson(t.card)).put("at", at).put("code", a.code).put("state", a.details?.str("state")).toString()

    /** §3.9 and RS-6: "2 taps of Owais were never sent: D11 …, D12 …". [rider] null = the phone's own rider. One line per tap, a wallet payment's by its first command. */
    fun notSent(rider: String?, taps: List<Tap>): String =
        JSONObject().put("kind", "not_sent").put("rider", rider).put("taps", JSONArray(taps.distinctBy { it.tapId }.map { tapJson(it.card) })).toString()
}
