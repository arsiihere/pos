package pos.rider

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings

/** 12r §8.2 `openSetting` and `permissions`: the first run's three steps (RA-3, after 05b M-20), and the location (GT-2). */
object PhoneSettings {
    const val NOTIFICATIONS = "notifications"
    const val BATTERY = "battery"
    const val EXACT_ALARMS = "exact_alarms"
    const val LOCATION = "location"

    fun read(ctx: Context) = RiderState.Permissions(
        notifications = ctx.getSystemService(NotificationManager::class.java).areNotificationsEnabled(),
        battery = ctx.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(ctx.packageName),
        exactAlarms = Build.VERSION.SDK_INT < 31 || ctx.getSystemService(AlarmManager::class.java).canScheduleExactAlarms(),
        location = GpsDevice.permitted(ctx) && GpsDevice.switchedOn(ctx),
    )

    /** Android's own page for it; null = no such setting. Notifications are asked for in the app first (the plugin). */
    @SuppressLint("BatteryLife") // sideloaded: the Play rule against asking does not apply, as apps/tablet
    fun page(ctx: Context, which: String?): Intent? {
        val app = Uri.fromParts("package", ctx.packageName, null)
        return when (which) {
            NOTIFICATIONS ->
                if (Build.VERSION.SDK_INT >= 26) Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName)
                else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app)
            BATTERY -> Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, app)
            EXACT_ALARMS -> if (Build.VERSION.SDK_INT >= 31) Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, app) else null
            LOCATION -> if (GpsDevice.permitted(ctx)) Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS) else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app)
            else -> null
        }
    }
}
