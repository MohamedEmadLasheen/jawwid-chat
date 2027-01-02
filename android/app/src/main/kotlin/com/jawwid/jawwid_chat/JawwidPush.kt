package com.jawwid.jawwid_chat

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.BitmapShader
import android.graphics.Shader
import android.text.Spannable
import android.text.SpannableString
import android.text.style.ForegroundColorSpan
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import androidx.core.graphics.drawable.IconCompat
import io.flutter.plugin.common.MethodChannel
import org.json.JSONArray
import org.json.JSONObject

/**
 * Store blocker S-05: what Android shows for a push while the app is closed,
 * and the bridge that hands a call action back to Flutter.
 *
 * Every FCM message is DATA-ONLY (the server's fcm.provider.ts): this code
 * draws it. Two kinds:
 *
 *  - a call (`eventType` call_started / group_call_started, with a `callId`):
 *    a CallStyle incoming-call notification with Answer and Decline, on a
 *    high-importance channel, with a full-screen intent where Android allows
 *    it (Android 14+ grants USE_FULL_SCREEN_INTENT only to calling and alarm
 *    apps, and the user may revoke it -- checked, never assumed);
 *  - anything else: an ordinary notification with the server-rendered title
 *    and body, unless the app is in front (the chat is already live there).
 *
 * NOTHING HERE MOVES A CALL. Answer opens the app and reports `onIncoming` +
 * `onAnswer` on `jawwid/call_native`; CallController then sends the same
 * `POST /calls/:id/accept` the in-app button sends, and the server decides.
 * Decline reports `onDecline` the same way. That is the contract iOS's
 * CallKitBridge already speaks (lib/core/call_native/call_presentation.dart).
 */
object JawwidPush {
    /**
     * THE RING. A channel's sound is fixed when it is first created and cannot be
     * changed afterwards, and the original `jawwid_calls` channel was created with
     * Android's default NOTIFICATION sound (a single chime, usage "notification"),
     * which many phones play silently or once. Calls could not be made to ring by
     * editing it, so the ring lives on new channels and the legacy one is deleted
     * ([ensureChannels]).
     */
    const val CHANNEL_CALLS = "jawwid_calls_ring_v2"

    /**
     * The same heads-up, with no sound and no vibration: used while the app is in
     * front, where Flutter plays the in-app ringtone ([showIncomingCall]) and a second
     * sound from the notification would be a double ring.
     */
    const val CHANNEL_CALLS_QUIET = "jawwid_calls_quiet"
    private const val LEGACY_CHANNEL_CALLS = "jawwid_calls"

    /** The first ringtone channel: its sound was fixed at creation to one resolved ringtone file, see [ensureChannels]. */
    private const val LEGACY_CHANNEL_CALLS_RING_V1 = "jawwid_calls_ring"
    /**
     * HIGH importance (heads-up) so a message shows on screen while the phone is unlocked and another app is in front;
     * a DEFAULT channel only adds a status-bar icon, which reads as "nothing arrived". A channel's importance cannot be
     * raised once created, hence a new id and the old one deleted ([LEGACY_CHANNEL_MESSAGES]).
     */
    const val CHANNEL_MESSAGES = "jawwid_messages_v2"
    private const val LEGACY_CHANNEL_MESSAGES = "jawwid_messages"

    const val ACTION_ANSWER = "com.jawwid.jawwid_chat.ANSWER_CALL"
    const val ACTION_DECLINE = "com.jawwid.jawwid_chat.DECLINE_CALL"
    const val ACTION_OPEN_CALL = "com.jawwid.jawwid_chat.OPEN_CALL"
    const val ACTION_HANG_UP = "com.jawwid.jawwid_chat.HANG_UP"
    const val EXTRA_CALL_ID = "callId"
    const val EXTRA_CONVERSATION_ID = "conversationId"

    /** Shared with call_presentation.dart. */
    const val CALL_CHANNEL_NAME = "jawwid/call_native"

    private const val TAG = "JawwidPush"

    private val CALL_EVENTS = setOf("call_started", "group_call_started")

