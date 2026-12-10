package com.jawwid.jawwid_chat

/**
 * WHAT THE PHONE SAYS ABOUT A CALL'S RING (PD-63), kept free of Android so the JVM tests (src/test) can pin it down.
 *
 * The server records "sent" when FCM accepts a message. That says nothing about whether this phone showed anything, so the
 * app reports it: the ring was POSTED, or it could not be, with the reason. The words are the server's
 * (`RING_REPORT_REASONS` in device-state.ts); a mismatch is a report the server refuses.
 *
 * Posted is not the same as heard. A ring can be posted and still silent: Do Not Disturb, a channel whose importance was
 * lowered, no ringtone, the app in front (it rings itself). Those are reported as posted WITH the reason, so the server can
 * tell "shown but silent" from "never shown".
 */
object RingReport {
    enum class Reason(val wire: String) {
        NOTIFICATIONS_DENIED("notifications_denied"),
        CHANNEL_MUTED("channel_muted"),
        CHANNEL_IMPORTANCE_LOW("channel_importance_low"),
        DO_NOT_DISTURB("do_not_disturb"),
        NO_RINGTONE("no_ringtone"),
        APP_IN_FOREGROUND("app_in_foreground"),
        NOTIFY_FAILED("notify_failed"),
        DROPPED_BY_SYSTEM("dropped_by_system"),
    }

    data class Verdict(val posted: Boolean, val reason: Reason?) {
        val outcomeWire: String get() = if (posted) "posted" else "not_posted"
    }

    /** NotificationManager.IMPORTANCE_NONE / IMPORTANCE_HIGH, without Android on the test classpath. */
    const val IMPORTANCE_NONE = 0
    const val IMPORTANCE_HIGH = 4

    /**
     * The verdict for one ring, most limiting cause first: a ring that was not shown beats one shown quietly, a lowered
     * channel beats Do Not Disturb, and being in front (the normal, intended silent heads-up) comes last.
     *
     * @param notificationsEnabled the phone lets this app show notifications at all (POST_NOTIFICATIONS on Android 13+).
     * @param notifyAccepted notify() was handed the notification.
     * @param channelImportance the calls channel's importance, or null when it cannot be read.
     * @param channelHasSound the calls channel has a sound; only meaningful for the ringing channel, not the quiet one.
     * @param dndBlocksCalls Do Not Disturb currently does not let a call through.
     * @param inForeground the app is in front, so a silent heads-up is drawn and the app rings itself.
     */
    fun decide(
        notificationsEnabled: Boolean,
        notifyAccepted: Boolean,
        channelImportance: Int?,
        channelHasSound: Boolean?,
        dndBlocksCalls: Boolean,
        inForeground: Boolean,
    ): Verdict {
        if (!notificationsEnabled) return Verdict(false, Reason.NOTIFICATIONS_DENIED)
        if (!notifyAccepted) return Verdict(false, Reason.NOTIFY_FAILED)
        if (channelImportance == IMPORTANCE_NONE) return Verdict(false, Reason.CHANNEL_MUTED)
        val reason = when {
            channelImportance != null && channelImportance < IMPORTANCE_HIGH -> Reason.CHANNEL_IMPORTANCE_LOW
            dndBlocksCalls -> Reason.DO_NOT_DISTURB
            !inForeground && channelHasSound == false -> Reason.NO_RINGTONE
            inForeground -> Reason.APP_IN_FOREGROUND
            else -> null
        }
        return Verdict(true, reason)
    }

    /** The ring was posted but Android dropped it, and the re-posts (RingCheck) did not bring it back. */
    fun droppedBySystem(): Verdict = Verdict(false, Reason.DROPPED_BY_SYSTEM)

    /** The server's word for a channel importance. */
    fun importanceName(importance: Int?): String = when {
        importance == null -> "unknown"
        importance == IMPORTANCE_NONE -> "none"
        importance == 1 -> "min"
        importance == 2 -> "low"
        importance == 3 -> "default"
        importance >= IMPORTANCE_HIGH -> "high"
        else -> "unknown"
    }

    /** AudioManager.RINGER_MODE_SILENT / VIBRATE / NORMAL (0 / 1 / 2). */
    fun ringerName(mode: Int?): String = when (mode) {
        0 -> "silent"
        1 -> "vibrate"
        2 -> "normal"
        else -> "unknown"
    }

    /** NotificationManager.INTERRUPTION_FILTER_*: 1 all, 2 priority, 3 none, 4 alarms. */
    fun dndName(filter: Int?): String = when (filter) {
        1 -> "all"
        2 -> "priority"
        3 -> "none"
        4 -> "alarms"
        else -> "unknown"
    }
}
