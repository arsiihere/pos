package pos.rider

/** What the tests share. Order ids are the labels, so a failure reads well. */
fun tap(
    seq: Long, order: String, staff: String = "A", trip: String = "T1", sendAfter: Long = 0, fails: Int = 0, retryAt: Long = 0,
    type: String = Commands.DELIVERED, payload: String = "{}", tapId: String = "c$seq",
) = Tap(
    seq = seq, commandId = "c$seq", tapId = tapId, staffId = staff, orderId = order, tripId = trip, type = type, payload = payload,
    card = TapCard(order, "cash", 174_000), stamp = Stamp(500, 7, 500), sendAfter = sendAfter, fails = fails, retryAt = retryAt, timerBoot = 7,
)

val OMAR = Contact("Omar", "03001234567", "Lake View", "Tower 2, Flat 504", "Lift on the left", "Call at the gate")

fun stop(order: String, state: String = "out", said: String? = null, dues: List<Due> = listOf(Due("CASH", "Cash", "cash", 174_000))) = Stop(
    orderId = order, tokenLabel = order, state = state, said = said, contact = OMAR, promisedAt = null, items = listOf(Item(2, "Chicken Karahi Half")),
    paid = false, sentAgain = false, dues = dues, paysWithMinor = null, changeMinor = null,
)

fun trip(id: String, vararg stops: Stop, staff: String = "A", dispatchedAt: Long = 1_798_499_000_000L, float: Long = 0) =
    Trip(id, staff, dispatchedAt, float, stops.toList())