    /**
     * How long the ring stays up if nothing answers or ends it: the server's
     * `call.ring_timeout_seconds` (45 s, its default) -- after that the call is
     * missed there, and a ring still on this screen would be a dead one. The
     * FCM TTL of a call push (fcm.provider.ts) is the same 45 s.
     */
    internal const val RING_TIMEOUT_MS = 45_000L

    /** A decline older than the ring is moot: the call is over on the server. */
    private const val PENDING_DECLINE_MAX_AGE_MS = RING_TIMEOUT_MS
    private const val PREFS = "jawwid_push"
    private const val KEY_PENDING_DECLINES = "pending_declines"

    /** Set by MainActivity while it is resumed: a message notification is not drawn over the live chat. */
    @Volatile
    var inForeground = false

    /** The live Flutter side, once Dart said `ready` on the call channel. */
    @Volatile
    private var callChannel: MethodChannel? = null

    /** Call actions taken before Flutter was ready (a cold start from Answer). */
    private val pending = mutableListOf<Pair<String, Map<String, String?>>>()

    /**
     * LR-79: calls whose ring was taken down on purpose (Answer, Decline, Dart's
     * `dismiss`, all through [cancelCall]), with when, so a ring check never
     * re-posts one. Kept for two rings' time; this process only, like the check.
     */
    private val settled = RingCheck.SettledCalls({ SystemClock.elapsedRealtime() }, 2 * RING_TIMEOUT_MS)

    /**
     * LR-79: the ring checks run here, on the main thread, where Answer, Decline and
     * Dart's `dismiss` also run: a check and a cancel never interleave.
     */
    private val mainHandler by lazy { Handler(Looper.getMainLooper()) }

    fun isCall(data: Map<String, String>): Boolean =
        data["eventType"] in CALL_EVENTS && !data["callId"].isNullOrEmpty()

