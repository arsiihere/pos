package pos.rider

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** 12r §6.6: the `my-trips` answer, and the same trip as the phone stores it. */
class TripJsonTest {
    @Test fun theDoorPaymentOfTheHub() {
        fun read(door: String) = TripJson.fromAnswer(JSONObject("""{"trips":[{"trip_id":"T","dispatched_at":1,"stops":[{"order_id":"O","token_label":"D12","state":"delivered","dues":[{"mode_id":"JC","label":"JazzCash","kind":"static_qr","due_minor":158000}],"door_payment":$door}]}]}"""), "A")[0].stops[0]
        val s = read("""{"door_payment_id":"DP","state":"live","mode_id":"JC","shown_minor":150000,"has_reference":true,"has_photo":false}""")
        assertEquals(PaidBy("JazzCash", "static_qr", 150_000), s.paidBy)
        assertEquals(s, TripJson.decode(TripJson.encode(trip("T", s))).stops[0])
        assertEquals(null, read("null").paidBy)
        assertEquals("a mode the phone has no name for is still not cash", PaidBy("", "", 1), read("""{"mode_id":"X","shown_minor":1}""").paidBy)
    }

    private val answer = """{ "now_ms": 1798500000000, "tracking": true,
      "trips": [{ "trip_id": "T1", "dispatched_at": 1798499000000, "float_minor": 100000,
        "stops": [{ "order_id": "O12", "token_label": "D12", "state": "out",
          "customer_name": "Omar", "phone": "03001234567", "area_name": "Lake View",
          "address_text": "Tower 2, Flat 504", "landmark": "Lift on the left", "note": "Call at the gate",
          "promised_at": 1798502000000, "items": [{ "qty": 2, "name": "Chicken Karahi Half" }],
          "paid": false, "sent_again": false, "dues": [{ "mode_id": "CASH", "label": "Cash", "kind": "cash", "due_minor": 284000 }],
          "pays_with_minor": 300000, "change_minor": 16000, "door_payment": null },
         { "order_id": "O13", "token_label": "D13", "state": "delivered", "paid": true, "sent_again": true, "dues": [], "promised_at": null, "rider_said": "cash", "bag": null },
         { "order_id": "O14", "token_label": "D14", "state": "came_back", "paid": false, "sent_again": false, "dues": [], "rider_said": null, "bag": "waiting" }] }],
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
        assertEquals(listOf(null to null, "cash" to null, null to "waiting"), t.stops.map { it.said to it.bag }) // v0.11
    }

    /** QA R-24, §3.7a "The rider is told". */
    @Test fun cashGivenBack() {
        val rows = TripJson.returned(JSONObject("""{"returned":[{"token_label":"D26","cash_minor":174000,"at":5,"by_name":"Sana"},{"token_label":"D7 2026-12-28","cash_minor":1,"at":4,"by_name":null}]}"""))
        assertSameJson("""{"token_label":"D26","cash_minor":174000,"at":5,"by_name":"Sana"}""", rows.getJSONObject(0))
        assertSameJson("""{"token_label":"D7 2026-12-28","cash_minor":1,"at":4}""", rows.getJSONObject(1))
        assertEquals("an answer without the field", 0, TripJson.returned(JSONObject("{}")).length())
    }

    @Test fun storedAndReadBack() {
        val t = TripJson.fromAnswer(JSONObject(answer), "A").single()
        val marked = t.copy(stops = t.stops.map { it.copy(state = "delivered_here", said = "cash") })
        assertEquals(marked, TripJson.decode(TripJson.encode(marked)))
    }
}
