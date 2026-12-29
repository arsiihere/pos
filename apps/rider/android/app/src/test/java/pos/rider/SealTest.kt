package pos.rider

import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** 12r RL-3, R24 (the pure part): the same vectors as apps/hub/test/rider-relay/seal.test.ts. */
class SealTest {
    private fun hex(s: String) = ByteArray(s.length / 2) { s.substring(2 * it, 2 * it + 2).toInt(16).toByte() }

    private val vectors: List<JSONObject> by lazy {
        val path = "apps/hub/test/rider-relay/seal-vectors.json"
        val root = generateSequence(File("").absoluteFile) { it.parentFile }.first { File(it, path).exists() }
        JSONObject(File(root, path).readText()).optJSONArray("vectors").objects()
    }

    private val key = ByteArray(32) { it.toByte() }
    private val ctx = SealContext("DEV1", "K1", SealContext.UP, "M1")
    private val text = """{"call":"my-trips","note":"گھنٹی نہ بجائیں"}""".toByteArray()

    @Test fun theSharedVectorsOpen() {
        assertTrue(vectors.size >= 4)
        for (v in vectors) {
            val c = SealContext(v.getString("device_id"), v.getString("key_id"), v.getString("direction"), v.getString("msg_id"))
            assertEquals(v.getString("name"), v.getString("aad"), String(c.aad()))
            assertEquals(v.getString("name"), v.getString("plaintext"), Seal.open(hex(v.getString("key_hex")), c, hex(v.getString("sealed_hex")))?.let { String(it) })
        }
    }

    @Test fun whatWasSealedOpens_28BytesLonger() {
        val sealed = Seal.seal(key, ctx, text)
        assertEquals(text.size + 28, sealed.size)
        assertArrayEquals(text, Seal.open(key, ctx, sealed))
        assertArrayEquals(ByteArray(0), Seal.open(key, ctx, Seal.seal(key, ctx, ByteArray(0))))
    }

    @Test fun anyChangedByteOrAnyCut() {
        val sealed = Seal.seal(key, ctx, text)
        for (i in sealed.indices) {
            assertNull(Seal.open(key, ctx, sealed.copyOf().also { it[i] = (it[i].toInt() xor 1).toByte() }))
            assertNull(Seal.open(key, ctx, sealed.copyOf(i)))
        }
        assertNull(Seal.open(key, ctx, sealed + 0))
    }

    @Test fun anotherKeyDeviceKeyIdMessageOrDirection() {
        val sealed = Seal.seal(key, ctx, text)
        assertNull(Seal.open(ByteArray(32), ctx, sealed))
        assertNull(Seal.open(ByteArray(16), ctx, sealed))
        for (c in listOf(ctx.copy(deviceId = "DEV2"), ctx.copy(keyId = "K2"), ctx.copy(msgId = "M2"), ctx.copy(direction = SealContext.DOWN))) assertNull(Seal.open(key, c, sealed))
    }

    @Test fun aWrongKeyLengthOrASeparatorInAnIdIsRefused() {
        assertThrows(IllegalArgumentException::class.java) { Seal.seal(ByteArray(16), ctx, text) }
        assertThrows(IllegalArgumentException::class.java) { Seal.seal(key, ctx.copy(deviceId = "DEV1|K1"), text) }
        assertNull(Seal.open(key, ctx.copy(deviceId = "DEV1|K1"), Seal.seal(key, ctx, text)))
    }

    @Test fun nonceNeverRepeats() {
        val nonces = (1..10_000).mapTo(HashSet()) { Seal.seal(key, ctx, ByteArray(0)).copyOf(12).toList() }
        assertEquals(10_000, nonces.size)
    }
}
