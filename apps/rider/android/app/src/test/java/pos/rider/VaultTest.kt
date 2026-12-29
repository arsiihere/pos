package pos.rider

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MemSecrets : Secrets {
    val map = HashMap<String, String>()
    override fun get(key: String) = map[key]
    override fun put(key: String, value: String?): Boolean { if (value == null) map.remove(key) else map[key] = value; return true }
}

/** 12r RA-7: the tokens, and an encrypted store that cannot be read (05b M-22). */
class VaultTest {
    private val pairing = Pairing("http://192.168.1.10:3000", "DEV1", "dt", "TEN", "BR1")

    @Test fun pairingAndSessionAreReadBack() {
        val v = Vault(MemSecrets())
        assertNull(v.pairing); assertNull(v.session)
        v.pairing = pairing
        v.session = Session("A", "Owais", "st")
        assertEquals(pairing, v.pairing)
        assertEquals(Session("A", "Owais", "st"), v.session)
        v.session = Session("A", "Owais", null)
        assertEquals(Session("A", "Owais", null), v.session)
        v.clear()
        assertNull(v.pairing); assertNull(v.session)
    }

    @Test fun aBrokenValueReadsAsNothing() {
        val s = MemSecrets().apply { map["pairing"] = "{"; map["session"] = "{}" }
        assertNull(Vault(s).pairing)
        assertNull(Vault(s).session)
    }

    @Test fun aStoreThatCannotOpenReadsAsEmptyAndIsMadeNewByAWrite() {
        var broken = true
        val t = Tolerant(open = { if (broken) throw RuntimeException("AEADBadTagException") else StringBuilder("ok") }, reset = { broken = false })
        assertNull(t.read(null) { it.toString() })
        assertTrue(t.write { it.append("!") })
        assertEquals("ok!", t.read(null) { it.toString() })
        assertFalse(Tolerant<String>(open = { throw RuntimeException("gone") }).write { })
    }
}
