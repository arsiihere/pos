package pos.rider

/**
 * GT-2's last resort, for a phone model on which opening the app does not bring the location back (M10): the service is
 * stopped and started again, with the app on screen, once per opening. Off unless [enabled] (BuildConfig.LOCATION_RESTART).
 * Asked on the worker thread only.
 */
class LocationRestart(private val enabled: Boolean) {
    companion object {
        /** GPS asked for, on screen, and not one fix. Indoors it can be that too; hence once. */
        const val SILENT_MS = 60_000L
    }

    private var onScreen = false
    private var used = false
    private var asked: Long? = null

    fun screen(on: Boolean) {
        if (on && !onScreen) used = false
        onScreen = on
        asked = null
    }

    fun onFix() {
        used = true // it works: nothing to do until the next opening
    }

    /** [wanted]: a trip is to be recorded; [refused]: Android did not let the service have the location. true = restart it now. */
    fun due(wanted: Boolean, refused: Boolean, now: Long): Boolean {
        if (!enabled || !onScreen || used) return false
        if (!wanted) { asked = null; return false }
        val since = asked ?: now.also { asked = it }
        if (!refused && now - since < SILENT_MS) return false
        used = true
        return true
    }
}
