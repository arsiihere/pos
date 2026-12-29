package pos.rider

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import androidx.core.content.IntentCompat
import java.io.File

/** 12r §7 Update: a PackageInstaller session, as apps/tablet (05b M-15). Android asks the rider each time. */
object ApkInstaller {
    const val ACTION_RESULT = "pos.rider.INSTALL_RESULT"
    private const val REQUEST_CODE = 43

    fun install(ctx: Context, apk: File) {
        val installer = ctx.packageManager.packageInstaller
        for (s in installer.mySessions) {
            try { installer.abandonSession(s.sessionId) } catch (_: Exception) {}
        }
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(ctx.packageName)
        params.setSize(apk.length())
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            apk.inputStream().use { input ->
                session.openWrite("base.apk", 0, apk.length()).use { out ->
                    input.copyTo(out)
                    session.fsync(out)
                }
            }
            val mutable = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
            val status = PendingIntent.getBroadcast(
                ctx, REQUEST_CODE,
                Intent(ctx, InstallResultReceiver::class.java).setAction(ACTION_RESULT).setPackage(ctx.packageName),
                PendingIntent.FLAG_UPDATE_CURRENT or mutable, // the installer fills in EXTRA_STATUS (explicit intent)
            )
            session.commit(status.intentSender)
        }
    }
}

/** The session's status (not exported). The rider has just tapped "install", so the app is on screen and may open Android's prompt. */
class InstallResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ApkInstaller.ACTION_RESULT) return
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val rider = Rider.of(context)
        RiderLog.ev("install_result", mapOf("status" to status))
        if (status == PackageInstaller.STATUS_SUCCESS) return // MY_PACKAGE_REPLACED starts the service again
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            try {
                IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)?.let { context.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            } catch (e: Exception) {
                RiderLog.error("install_prompt_failed", e)
            }
        }
        rider.updates.ended() // the prompt gives no answer when it is only closed: the button must stay usable
    }
}
