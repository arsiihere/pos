package pos.rider

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 05b M-19's aid, as apps/tablet, without the texts of the exceptions (12r §7). */
class CrashLogTest {
    @Test fun whereAndWhat_neverTheText() {
        val r = CrashLog.format(IllegalStateException("Omar 03001234567", IllegalArgumentException("Tower 2")), 123L, "rider", "0.1.9", 30, "TCL 9198S")
        assertTrue(r.contains("time_ms=123 thread=rider\napp=0.1.9 sdk=30 device=TCL 9198S\n"))
        assertTrue(r.contains("\njava.lang.IllegalStateException\n  at pos.rider.CrashLogTest."))
        assertTrue(r.contains("Caused by: java.lang.IllegalArgumentException\n"))
        assertFalse(r.contains("Omar") || r.contains("0300") || r.contains("Tower"))
    }

    @Test fun aLoopOfCausesEnds() {
        val a = RuntimeException(); val b = RuntimeException(a); a.initCause(b)
        assertTrue(CrashLog.format(a, 0, "t", "v", 1, "d").length < 50_000)
    }
}
