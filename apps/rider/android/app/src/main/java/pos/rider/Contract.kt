package pos.rider

/** Constants fixed by the spec (12r RA-3 takes these from 05b M-6 and M-19). */
object Spec {
    const val WATCHDOG_MS = 600_000L
    const val BOOT_WATCHDOG_MS = 60_000L
    const val TASK_REMOVED_WATCHDOG_MS = 2_000L
    const val LOG_ROTATE_BYTES = 5L * 1024 * 1024
}

/** Notification channel ids. A sound change bumps the suffix and deletes the old channel (as 05b M-9). */
object Channels {
    const val STATUS = "rider_status_v1"
    const val NEWS = "rider_news_v1"
}

/** RA-4, RS-3: what a locked screen may show: counts, never a name, an address or an amount. */
object Texts {
    fun tripSaved(stops: Int) = "Trip saved: " + count(stops, "stop")
    fun pinNeeded(taps: Int) = if (taps == 0) "Enter your PIN to get trips" else "Enter your PIN to send " + count(taps, "tap")
    fun status(onWifi: Boolean) = if (onWifi) "Connected to the restaurant" else "Not on the restaurant Wi-Fi"
    private fun count(n: Int, word: String) = if (n == 1) "1 $word" else "$n ${word}s"
}
