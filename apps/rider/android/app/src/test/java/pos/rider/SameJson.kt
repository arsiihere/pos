package pos.rider

import org.json.JSONObject
import org.junit.Assert.assertEquals

/** The same keys and values of a flat object; org.json promises no key order. */
fun assertSameJson(expected: String, actual: JSONObject) {
    fun flat(o: JSONObject) = o.keys().asSequence().associateWith { o.get(it) }
    assertEquals(flat(JSONObject(expected)), flat(JSONObject(actual.toString()))) // both parsed: 5 and 5L are the same JSON
}
