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

/** RA-4, RS-3: what a locked screen may show: counts, never a name, an address or an amount. RA-8: English and Urdu. */
interface Texts {
    fun tripSaved(stops: Int): String
    fun pinNeeded(taps: Int): String
    fun status(onWifi: Boolean): String
    /** GT-7, during the recording. */
    val locationOn: String
    /** GT-2. */
    val openForLocation: String
    val updateReady: String
    val statusChannel: String
    val newsChannel: String

    companion object {
        val LANGUAGES = setOf("en", "ur")
        fun of(language: String?): Texts = if (language == "ur") Urdu else English
    }
}

private object English : Texts {
    override fun tripSaved(stops: Int) = "Trip saved: " + count(stops, "stop")
    override fun pinNeeded(taps: Int) = if (taps == 0) "Enter your PIN to get trips" else "Enter your PIN to send " + count(taps, "tap")
    override fun status(onWifi: Boolean) = if (onWifi) "Connected to the restaurant" else "Not on the restaurant Wi-Fi"
    override val locationOn = "Location is on for this trip"
    override val openForLocation = "Open the app to keep location on"
    override val updateReady = "New app ready. Open to install it"
    override val statusChannel = "Connection"
    override val newsChannel = "Trips and PIN"
    private fun count(n: Int, word: String) = if (n == 1) "1 $word" else "$n ${word}s"
}

private object Urdu : Texts {
    override fun tripSaved(stops: Int) = "ٹرپ محفوظ ہو گیا: $stops اسٹاپ"
    override fun pinNeeded(taps: Int) = if (taps == 0) "ٹرپ لینے کے لیے اپنا PIN لکھیں" else "$taps اندراج بھیجنے کے لیے اپنا PIN لکھیں"
    override fun status(onWifi: Boolean) = if (onWifi) "ریسٹورنٹ سے رابطہ ہے" else "ریسٹورنٹ کے وائی فائی پر نہیں"
    override val locationOn = "اس ٹرپ کے لیے لوکیشن آن ہے"
    override val openForLocation = "لوکیشن آن رکھنے کے لیے ایپ کھولیں"
    override val updateReady = "نئی ایپ تیار ہے۔ لگانے کے لیے کھولیں"
    override val statusChannel = "رابطہ"
    override val newsChannel = "ٹرپ اور PIN"
}
