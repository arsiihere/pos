package pos.tablet

/**
 * 05b v1.0.2 TB-1 (QA25T-2 MAJOR, lead ruling 12 Dec): Android Back never leaves the POS. Capacitor 8 has no Back
 * handling without its App plugin, so Android's default finished the root activity: the page (and its in-memory
 * session) went with it. `MainActivity` registers an always-enabled `OnBackPressedCallback`; the decision is here, pure.
 *
 * - The page is up (the bridge and `PosNative` exist) → [Action.TO_PAGE]: the plugin emits the event [EVENT]; the page
 *   closes its top layer, else goes back one screen, else does nothing (client `native/back-key.ts`).
 * - No page yet (splash, probe, recreate) → [Action.IGNORE].
 * There is no input that finishes the activity or moves the task back (no `finish`, no `moveTaskToBack`). The soft
 * keyboard is closed by the IME before the activity sees Back.
 */
object BackKey {
    const val EVENT = "back"

    enum class Action { TO_PAGE, IGNORE }

    fun decide(pageReady: Boolean): Action = if (pageReady) Action.TO_PAGE else Action.IGNORE
}
