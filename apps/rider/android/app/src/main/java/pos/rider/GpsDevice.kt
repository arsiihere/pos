package pos.rider

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.Looper
import android.os.PowerManager

/** 12r GT-3: the phone's own GPS, without internet and without Google services. [Tracker] decides; a position goes to [onFix] and nowhere else, no log. */
class GpsDevice(private val app: Context, private val phone: Phone, private val onFix: (Fix, Stamp) -> Unit) {
    private val manager = app.getSystemService(LocationManager::class.java)
    private var every: Long? = null

    // the empty ones are abstract on Android 9 and older, where a missing one ends the app when the GPS is switched off
    private val listener = object : LocationListener {
        override fun onLocationChanged(location: Location) {
            val age = phone.elapsed() - location.elapsedRealtimeNanos / 1_000_000
            @Suppress("DEPRECATION")
            val mock = if (Build.VERSION.SDK_INT >= 31) location.isMock else location.isFromMockProvider
            val now = phone.stamp()
            // the time of the fix itself, not of its arrival
            onFix(
                Fix(location.latitude, location.longitude, if (location.hasAccuracy()) location.accuracy else 0f, if (location.hasSpeed()) location.speed else null, mock),
                now.copy(elapsed = now.elapsed - age, wall = now.wall - age),
            )
        }

        override fun onProviderEnabled(provider: String) = Unit
        override fun onProviderDisabled(provider: String) = Unit
        @Deprecated("Deprecated in Java")
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
    }

    /** null = stop. */
    @SuppressLint("MissingPermission") // GpsEnv.location was read in the same step
    fun set(everyMs: Long?) {
        if (everyMs == every) return
        try {
            manager.removeUpdates(listener)
            if (everyMs != null) manager.requestLocationUpdates(LocationManager.GPS_PROVIDER, everyMs, 0f, listener, Looper.getMainLooper())
            every = everyMs
        } catch (e: Exception) {
            every = null
            RiderLog.error("gps_failed", e)
        }
    }

    fun env(onScreen: Boolean): GpsEnv {
        val power = app.getSystemService(PowerManager::class.java)
        return GpsEnv(onScreen, permitted(app), switchedOn(app), power.isPowerSaveMode && !power.isInteractive)
    }

    companion object {
        /** Only the exact position counts (GT-4: "only approximate" = off). */
        fun permitted(ctx: Context) = ctx.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        fun switchedOn(ctx: Context) = try { ctx.getSystemService(LocationManager::class.java).isProviderEnabled(LocationManager.GPS_PROVIDER) } catch (_: Exception) { false }
    }
}
