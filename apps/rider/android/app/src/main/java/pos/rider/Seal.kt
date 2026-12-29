package pos.rider

import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** What a message is bound to. An answer has the msg_id of its question, direction [DOWN]. */
data class SealContext(val deviceId: String, val keyId: String, val direction: String, val msgId: String) {
    fun aad(): ByteArray {
        val parts = listOf(deviceId, keyId, direction, msgId)
        require(parts.none { '|' in it }) { "an id contains the separator" } // else two contexts could give one text
        return ("12r1|" + parts.joinToString("|")).toByteArray()
    }

    companion object {
        const val UP = "up"
        const val DOWN = "down"
    }
}

/**
 * 12r RL-3: the seal between the phone and the hub, AES-256-GCM. The hub's side is apps/hub/src/rider-relay/seal.ts; both
 * read the same vectors. sealed = nonce (12, fresh and random) ‖ ciphertext ‖ tag (16). Keys and texts are never logged.
 */
object Seal {
    private const val KEY = 32
    private const val NONCE = 12
    private const val TAG = 16
    private val random = SecureRandom()

    fun seal(key: ByteArray, context: SealContext, plain: ByteArray): ByteArray {
        require(key.size == KEY) { "key length" }
        val nonce = ByteArray(NONCE).also(random::nextBytes)
        return nonce + cipher(Cipher.ENCRYPT_MODE, key, nonce, context).doFinal(plain)
    }

    /** null on any failure, and never why: the caller drops the message and counts it. */
    fun open(key: ByteArray, context: SealContext, sealed: ByteArray): ByteArray? {
        if (key.size != KEY || sealed.size < NONCE + TAG) return null
        return try {
            cipher(Cipher.DECRYPT_MODE, key, sealed.copyOf(NONCE), context).doFinal(sealed, NONCE, sealed.size - NONCE)
        } catch (_: Exception) {
            null
        }
    }

    private fun cipher(mode: Int, key: ByteArray, nonce: ByteArray, context: SealContext): Cipher =
        Cipher.getInstance("AES/GCM/NoPadding").apply {
            init(mode, SecretKeySpec(key, "AES"), GCMParameterSpec(TAG * 8, nonce))
            updateAAD(context.aad())
        }
}
