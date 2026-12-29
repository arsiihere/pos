package pos.rider

import org.json.JSONObject

/** A [TrackRow] as the phone stores it. */
object TrackJson {
    fun encode(r: TrackRow): String = JSONObject()
        .put("trip_id", r.tripId).put("staff_id", r.staffId).put("at", stamp(r.at)).put("to", r.to?.let(::stamp)).put("tap", r.tap).put("reason", r.reason)
        .put("fix", r.fix?.let { JSONObject().put("lat", it.lat).put("lng", it.lng).put("acc", it.accuracyM.toDouble()).put("spd", it.speed?.toDouble()).put("mock", it.mock) })
        .toString()

    fun decode(seq: Long, json: String): TrackRow {
        val o = JSONObject(json)
        val fix = o.optJSONObject("fix")?.let {
            Fix(it.getDouble("lat"), it.getDouble("lng"), it.getDouble("acc").toFloat(), if (it.isNull("spd")) null else it.getDouble("spd").toFloat(), it.optBoolean("mock"))
        }
        return TrackRow(seq, o.getString("trip_id"), o.getString("staff_id"), stamp(o.getJSONObject("at")), o.optJSONObject("to")?.let(::stamp), fix, o.str("tap"), o.str("reason"))
    }

    private fun stamp(s: Stamp) = JSONObject().put("e", s.elapsed).put("b", s.bootId).put("w", s.wall)
    private fun stamp(o: JSONObject) = Stamp(o.getLong("e"), o.getInt("b"), o.getLong("w"))
}
