package pos.rider

import org.junit.Assert.assertEquals
import org.junit.Test

/** 12r RA-4, RS-3: the notifications: counts only. */
class TextsTest {
    @Test fun texts() {
        assertEquals("Trip saved: 3 stops", Texts.tripSaved(3))
        assertEquals("Trip saved: 1 stop", Texts.tripSaved(1))
        assertEquals("Enter your PIN to get trips", Texts.pinNeeded(0))
        assertEquals("Enter your PIN to send 1 tap", Texts.pinNeeded(1))
        assertEquals("Enter your PIN to send 3 taps", Texts.pinNeeded(3))
    }
}
