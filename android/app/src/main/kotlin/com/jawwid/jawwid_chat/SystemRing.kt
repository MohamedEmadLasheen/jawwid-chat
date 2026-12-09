package com.jawwid.jawwid_chat

import android.app.NotificationManager
import android.content.Context
import android.media.AudioAttributes
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings

/**
 * THE RING WHILE THE APP IS OPEN: the phone's own default ringtone, on the ring volume.
 *
 * With the app in front the notification is a silent heads-up ([JawwidPush.CHANNEL_CALLS_QUIET]), so
 * the app has to ring. It used to play a bundled tone through just_audio: a synthetic sound, quieter
 * than any phone ringtone. This plays what the phone plays for a call instead, which is the closest
 * Android equivalent of iOS ringing with the device ringtone.
 *
 * ## Volume
 * Audio attributes are the RINGTONE ones (usage `NOTIFICATION_RINGTONE`), which the system routes to the
 * ring stream: the ring volume decides how loud it is, and the ringer switch (silent, vibrate) silences
 * it, exactly as for a phone call. Media and notification volume have no say.
 *
 * ## Do Not Disturb is respected, never bypassed
 * Nothing here asks for the Do Not Disturb exemption, and nothing sets `bypassDnd`. A ring is also not
 * started at all when the person's Do Not Disturb setting does not let a call through
 * ([allowedByDoNotDisturb]); the system applies the same rule to the audio itself on top of that.
 *
 * Main thread only: the method channel calls it there.
 */
object SystemRing {
    /** What [start] did, in the words Dart reads. */
    enum class Outcome(val wire: String) {
        /** Ringing. */
        PLAYING("playing"),

        /** Do Not Disturb says no: silence is the person's choice, and Dart must not fall back to a sound. */
        SUPPRESSED("suppressed"),

        /** The phone gave no ringtone to play: Dart may ring with its own bundled one. */
        UNAVAILABLE("unavailable"),
    }

    private val handler by lazy { Handler(Looper.getMainLooper()) }
    private var ringtone: Ringtone? = null
    private var wanted = false

    /** Android 8 and 9 have no `isLooping` on a Ringtone: replay it when it finishes. */
    private val replay = object : Runnable {
        override fun run() {
            val current = ringtone
            if (!wanted || current == null) return
            if (!current.isPlaying) current.play()
            handler.postDelayed(this, REPLAY_CHECK_MS)
        }
    }

    fun start(context: Context): Outcome {
        if (wanted) return Outcome.PLAYING
        if (!allowedByDoNotDisturb(context)) return Outcome.SUPPRESSED
        val tone = try {
            RingtoneManager.getRingtone(context, Settings.System.DEFAULT_RINGTONE_URI)
        } catch (e: RuntimeException) {
            null
        } ?: return Outcome.UNAVAILABLE
        return try {
            tone.audioAttributes = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) tone.isLooping = true
            tone.play()
            ringtone = tone
            wanted = true
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) handler.postDelayed(replay, REPLAY_CHECK_MS)
            Outcome.PLAYING
        } catch (e: RuntimeException) {
            android.util.Log.w(TAG, "system ring could not start", e)
            Outcome.UNAVAILABLE
        }
    }

    fun stop() {
        wanted = false
        handler.removeCallbacks(replay)
        val tone = ringtone
        ringtone = null
        try {
            tone?.stop()
        } catch (e: RuntimeException) {
            // Already stopped.
        }
    }

    /**
     * May a call make a sound under the person's Do Not Disturb setting? Everything is allowed when it
     * is off; with "priority only" a call is allowed only from anyone (the sender is not known here, so
     * "starred contacts only" counts as no); "alarms only" and "total silence" are no.
     */
    fun allowedByDoNotDisturb(context: Context): Boolean {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return true
        return try {
            when (manager.currentInterruptionFilter) {
                NotificationManager.INTERRUPTION_FILTER_ALL,
                NotificationManager.INTERRUPTION_FILTER_UNKNOWN,
                -> true
                NotificationManager.INTERRUPTION_FILTER_PRIORITY -> {
                    val policy = manager.notificationPolicy
                    (policy.priorityCategories and NotificationManager.Policy.PRIORITY_CATEGORY_CALLS) != 0 &&
                        policy.priorityCallSenders == NotificationManager.Policy.PRIORITY_SENDERS_ANY
                }
                else -> false
            }
        } catch (e: RuntimeException) {
            true
        }
    }

    private const val TAG = "SystemRing"
    private const val REPLAY_CHECK_MS = 1000L
}
