package pos.rider

import org.junit.Assert.assertEquals
import org.junit.Test

/** 12r RS-4, RT-5: which tap goes next. */
class QueuePlanTest {
    private fun next(vararg rows: Tap, staff: String? = "A", now: Long = 1_000) = QueuePlan.next(rows.toList(), staff, now)

    @Test fun nothingQueued() = assertEquals(Next.Idle, next())

    @Test fun oldestFirst() {
        val a = tap(1, "D11"); val b = tap(2, "D12")
        assertEquals(Next.Send(a), next(b, a))
    }

    @Test fun onlyTheSignedInRidersTaps() {
        val mine = tap(2, "D12", staff = "A")
        assertEquals(Next.Send(mine), next(tap(1, "D11", staff = "B"), mine))
        assertEquals(Next.Idle, next(tap(1, "D11", staff = "B")))
        assertEquals(Next.Idle, next(mine, staff = null))
    }

    @Test fun undoTimeHoldsTheTapAndEveryLaterOne() {
        assertEquals(Next.Wait(5_000), next(tap(1, "D11", sendAfter = 5_000), tap(2, "D12")))
        val a = tap(1, "D11", sendAfter = 1_000)
        assertEquals(Next.Send(a), next(a))
    }

    @Test fun afterFiveServerErrorsOtherOrdersGoOn() {
        val stuck = tap(1, "D11", fails = 5, retryAt = 9_000)
        val sameOrder = tap(2, "D11")
        val other = tap(3, "D12")
        assertEquals(Next.Send(other), next(stuck, sameOrder, other))
        assertEquals(Next.Idle, next(stuck, sameOrder))
    }

    @Test fun fewerThanFiveKeepsTheOrder() {
        val a = tap(1, "D11", fails = 4, retryAt = 9_000)
        assertEquals(Next.Send(a), next(a, tap(2, "D12")))
    }

    @Test fun theStuckTapIsTriedAgainWhenItsTimeComes() {
        val stuck = tap(1, "D11", fails = 7, retryAt = 1_000)
        assertEquals(Next.Send(stuck), next(stuck, tap(2, "D12")))
    }

    @Test fun aServerErrorCountsAndTheFifthWaits5Minutes() {
        var t = tap(1, "D11")
        repeat(4) { t = QueuePlan.failed(t, 503, 1_000, bootId = 7) }
        assertEquals(4, t.fails)
        t = QueuePlan.failed(t, 500, 1_000, bootId = 7)
        assertEquals(5, t.fails)
        assertEquals(301_000L, t.retryAt)
    }

    @Test fun noNetworkAndWaitingAnswersNeverCount() {
        val t = tap(1, "D11", fails = 3)
        for (s in listOf(null, 426, 429, 403, 409)) assertEquals(t, QueuePlan.failed(t, s, 1_000, bootId = 7))
    }

    @Test fun aRebootEndsEveryWait_theRunningClockStartedAgain() {
        val t = tap(1, "D11", sendAfter = 90_000_000, fails = 6, retryAt = 90_000_000)
        assertEquals(t, t.onBoot(7))
        assertEquals(Next.Send(t.copy(sendAfter = 0, retryAt = 0, timerBoot = 8)), next(t.onBoot(8)))
    }
}
