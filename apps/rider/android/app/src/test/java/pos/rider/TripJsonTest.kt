package pos.rider

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** 12r §6.6: the `my-trips` answer, and the same trip as the phone stores it. */
class TripJsonTest {
    private val answer = """{ "now_ms": 1798500000000, "tracking": true,
      "trips": [{ "trip_id": "T1", "dispatched_at": 1798499000000, "float_minor": 100000,
        "stops": [{ "order_id": "O12", "token_label": "D12", "state": "out",
          "customer_name": "Omar", "phone": "03001234567", "area_name": "Lake View",
          "address_text": "Tower 2, Flat 504", "landmark": "Lift on the left", "note": "Call at the gate",
          "promised_at": 1798502000000, "items": [{ "qty": 2, "name": "Chicken Karahi Half" }],
          "paid": false, "sent_again": false, "dues": [{ "mode_id": "CASH", "label": "Cash", "kind": "cash", "due_minor": 284000 }],
          "pays_with_minor": 300000, "change_minor": 16000, "door_payment": null },
         { "order_id": "O13", "token_label": "D13", "state": "delivered", "paid": true, "sent_again": true, "dues": [], "promised_at": null }] }],
      "returned": [] }"""

    @Test fun theSpecsExample() {
        val t = TripJson.fromAnswer(JSONObject(answer), "A").single()
        assertEquals(Trip("T1", "A", 1_798_499_000_000, 100_000, t.stops), t)
        val a = t.stops[0]
        assertEquals(OMAR, a.contact)
        assertEquals(listOf(Item(2, "Chicken Karahi Half")), a.items)
        assertEquals(listOf(Due("CASH", "Cash", "cash", 284_000)), a.dues)
        assertEquals(listOf(1_798_502_000_000, 300_000L, 16_000L), listOf(a.promisedAt, a.paysWithMinor, a.changeMinor))
        val b = t.stops[1]
        assertNull(b.contact)
        assertNull(b.promisedAt)
        assertEquals(listOf(true, true), listOf(b.paid, b.sentAgain))
    }

    @Test fun storedAndReadBack() {
        val t = TripJson.fromAnswer(JSONObject(answer), "A").single()
        val marked = t.copy(stops = t.stops.map { it.copy(state = "delivered_here", said = "cash") })
        assertEquals(marked, TripJson.decode(TripJson.encode(marked)))
    }
}
