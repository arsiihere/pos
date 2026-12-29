package pos.rider

import java.security.SecureRandom

/** The id form of the hub (foundation §6): 48 bits of time, 80 random bits, Crockford base 32. */
object Ulid {
    private const val ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
    private val random = SecureRandom()

    fun next(nowMs: Long): String {
        val out = CharArray(26)
        var t = nowMs
        for (i in 9 downTo 0) {
            out[i] = ALPHABET[(t and 31).toInt()]
            t = t ushr 5
        }
        for (i in 10..25) out[i] = ALPHABET[random.nextInt(32)]
        return String(out)
    }
}
