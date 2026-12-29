package pos.rider

import android.content.Context
import android.os.Build
import java.io.File

/**
 * 05b M-19's aid, as apps/tablet: the last uncaught exception in files/crash/last.txt, then the default handler as before.
 * Uploaded nowhere; [CrashActivity] shows it. Classes and lines of code only: an exception's text may quote an answer of
 * the hub, so it is left out (12r §7 Logs).
 */
object CrashLog {
    private const val MAX_CAUSES = 5
    private const val MAX_FRAMES = 40
    private var installed = false

    /** First thing in every way into the process; once. */
    @Synchronized
    fun install(ctx: Context) {
        if (installed) return
        installed = true
        val file = file(ctx.applicationContext)
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, e ->
            try {
                file.parentFile?.mkdirs()
                file.writeText(format(e, System.currentTimeMillis(), thread.name, BuildConfig.VERSION_NAME, Build.VERSION.SDK_INT, "${Build.MANUFACTURER} ${Build.MODEL}"))
            } catch (_: Throwable) { /* never mask the real crash */ }
            previous?.uncaughtException(thread, e)
        }
    }

    fun last(ctx: Context): String? = file(ctx).takeIf { it.exists() }?.let { try { it.readText() } catch (_: Exception) { null } }
    fun clear(ctx: Context) { file(ctx).delete() }

    fun format(e: Throwable, atMs: Long, thread: String, version: String, sdk: Int, device: String): String = buildString {
        append("Arif Rider crash report\n")
        append("time_ms=").append(atMs).append(" thread=").append(thread).append('\n')
        append("app=").append(version).append(" sdk=").append(sdk).append(" device=").append(device).append('\n')
        generateSequence(e) { x -> x.cause?.takeIf { it !== x } }.take(MAX_CAUSES).forEachIndexed { i, x ->
            append(if (i == 0) "\n" else "Caused by: ").append(x.javaClass.name).append('\n')
            x.stackTrace.take(MAX_FRAMES).forEach { append("  at ").append(it).append('\n') }
        }
    }

    private fun file(ctx: Context) = File(File(ctx.filesDir, "crash"), "last.txt")
}
