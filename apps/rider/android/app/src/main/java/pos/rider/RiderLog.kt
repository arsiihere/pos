package pos.rider

import android.os.SystemClock
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.io.FileWriter

/**
 * JSONL file with size rotation: when the current file would pass [maxBytes] it becomes `<name>.1`
 * (replacing the older one), so at most two files exist (05b M-19, copied).
 */
class JsonlFile(dir: File, name: String, private val maxBytes: Long) {
    val current = File(dir, name)
    val previous = File(dir, "$name.1")

    @Synchronized
    fun append(line: String) {
        val bytes = line.toByteArray(Charsets.UTF_8).size + 1
        if (current.exists() && current.length() + bytes > maxBytes) {
            previous.delete()
            if (!current.renameTo(previous)) current.delete()
        }
        FileWriter(current, true).use { it.write(line); it.write("\n") }
    }
}

/**
 * 12r §7: JSONL in filesDir, two files of 5 MB, uploaded nowhere (`adb exec-out run-as pk.arifchatkhara.rider cat
 * files/rider-log.jsonl`). Order id, command type and code only: never a phone, address, note, number, amount or token.
 * Of an exception only its class ([error]): its text may quote an answer.
 */
object RiderLog {
    const val FILE = "rider-log.jsonl"
    @Volatile private var file: JsonlFile? = null

    fun init(filesDir: File) {
        if (file == null) synchronized(this) { if (file == null) file = JsonlFile(filesDir, FILE, Spec.LOG_ROTATE_BYTES) }
    }

    fun error(where: String, e: Throwable) = ev(where, mapOf("error" to e.javaClass.name))

    fun ev(name: String, fields: Map<String, Any?> = emptyMap()) {
        try {
            val o = JSONObject().put("t", System.currentTimeMillis()).put("elapsed", SystemClock.elapsedRealtime()).put("ev", name)
            for ((k, v) in fields) o.put(k, v ?: JSONObject.NULL)
            val line = o.toString()
            Log.i("Rider", line)
            file?.append(line)
        } catch (_: Exception) {
            // a full disk must not stop the loop
        }
    }
}
