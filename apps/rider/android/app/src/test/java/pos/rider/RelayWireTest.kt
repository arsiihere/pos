package pos.rider

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** packages/events/src/rider-relay/wire.ts `RelayPhoneAnswer`. */
class RelayWireTest {
    @Test fun theMailboxsAnswer() {
        val d = RelayWire.down("""{"data":{"down":[{"msg_id":"M1","key_id":"K","sealed":"AQID"},{"msg_id":"M2","error":"unknown_key"}]}}""")
        assertEquals(listOf("M1", "M2"), d.map { it.msgId })
        assertArrayEquals(byteArrayOf(1, 2, 3), d[0].sealed)
        assertNull(d[1].sealed)
    }
}
