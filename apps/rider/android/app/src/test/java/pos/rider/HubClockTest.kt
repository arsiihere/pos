package pos.rider

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** 12r RC-2: a tap's time from the running clock (docs/plans/12r-pseudocode/03-rider-app.md, HubClock). */
class HubClockTest {
    private val hub = 1_798_500_000_000L

    @Test fun offsetIsTakenInTheMiddleOfTheCall() {
        val c = HubClock.onWifiAnswer(null, nowMs = hub, sentElapsed = 10_000, gotElapsed = 10_400, bootId = 7, wall = 500)!!
        assertEquals(hub - 10_200, c.offset)
        assertEquals(7, c.offsetBoot)
        assertEquals(hub - 500, c.wallOffset)
    }

    @Test fun anAnswerSlowerThan5sIsIgnored() {
        assertNull(HubClock.onWifiAnswer(null, hub, 0, 5_001, 7, 0))
        val old = HubClock.onWifiAnswer(null, hub, 0, 5_000, 7, 0)!!
        assertEquals(old, HubClock.onWifiAnswer(old, hub + 99_999, 10_000, 15_001, 7, 0))
    }

    @Test fun sameBootUsesTheRunningClock_aChangedPhoneClockMovesNothing() {
        val c = HubClock.onWifiAnswer(null, hub, 1_000, 1_000, 7, hub)!!
        assertEquals(hub + 60_000, HubClock.toHub(c, Stamp(elapsed = 61_000, bootId = 7, wall = hub - 86_400_000)))
    }

    @Test fun anotherBootUsesTheWallClock() {
        val c = HubClock.onWifiAnswer(null, hub, 1_000, 1_000, 7, wall = hub - 3_000)!! // phone 3 s behind
        assertEquals(hub + 60_000, HubClock.toHub(c, Stamp(elapsed = 5, bootId = 8, wall = hub + 57_000)))
    }

    @Test fun aTapAfterARebootIsRightOnceAGoodAnswerCame() {
        val before = HubClock.onWifiAnswer(null, hub, 1_000, 1_000, 7, hub)!!
        val tap = Stamp(elapsed = 20_000, bootId = 8, wall = 0) // rebooted, and the phone lost its date
        val after = HubClock.onWifiAnswer(before, hub + 600_000, 80_000, 80_000, 8, 60_000)!!
        assertEquals(hub + 540_000, HubClock.toHub(after, tap))
    }

    @Test fun withoutAnyAnswerItIsTheWallClock() = assertEquals(42L, HubClock.toHub(null, Stamp(1, 7, 42)))
}
