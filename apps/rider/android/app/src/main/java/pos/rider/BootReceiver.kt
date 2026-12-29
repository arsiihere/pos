package pos.rider

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * 12r RA-3 (05b M-6): the service starts again after a reboot and after an app update, when somebody is signed in or a
 * trip is on the phone. Exported for the two system actions only ([WatchdogPlan.onBroadcast] ignores any other).
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val plan = WatchdogPlan.onBroadcast(intent.action, Rider.of(context).wanted())
        RiderLog.ev("boot_received", mapOf("arm_in_ms" to plan.armInMs))
        plan.armInMs?.let { Watchdog.schedule(context, it) }
        if (plan.startService) RiderService.start(context, plan.reason ?: "boot")
    }
}
