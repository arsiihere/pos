package pos.tablet

import org.junit.Assert.assertEquals
import org.junit.Test

/** 05b v1.0.2 TB-1 (QA25T-2): Back never leaves the app — it goes to the page or is ignored, never anything else. */
class BackKeyTest {
    @Test
    fun pageUp_backGoesToThePage() {
        assertEquals(BackKey.Action.TO_PAGE, BackKey.decide(pageReady = true))
    }

    @Test
    fun noPage_backIsIgnored_neverFinishes() {
        assertEquals(BackKey.Action.IGNORE, BackKey.decide(pageReady = false))
        assertEquals(setOf(BackKey.Action.TO_PAGE, BackKey.Action.IGNORE), BackKey.Action.values().toSet())
    }

    @Test
    fun eventNameIsThePagesListener() {
        assertEquals("back", BackKey.EVENT)
    }
}
