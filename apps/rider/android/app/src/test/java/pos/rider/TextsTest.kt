package pos.rider

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** 12r RA-4, RS-3, RA-8: the notifications: counts only, in the language of the screens. */
class TextsTest {
    private val en = Texts.of("en")
    private val ur = Texts.of("ur")

    @Test fun english() {
        assertEquals("Trip saved: 3 stops", en.tripSaved(3))
        assertEquals("Trip saved: 1 stop", en.tripSaved(1))
        assertEquals("Enter your PIN to get trips", en.pinNeeded(0))
        assertEquals("Enter your PIN to send 1 tap", en.pinNeeded(1))
        assertEquals("Enter your PIN to send 3 taps", en.pinNeeded(3))
    }

    @Test fun urduHasTheSameCounts() {
        assertTrue(ur.tripSaved(3).contains("3"))
        assertTrue(ur.pinNeeded(3).contains("3") && ur.pinNeeded(3).contains("PIN"))
        for (t in listOf(ur.tripSaved(1), ur.pinNeeded(0), ur.pinNeeded(1), ur.status(true), ur.status(false), ur.updateReady, ur.locationOn, ur.openForLocation, ur.statusChannel, ur.newsChannel))
            assertTrue(t, t.any { it in '\u0600'..'\u06ff' })
    }

    @Test fun anUnknownLanguageIsEnglish() {
        for (l in listOf(null, "", "fr")) assertEquals(en.updateReady, Texts.of(l).updateReady)
    }
}
