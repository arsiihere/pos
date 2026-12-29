package pos.rider

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationCompat

/** 12r RA-4, RS-3: the notifications. Their texts ([Texts]) have counts only, so a locked screen may show them. */
class Notifier(private val ctx: Context) : LoopSink {
    companion object {
        const val STATUS_ID = 1
        private const val TRIP_ID = 2
        private const val PIN_ID = 3
    }

    private val nm: NotificationManager get() = ctx.getSystemService(NotificationManager::class.java)

    fun createChannels() {
        if (Build.VERSION.SDK_INT < 26) return
        nm.createNotificationChannel(NotificationChannel(Channels.STATUS, "Connection", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        nm.createNotificationChannel(
            NotificationChannel(Channels.NEWS, "Trips and PIN", NotificationManager.IMPORTANCE_HIGH).apply {
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                enableVibration(true)
            },
        )
    }

    /** One per trip: a second trip does not hide the first. */
    override fun tripSaved(trip: Trip) = news(trip.tripId, TRIP_ID, Texts.tripSaved(trip.stops.size))
    override fun pinNeeded(taps: Int) = news(null, PIN_ID, Texts.pinNeeded(taps))
    override fun pinDone() = nm.cancel(null, PIN_ID)

    fun status(onWifi: Boolean): Notification = builder(Channels.STATUS, Texts.status(onWifi))
        .setSmallIcon(android.R.drawable.stat_notify_sync)
        .setOngoing(true).setOnlyAlertOnce(true).setSilent(true).setPriority(NotificationCompat.PRIORITY_LOW)
        .build()

    fun updateStatus(onWifi: Boolean) = nm.notify(STATUS_ID, status(onWifi))

    private fun news(tag: String?, id: Int, text: String) = nm.notify(
        tag, id,
        builder(Channels.NEWS, text)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setPriority(NotificationCompat.PRIORITY_HIGH).setDefaults(NotificationCompat.DEFAULT_ALL).setAutoCancel(true)
            .build(),
    )

    private fun builder(channel: String, text: String): NotificationCompat.Builder {
        val open = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
        val pi = open?.let { PendingIntent.getActivity(ctx, 1, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
        return NotificationCompat.Builder(ctx, channel)
            .setContentTitle(ctx.getString(R.string.app_name))
            .setContentText(text)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .apply { if (pi != null) setContentIntent(pi) }
    }
}
