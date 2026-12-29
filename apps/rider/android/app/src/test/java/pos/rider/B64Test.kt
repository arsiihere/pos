package pos.rider

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.util.Base64
import kotlin.random.Random

class B64Test {
    @Test fun asJavasOwn() {
        val random = Random(7)
        for (n in 0..200) {
            val b = random.nextBytes(n)
            val s = Base64.getEncoder().encodeToString(b)
            assertEquals(s, B64.encode(b))
            assertArrayEquals(b, B64.decode(s))
        }
    }

    @Test fun notBase64() { for (s in listOf("A", "AB", "ABC", "AB=C", "A===", "AB\n=", "-_AA")) assertNull(s, B64.decode(s)) }
}
