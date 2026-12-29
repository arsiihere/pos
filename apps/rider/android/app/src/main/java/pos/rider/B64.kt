package pos.rider

/** Standard base64 with `=` (wire.ts). `java.util.Base64` came with Android 8; this app runs from 7. */
object B64 {
    private const val ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

    fun encode(b: ByteArray): String = buildString((b.size + 2) / 3 * 4) {
        for (i in b.indices step 3) {
            val n = (0..2).fold(0) { acc, k -> (acc shl 8) or (if (i + k < b.size) b[i + k].toInt() and 255 else 0) }
            for (k in 0..3) append(if (k <= b.size - i) ABC[(n shr (18 - 6 * k)) and 63] else '=')
        }
    }

    /** null = not base64. */
    fun decode(s: String): ByteArray? {
        val body = s.trimEnd('=')
        if (s.length % 4 != 0 || s.length - body.length > 2 || body.any { it !in ABC }) return null
        val out = ByteArray(body.length * 6 / 8)
        var bits = 0
        var n = 0
        var at = 0
        for (c in body) {
            n = ((n shl 6) or ABC.indexOf(c)) and 0xFFFFFF
            bits += 6
            if (bits >= 8) {
                bits -= 8
                out[at++] = (n shr bits).toByte()
            }
        }
        return out
    }
}