    /** Draw one push. Called by JawwidMessagingService (and the debug receiver). */
    fun show(context: Context, data: Map<String, String>) {
        ensureChannels(context)
        if (isCall(data)) {
            showIncomingCall(context, data["callId"]!!, data["conversationId"], data["title"], data["body"], PushPayload.callerLine(data, PushPayload.cardBrand(data) ?: context.getString(R.string.academy_name)))
        } else {
            // PD-32: its own rule decides, in front or not -- chat stays quiet while the app
            // is open (already on screen), other kinds are drawn once (PushPayload.shouldDisplay).
            showMessage(context, data)
        }
    }

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        // The legacy channel carries the default chime and the person's old mute choices;
        // deleting it is what lets the ring below take effect on an upgraded install.
        manager.deleteNotificationChannel(LEGACY_CHANNEL_CALLS)
        manager.deleteNotificationChannel(LEGACY_CHANNEL_CALLS_RING_V1)
        manager.deleteNotificationChannel(LEGACY_CHANNEL_MESSAGES)
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_CALLS, context.getString(R.string.channel_calls), NotificationManager.IMPORTANCE_HIGH).apply {
                description = context.getString(R.string.channel_calls_description)
                // The phone's own RINGTONE, played as a ringtone (usage RINGTONE: follows the
                // ring volume and the ringer mode, not the notification volume).
                setSound(
                    ringtoneUri(context),
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build(),
                )
                enableVibration(true)
                vibrationPattern = RING_VIBRATION
                lockscreenVisibility = Notification.VISIBILITY_PRIVATE
            },
        )
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_CALLS_QUIET, context.getString(R.string.channel_calls_quiet), NotificationManager.IMPORTANCE_HIGH).apply {
                description = context.getString(R.string.channel_calls_quiet_description)
                setSound(null, null)
                enableVibration(false)
                lockscreenVisibility = Notification.VISIBILITY_PRIVATE
            },
        )
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_MESSAGES, context.getString(R.string.channel_messages), NotificationManager.IMPORTANCE_HIGH).apply {
                description = context.getString(R.string.channel_messages_description)
            },
        )
    }

    /**
     * Notification ids whose ring must repeat (FLAG_INSISTENT): the ringtone loops
     * until the notification is cancelled or times out. Set on the built notification
     * because the compat builder has no public setter for it.
     */
    private val insistent: MutableSet<Int> = java.util.Collections.synchronizedSet(mutableSetOf())

    private val RING_VIBRATION = longArrayOf(0, 1000, 1000)

    /**
     * THE PHONE'S OWN RINGTONE, whatever it is today. `Settings.System.DEFAULT_RINGTONE_URI` is the
     * system's pointer to the current default ringtone, not one file: the sound follows the person
     * changing their ringtone in Settings. The first ring channel stored the resolved file instead
     * (`getActualDefaultRingtoneUri`), which a channel then keeps for good.
     */
    private fun ringtoneUri(@Suppress("UNUSED_PARAMETER") context: Context): Uri = Settings.System.DEFAULT_RINGTONE_URI

    private fun showIncomingCall(context: Context, callId: String, conversationId: String?, title: String?, body: String?, callerLine: String?) {
        // THE CARD NAMES THE ACADEMY, NEVER A PERSON (owner, 2026-12-09; the 2026-10-14 rule stands). `title` is the server's
        // generic call label -- "Jawwid Academy ✓" when the server says the caller is the official academy account, the
        // neutral label otherwise -- so nothing here can carry a caller's name. The check is drawn from the server's text,
        // never added by the app; the logo is the app's own, cropped to a circle.
        val label = callLabel(context, title)
        val logo = circularLogo(context)
        val caller = Person.Builder()
            .setName(label)
            .setImportant(true)
            .apply { if (logo != null) setIcon(IconCompat.createWithBitmap(logo)) }
            .build()
        val answer = activityIntent(context, ACTION_ANSWER, callId, conversationId, requestCode(callId, 1))
        val open = activityIntent(context, ACTION_OPEN_CALL, callId, conversationId, requestCode(callId, 2))
        val decline = PendingIntent.getBroadcast(
            context,
            requestCode(callId, 3),
            Intent(context, CallActionReceiver::class.java)
                .setAction(ACTION_DECLINE)
                .putExtra(EXTRA_CALL_ID, callId)
                .putExtra(EXTRA_CONVERSATION_ID, conversationId),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        // IN FRONT: the app rings itself (Flutter's in-app ringtone) and this is a silent
        // heads-up. Anywhere else (background, screen locked, app closed) the system rings:
        // the ringtone channel, repeating until answered, declined or timed out.
        val rings = !inForeground
        val builder = NotificationCompat.Builder(context, if (rings) CHANNEL_CALLS else CHANNEL_CALLS_QUIET)
            .setSmallIcon(R.drawable.ic_stat_jawwid)
            .setContentTitle(caller.name)
            .setContentText(callerLine ?: body?.takeIf { it.isNotBlank() } ?: context.englishString(R.string.call_incoming))
            .apply { if (logo != null) setLargeIcon(logo) }
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setOngoing(true)
            .setAutoCancel(false)
            .setTimeoutAfter(RING_TIMEOUT_MS)
            .setContentIntent(open)
            .setStyle(NotificationCompat.CallStyle.forIncomingCall(caller, decline, answer))
            // ALWAYS. A CallStyle notification must have a full-screen intent (or come
            // from a foreground service): without one, Android 12+ throws
            // IllegalArgumentException from notify() and nothing rings at all. Where
            // the app may not use full-screen intents (Android 14+, the user or Play
            // revoked it), the system itself downgrades the request to a heads-up
            // notification -- still with Answer and Decline. LR-27: that permission is
            // checked below and offered to Dart (canUseFullScreenIntent), never assumed;
            // dropping the intent when it is denied would make build() throw instead.
            .setFullScreenIntent(open, true)
            // Lock screen (#408 review): no person's name is shown to whoever holds the phone. The public version carries
            // the same generic label -- the academy (with its check, when the server says so) and "Incoming voice call" --
            // and the academy's logo; the caller's own name and role appear only inside the app.
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(
                NotificationCompat.Builder(context, if (rings) CHANNEL_CALLS else CHANNEL_CALLS_QUIET)
                    .setSmallIcon(R.drawable.ic_stat_jawwid)
                    .setContentTitle(label)
                    .setContentText(callerLine ?: body?.takeIf { it.isNotBlank() } ?: context.englishString(R.string.call_incoming))
                    .apply { if (logo != null) setLargeIcon(logo) }
                    .build(),
            )
            // A ring repeats until it is dealt with. Without FLAG_INSISTENT the ringtone
            // plays once through and the phone then sits silent on the lock screen.
            .setSilent(!rings)

        if (!canUseFullScreenIntent(context)) {
            android.util.Log.i(TAG, "ring $callId: full-screen intent not allowed; heads-up only")
        }
        logRingReadiness(context, callId, if (rings) CHANNEL_CALLS else CHANNEL_CALLS_QUIET)
        val id = notificationId(callId)
        val startedAt = SystemClock.elapsedRealtime()
        // Repeats until answered, declined or timed out; see [insistent].
        if (rings) insistent.add(id) else insistent.remove(id)
        val posted = notify(context, id, builder)
        // PD-64: the phone's own word about this ring -- posted (and why it may be silent), or not and why.
        reportRing(context, callId, if (rings) CHANNEL_CALLS else CHANNEL_CALLS_QUIET, posted)
        if (posted) watchRing(context, callId, id, builder, startedAt, repostsDone = 0)
    }

    /**
     * PD-64: what this phone did with the ring, written down for the server ([RingReportStore]) and handed to Dart when it is
     * listening. Reads only. A failure to report never touches the ring itself.
     */
    private fun reportRing(context: Context, callId: String, channelId: String, accepted: Boolean) {
        try {
            val manager = context.getSystemService(NotificationManager::class.java)
            val channel = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) manager?.getNotificationChannel(channelId) else null
            submitRingReport(
                context,
                callId,
                RingReport.decide(
                    notificationsEnabled = NotificationManagerCompat.from(context).areNotificationsEnabled(),
                    notifyAccepted = accepted,
                    channelImportance = channel?.importance,
                    channelHasSound = channel?.let { it.sound != null },
                    dndBlocksCalls = !SystemRing.allowedByDoNotDisturb(context),
                    inForeground = inForeground,
                ),
            )
        } catch (e: RuntimeException) {
            android.util.Log.w(TAG, "ring $callId report not written", e)
        }
    }

    private fun submitRingReport(context: Context, callId: String, verdict: RingReport.Verdict) {
        RingReportStore.add(context, callId, verdict)
        MainActivity.flushRingReportsIfReady(context)
    }

    /**
     * WHY A RING MIGHT BE SILENT, in one log line per ring (`adb logcat -s JawwidPush`).
     * A ring that plays nothing has a handful of causes that live on the phone, not in the
     * code: the ringer is on silent or vibrate, the ring volume is zero, Do Not Disturb is
     * filtering calls, or the channel was muted or lost its sound. Each is read here, so a
     * silent ring on a real device names its own cause. Reads only; nothing is changed, no
     * permission is needed, and the call id is the only identifier written.
     */
    private fun logRingReadiness(context: Context, callId: String, channelId: String) {
        try {
            val audio = context.getSystemService(Context.AUDIO_SERVICE) as? android.media.AudioManager
            val manager = context.getSystemService(NotificationManager::class.java)
            val channel = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) manager?.getNotificationChannel(channelId) else null
            val ringer = when (audio?.ringerMode) {
                android.media.AudioManager.RINGER_MODE_NORMAL -> "normal"
                android.media.AudioManager.RINGER_MODE_VIBRATE -> "VIBRATE"
                android.media.AudioManager.RINGER_MODE_SILENT -> "SILENT"
                else -> "unknown"
            }
            val filter = when (manager?.currentInterruptionFilter) {
                NotificationManager.INTERRUPTION_FILTER_ALL -> "all"
                NotificationManager.INTERRUPTION_FILTER_PRIORITY -> "PRIORITY-only"
                NotificationManager.INTERRUPTION_FILTER_ALARMS -> "ALARMS-only"
                NotificationManager.INTERRUPTION_FILTER_NONE -> "NONE"
                else -> "unknown"
            }
            val ringVolume = audio?.let { "${it.getStreamVolume(android.media.AudioManager.STREAM_RING)}/${it.getStreamMaxVolume(android.media.AudioManager.STREAM_RING)}" } ?: "?"
            android.util.Log.i(
                TAG,
                "ring $callId readiness: channel=$channelId importance=${channel?.importance} hasSound=${channel?.sound != null} " +
                    "vibrates=${channel?.shouldVibrate()} ringer=$ringer ringVolume=$ringVolume dnd=$filter " +
                    "notificationsOn=${NotificationManagerCompat.from(context).areNotificationsEnabled()} " +
                    "fullScreenOk=${canUseFullScreenIntent(context)} inForeground=$inForeground",
            )
        } catch (e: RuntimeException) {
            android.util.Log.w(TAG, "ring $callId readiness unreadable", e)
        }
    }

    /**
     * LR-27: whether the ring may take over the screen (Android 14+ asks the system;
     * the user or Play may have revoked it). Never throws: unknown counts as allowed,
     * which is what the app assumed before this check.
     */
    fun canUseFullScreenIntent(context: Context): Boolean =
        RingCheck.fullScreenIntentAllowed(Build.VERSION.SDK_INT) {
            try {
                Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE ||
                    context.getSystemService(NotificationManager::class.java)?.canUseFullScreenIntent() ?: true
            } catch (e: RuntimeException) {
                true
            }
        }

    // ------------------------------------------------------------ LR-79: the ring check

    private fun watchRing(context: Context, callId: String, id: Int, builder: NotificationCompat.Builder, startedAt: Long, repostsDone: Int) {
        mainHandler.postDelayed({ checkRing(context, callId, id, builder, startedAt, repostsDone) }, RingCheck.CHECK_DELAY_MS)
    }

    /**
     * Is the ring really on the screen? If Android dropped it, post it again
     * ([RingCheck.next] decides). Logs the call id only.
     */
    private fun checkRing(context: Context, callId: String, id: Int, builder: NotificationCompat.Builder, startedAt: Long, repostsDone: Int) {
        val elapsed = SystemClock.elapsedRealtime() - startedAt
        val active = isRingActive(context, id)
        when (RingCheck.next(active, settled.isSettled(callId, startedAt), repostsDone, elapsed, RING_TIMEOUT_MS)) {
            RingCheck.Next.ACTIVE ->
                if (repostsDone > 0) {
                    android.util.Log.i(TAG, "ring $callId active after re-post $repostsDone")
                    reportRing(context, callId, if (inForeground) CHANNEL_CALLS_QUIET else CHANNEL_CALLS, accepted = true)
                }
            RingCheck.Next.SETTLED, RingCheck.Next.EXPIRED -> Unit
            RingCheck.Next.GIVE_UP -> {
                android.util.Log.w(TAG, "ring $callId still not active after ${RingCheck.MAX_REPOSTS} re-posts")
                submitRingReport(context, callId, RingReport.droppedBySystem())
            }
            RingCheck.Next.REPOST -> {
                val attempt = repostsDone + 1
                android.util.Log.w(TAG, "ring $callId not active; re-post $attempt of ${RingCheck.MAX_REPOSTS}")
                // The re-posted ring ends when the first one would have. If the first one was
                // only slow to appear (not dropped), the update must not sound a second time:
                // only-alert-once alerts a ring that is not showing, and never re-alerts one that is.
                builder.setTimeoutAfter(RING_TIMEOUT_MS - elapsed).setOnlyAlertOnce(true)
                if (notify(context, id, builder)) watchRing(context, callId, id, builder, startedAt, attempt)
            }
        }
    }

    /**
     * Whether the ring is among this app's active notifications. When that cannot be
     * read, or the person switched the calls channel off (nothing could show), it
     * counts as active: a check that cannot see must not re-alert.
     */
    private fun callChannelsOff(manager: NotificationManager): Boolean =
        listOf(CHANNEL_CALLS, CHANNEL_CALLS_QUIET).all { manager.getNotificationChannel(it)?.importance == NotificationManager.IMPORTANCE_NONE }

    private fun isRingActive(context: Context, id: Int): Boolean {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return true
        return try {
            if (callChannelsOff(manager)) return true
            manager.activeNotifications.any { it.id == id && it.tag == null }
        } catch (e: RuntimeException) {
            true
        }
    }


    /**
     * An ordinary notification (PD-32), drawn by the app because FCM sends data only.
     *
     *   - chat is not drawn while the app is open, where it is already on screen; every
     *     other kind is drawn once, in any state, as iOS does ([PushPayload.shouldDisplay]);
     *   - one per conversation for chat, one per delivery otherwise ([PushPayload.tag]),
     *     so a repeated delivery replaces itself and never stacks a duplicate;
     *   - the tap opens the exact item: an explicit intent carrying the allow-listed ids and
     *     this install's nonce (MainActivity.handlePushTap);
     *   - private on the lock screen: the public version names no one.
     */
    private fun showMessage(context: Context, data: Map<String, String>) {
        if (!PushPayload.shouldDisplay(data, inForeground)) return
        val title = data["title"]?.takeIf { it.isNotBlank() }?.take(200) ?: context.englishString(R.string.app_name)
        val body = data["body"]?.takeIf { it.isNotBlank() }?.take(1000) ?: context.englishString(R.string.message_new)
        val tag = PushPayload.tag(data)
        val intent = Intent(context, MainActivity::class.java).apply {
            action = PushBridge.ACTION_OPEN
            // NO intent data. Flutter's activity hands any intent data to the router as a location, and a
            // `jawwid-push://...` one is a page the router does not have ("no routes for location"). Two
            // notifications never share a PendingIntent because each has its own request code (below).
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            PushPayload.openExtras(data).forEach { (k, v) -> putExtra(k, v) }
            putExtra(PushBridge.EXTRA_NONCE, PushBridge.nonce(context))
        }
        val open = PendingIntent.getActivity(
            context,
            tag.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val logo = circularLogo(context)
        val builder = NotificationCompat.Builder(context, CHANNEL_MESSAGES)
            .setSmallIcon(R.drawable.ic_stat_jawwid)
            .apply { if (logo != null) setLargeIcon(logo) }
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setAutoCancel(true)
            .setContentIntent(open)
            // Android shows a notification's full text on the lock screen by default,
            // unlike iOS: a message preview stays behind the unlock.
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion(context, CHANNEL_MESSAGES, R.string.message_new))
        // Inline Reply for a chat message: typed here, sent by Dart as the signed-in user (ReplyReceiver). Never for a call
        // (isReplyable), and the lock screen still shows only the public version.
        if (PushPayload.isReplyable(data)) builder.addAction(replyAction(context, data["conversationId"]!!, tag))
        notifyTagged(context, tag, builder)
    }

    private fun replyAction(context: Context, conversationId: String, tag: String): NotificationCompat.Action {
        val input = androidx.core.app.RemoteInput.Builder(PushBridge.KEY_REPLY_TEXT)
            .setLabel(context.getString(R.string.reply_hint))
            .build()
        val intent = Intent(context, ReplyReceiver::class.java).apply {
            action = PushBridge.ACTION_REPLY
            putExtra(PushBridge.EXTRA_CONVERSATION_ID, conversationId)
            putExtra(PushBridge.EXTRA_TAG, tag)
            putExtra(PushBridge.EXTRA_NONCE, PushBridge.nonce(context))
        }
        // The system fills the typed text into this intent, so it must be mutable (Android 12+); it is explicit and
        // nonce-checked, so nothing else can use it.
        val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
        val pending = PendingIntent.getBroadcast(context, ("reply:$tag").hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or mutable)
        return NotificationCompat.Action.Builder(R.drawable.ic_stat_jawwid, context.getString(R.string.reply_action), pending)
            .addRemoteInput(input)
            .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY)
            .setShowsUserInterface(false)
            .setAllowGeneratedReplies(false)
            .build()
    }

    enum class ReplyOutcome { SENT, FAILED, QUEUED }

    /** After a reply: SENT clears the notification (its spinner with it); otherwise it says plainly what happened. */
    fun replyOutcome(context: Context, tag: String?, outcome: ReplyOutcome) {
        if (tag == null) return
        if (outcome == ReplyOutcome.SENT) {
            NotificationManagerCompat.from(context).cancel(tag, MESSAGE_ID)
            return
        }
        val text = context.getString(if (outcome == ReplyOutcome.FAILED) R.string.reply_failed else R.string.reply_queued)
        val builder = NotificationCompat.Builder(context, CHANNEL_MESSAGES)
            .setSmallIcon(R.drawable.ic_stat_jawwid)
            .setContentTitle(context.englishString(R.string.app_name))
            .setContentText(text)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setTimeoutAfter(15_000)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        notifyTagged(context, tag, builder)
    }

    private fun notifyTagged(context: Context, tag: String, builder: NotificationCompat.Builder) {
        val manager = NotificationManagerCompat.from(context)
        if (!manager.areNotificationsEnabled()) return // the person said no; it is still in the app
        try {
            manager.notify(tag, MESSAGE_ID, builder.build())
        } catch (e: SecurityException) {
            android.util.Log.w(TAG, "notification refused", e)
        } catch (e: IllegalArgumentException) {
            // A malformed notification must never take the messaging service down (as notify() above).
            android.util.Log.e(TAG, "notification malformed", e)
        }
    }

    private const val MESSAGE_ID = 1

    /** Sign-out (PD-32): this app's notifications leave the tray, a ringing call's included. */
    fun clearMessages(context: Context) {
        settled.clearAll() // LR-79: no ring check re-posts one
        insistent.clear()
        NotificationManagerCompat.from(context).cancelAll()
    }

    /** What the lock screen shows instead: the app's name and a generic line, nothing more. */
    /** The server's generic call label, with its check (U+2713) in blue; never anything but the server's own text. */
    private fun callLabel(context: Context, title: String?): CharSequence {
        val text = title?.takeIf { it.isNotBlank() }?.take(80) ?: return context.englishString(R.string.call_incoming)
        val span = SpannableString(text)
        val check = text.indexOf('\u2713')
        if (check >= 0) {
            span.setSpan(ForegroundColorSpan(0xFF1565C0.toInt()), check, check + 1, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        return span
    }

    /** The app's own logo as a true circle, or null when it cannot be decoded (the card then has no picture). */
    private fun circularLogo(context: Context): Bitmap? = try {
        val source = BitmapFactory.decodeResource(context.resources, R.drawable.academy_logo)
        if (source == null) {
            null
        } else {
            val size = minOf(source.width, source.height)
            val out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
            val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { shader = BitmapShader(source, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP) }
            Canvas(out).drawCircle(size / 2f, size / 2f, size / 2f, paint)
            out
        }
    } catch (e: Exception) {
        null
    }

    private fun publicVersion(context: Context, channel: String, text: Int) =
        NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_stat_jawwid)
            .setContentTitle(context.englishString(R.string.app_name))
            .setContentText(context.englishString(text))
            .build()

    /** Whether notify() was handed the notification (LR-79: Android may still drop it). */
    private fun notify(context: Context, id: Int, builder: NotificationCompat.Builder): Boolean {
        val manager = NotificationManagerCompat.from(context)
        // POST_NOTIFICATIONS refused (Android 13+): nothing can be shown, and nothing is thrown.
        if (!manager.areNotificationsEnabled()) {
            android.util.Log.w(TAG, "notification $id not shown: notifications are off for the app")
            return false
        }
        return try {
            val built = builder.build()
            if (insistent.contains(id)) built.flags = built.flags or Notification.FLAG_INSISTENT
            manager.notify(id, built)
            android.util.Log.i(TAG, "notification $id posted")
            true
        } catch (e: SecurityException) {
            // The permission was revoked between the check and the post.
            android.util.Log.w(TAG, "notification $id refused", e)
            false
        } catch (e: IllegalArgumentException) {
            // A malformed notification must never take the messaging service down.
            android.util.Log.e(TAG, "notification $id malformed", e)
            false
        }
    }

    /** Answer, Decline and Dart's `dismiss` all come here: the ring is down for good (LR-79). */
    fun cancelCall(context: Context, callId: String) {
        // LR-79: marked before the cancel, so a ring check that runs next never re-posts it.
        settled.markSettled(callId)
        insistent.remove(notificationId(callId))
        NotificationManagerCompat.from(context).cancel(notificationId(callId))
    }

    private fun activityIntent(context: Context, action: String, callId: String, conversationId: String?, code: Int): PendingIntent =
        PendingIntent.getActivity(
            context,
            code,
            Intent(context, MainActivity::class.java)
                .setAction(action)
                .putExtra(EXTRA_CALL_ID, callId)
                .putExtra(EXTRA_CONVERSATION_ID, conversationId)
                // MainActivity is exported, so Answer/Open count only with this install's
                // nonce (PushPayload.isTrustedTap), like a notification tap.
                .putExtra(PushBridge.EXTRA_NONCE, PushBridge.nonce(context))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

    private fun notificationId(callId: String) = ("call:$callId").hashCode()

    private fun requestCode(callId: String, slot: Int) = (callId.hashCode() * 31) + slot

    // ------------------------------------------------------------ to Flutter

    /** A call intent reached MainActivity (Answer, or a tap on the ring). */
    fun onCallIntent(context: Context, intent: Intent?) {
        val callId = intent?.getStringExtra(EXTRA_CALL_ID) ?: return
        val conversationId = intent.getStringExtra(EXTRA_CONVERSATION_ID)
        val args = mapOf("callId" to callId, "conversationId" to conversationId)
        // One line, no ids beyond the call's own (it authorizes nothing): what the
        // CI emulator test (android-ring) reads to prove Answer reached the bridge.
        android.util.Log.i(TAG, "call intent ${intent.action?.substringAfterLast('.')} handed to the call bridge")
        when (intent.action) {
            ACTION_ANSWER -> {
                cancelCall(context, callId)
                deliver("onIncoming", args)
                deliver("onAnswer", args)
            }
            ACTION_OPEN_CALL -> deliver("onIncoming", args)
        }
    }

    /**
     * Decline from the notification: off the screen now, to the server through
     * Flutter. With an engine running (the app in the background) it is sent at
     * once. With the app killed it is PERSISTED (#408 review: memory dies with
     * the receiver's process) and sent the moment Dart is ready -- unless the
     * ring is over by then, when the server has already recorded the call.
     */
    fun onDecline(context: Context, callId: String, conversationId: String?) {
        cancelCall(context, callId)
        val args = mapOf("callId" to callId, "conversationId" to conversationId)
        if (callChannel != null) {
            deliver("onIncoming", args)
            deliver("onDecline", args)
        } else {
            persistDecline(context, callId, conversationId)
        }
    }

    @Synchronized
    private fun persistDecline(context: Context, callId: String, conversationId: String?) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val list = JSONArray(prefs.getString(KEY_PENDING_DECLINES, "[]"))
        list.put(JSONObject().put("callId", callId).put("conversationId", conversationId ?: JSONObject.NULL).put("at", System.currentTimeMillis()))
        prefs.edit().putString(KEY_PENDING_DECLINES, list.toString()).apply()
    }

    /** The persisted declines still inside the ring, oldest first; the store is emptied. */
    @Synchronized
    private fun takePendingDeclines(context: Context): List<Map<String, String?>> {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_PENDING_DECLINES, null) ?: return emptyList()
        prefs.edit().remove(KEY_PENDING_DECLINES).apply()
        val now = System.currentTimeMillis()
        val out = mutableListOf<Map<String, String?>>()
        val list = JSONArray(raw)
        for (i in 0 until list.length()) {
            val o = list.getJSONObject(i)
            if (now - o.optLong("at", 0) > PENDING_DECLINE_MAX_AGE_MS) continue
            out.add(mapOf("callId" to o.getString("callId"), "conversationId" to if (o.isNull("conversationId")) null else o.getString("conversationId")))
        }
        return out
    }

    /** S-06: Hang up on the ongoing-call notification: to the server through Flutter, like the in-app button. */
    fun onHangUp(callId: String) {
        deliver("onEnd", mapOf("callId" to callId, "conversationId" to null))
    }

    /** Dart said `ready`: flush what waited for it, persisted declines included. */
    @Synchronized
    fun attach(context: Context, channel: MethodChannel) {
        callChannel = channel
        val queued = pending.toList()
        pending.clear()
        for ((method, args) in queued) channel.invokeMethod(method, args)
        for (args in takePendingDeclines(context)) {
            channel.invokeMethod("onIncoming", args)
            channel.invokeMethod("onDecline", args)
        }
    }

    @Synchronized
    fun detach(channel: MethodChannel) {
        if (callChannel === channel) callChannel = null
    }

    @Synchronized
    private fun deliver(method: String, args: Map<String, String?>) {
        val channel = callChannel
        if (channel == null) pending.add(method to args) else channel.invokeMethod(method, args)
    }
}
