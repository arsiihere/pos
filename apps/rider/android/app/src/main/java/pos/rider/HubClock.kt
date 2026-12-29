package pos.rider

/** When something happened, by the phone: the running clock, which boot it belongs to, and the wall clock. Stored with every tap. */
data class Stamp(val elapsed: Long, val bootId: Int, val wall: Long)

/** What the last good Wi-Fi answer said about the hub's time. [offset] counts only in the boot [offsetBoot]. */
data class ClockState(val offset: Long, val offsetBoot: Int, val wallOffset: Long)

/** 12r RC-2: running clock → hub time. A tap is turned when it is sent, not when it is made. */
object HubClock {
    private const val SLOW_MS = 5_000L

    /** Only for a direct Wi-Fi answer, never one of the relay. A slow answer says little about the time: ignored. */
    fun onWifiAnswer(old: ClockState?, nowMs: Long, sentElapsed: Long, gotElapsed: Long, bootId: Int, wall: Long): ClockState? =
        if (gotElapsed - sentElapsed > SLOW_MS) old
        else ClockState(offset = nowMs - (sentElapsed + gotElapsed) / 2, offsetBoot = bootId, wallOffset = nowMs - wall)

    /** After a reboot on the road only the wall clock is left; the hub limits it to [dispatched_at, now]. */
    fun toHub(clock: ClockState?, s: Stamp): Long = when {
        clock == null -> s.wall
        s.bootId == clock.offsetBoot -> s.elapsed + clock.offset
        else -> s.wall + clock.wallOffset
    }
}
