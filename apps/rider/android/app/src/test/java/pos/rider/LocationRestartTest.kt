package pos.rider

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 12r GT-2: the service is started again when opening the app did not bring the location back; only with the flag. */
class LocationRestartTest {
    private fun opened(on: Boolean = true) = LocationRestart(on).apply { screen(true) }

    @Test fun offWithoutTheFlag() = assertFalse(opened(false).due(wanted = true, refused = true, now = 0))

    @Test fun oncePerOpeningWhenAndroidRefuses() {
        val r = opened()
        assertTrue(r.due(true, true, 0))
        assertFalse(r.due(true, true, 90_000))
        r.screen(true) // Android tells of the same opening twice
        assertFalse(r.due(true, true, 90_000))
        r.screen(false); r.screen(true)
        assertTrue(r.due(true, true, 100_000))
    }

    @Test fun aMinuteWithoutAFix() {
        val r = opened()
        assertFalse(r.due(true, false, 1_000))
        assertFalse(r.due(true, false, 60_999))
        assertTrue(r.due(true, false, 61_000))
    }

    @Test fun neverWithAFix_inThePocket_orWithNothingToRecord() {
        val works = opened().apply { due(true, false, 0); onFix() }
        assertFalse(works.due(true, false, 600_000))
        val pocket = opened().apply { screen(false) }
        assertFalse(pocket.due(true, true, 0))
        val idle = opened()
        assertFalse(idle.due(false, false, 0))
        assertFalse("the minute starts with the trip", idle.due(true, false, 600_000))
    }
}
