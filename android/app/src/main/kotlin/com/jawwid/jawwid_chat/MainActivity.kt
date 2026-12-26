package com.jawwid.jawwid_chat

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.biometrics.BiometricManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

/**
 * Push tokens (W8-W1) and Android's half of the native call contract (store
 * blocker S-05).
 *
 * ## The FCM token
 *
 * `start` (from push_tokens.dart, after sign-in) asks Firebase Messaging for
 * this device's token and reports it on `jawwid/push_tokens` as
 * `android`/`standard`. Firebase is configured by `android/app/google-services.json`
 * from the owner's Firebase project. A DEBUG build without that file runs with
 * push off (`start` reports nothing, as before); a RELEASE build without it
 * fails at build time (android/app/build.gradle.kts). A token rotated while no
 * engine is running is kept (PushTokenStore) and reported on the next start.
 *
 * `start` is also where Android 13+'s POST_NOTIFICATIONS is asked for: after
 * sign-in, when a notification first matters, never at launch. `register` (LR-11)
 * does everything `start` does except that request, and answers whether a prompt
 * is still possible; Dart calls it at session start and `start` only after the
 * in-app explanation's Continue.
 *
 * ## The call channel
 *
 * `jawwid/call_native` speaks the contract iOS's CallKitBridge speaks
 * (lib/core/call_native/call_presentation.dart): Dart says `ready` and
 * `dismiss`; native reports `onIncoming`, `onAnswer`, `onDecline`. Answer and a
 * tap on the ring open this activity with a call intent (JawwidPush), on a cold
 * start or a warm one, and are handed to Flutter once it is ready.
 *
 * ## Why a FlutterFragmentActivity
 *
 * PD-23's app lock uses `local_auth`, whose BiometricPrompt is a Fragment and needs a
 * FragmentActivity host. FlutterFragmentActivity offers the same `configureFlutterEngine`
 * hook FlutterActivity did, so the channels below are unchanged.
 */
class MainActivity : FlutterFragmentActivity() {
    private var channel: MethodChannel? = null
    private var callChannel: MethodChannel? = null

    /** Dart has said `start` on the push channel: reports may be handed to it. False again when the engine goes. */
    @Volatile
    private var pushDartReady = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // A cold start from Answer or a tap on the ring: queued until Dart is ready.
        // NOT on a recreate (rotation, process restore) or a launch from recents: the
        // intent is the one already handled, and replaying it would answer again.
        val fromHistory = (intent?.flags ?: 0) and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
        if (savedInstanceState == null && !fromHistory) {
            handleCallIntent(intent)
            handlePushTap(intent)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleCallIntent(intent)
        handlePushTap(intent)
    }

    /**
     * PD-32: a tap on an ordinary notification (JawwidPush.showMessage).
     *
     * The launcher activity is exported, so any app can start it with any extras. A tap
     * counts only when it carries this install's nonce, which no other app can know, and
     * only the allow-listed, id-shaped keys pass ([PushPayload.fromTap]). Calls never come
     * this way: they have their own intents (handleCallIntent). Held by [PushBridge] until
     * Dart listens on `jawwid/push_opens`; Dart then routes it.
     */
    private fun handlePushTap(intent: Intent?) {
        if (intent?.action != PushBridge.ACTION_OPEN) return
        val extras = intent.extras ?: return
        val raw = PushPayload.OPEN_KEYS.mapNotNull { k -> extras.getString(k)?.let { k to it } }.toMap()
        val open = PushPayload.fromTap(raw, extras.getString(PushBridge.EXTRA_NONCE), PushBridge.nonce(this)) ?: return
        // Consumed: a configuration change re-delivering this intent must not open it twice.
        intent.action = Intent.ACTION_MAIN
        PushBridge.open(open)
    }

    /**
     * A call action: shown over the lock screen and waking it (#408 review --
     * otherwise a full-screen ring or an Answer lands on the unlock prompt),
     * handed to Flutter, then cleared so nothing replays it.
     */
    private fun handleCallIntent(intent: Intent?) {
        val action = intent?.action ?: return
        if (action != JawwidPush.ACTION_ANSWER && action != JawwidPush.ACTION_OPEN_CALL) return
        // Another app can start this exported activity with these actions and any call id;
        // only the ring this app drew carries the install's nonce (as a notification tap does).
        if (!PushPayload.isTrustedTap(intent.getStringExtra(PushBridge.EXTRA_NONCE), PushBridge.nonce(this))) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON,
            )
        }
        JawwidPush.onCallIntent(applicationContext, intent)
        intent.action = null
        intent.removeExtra(JawwidPush.EXTRA_CALL_ID)
    }

    override fun onResume() {
        super.onResume()
        JawwidPush.inForeground = true
    }

    override fun onPause() {
        JawwidPush.inForeground = false
        super.onPause()
    }

    override fun cleanUpFlutterEngine(flutterEngine: FlutterEngine) {
        callChannel?.let { JawwidPush.detach(it) }
        callChannel = null
        pushDartReady = false
        PushBridge.detach()
        if (attached === this) attached = null
        super.cleanUpFlutterEngine(flutterEngine)
    }

    /** PD-64: the ringing channel's settings page, falling back to the app's notification settings. True when one opened. */
    private fun openCallChannelSettings(): Boolean {
        val channelPage = Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
            .putExtra(Settings.EXTRA_CHANNEL_ID, JawwidPush.CHANNEL_CALLS)
        return try {
            startActivity(channelPage)
            true
        } catch (e: ActivityNotFoundException) {
            openPhoneNotificationSettings()
        }
    }

    /** PD-64: the waiting ring reports, to Dart (see [RingReportStore]). Main thread. */
    private fun flushRingReports() {
        val channel = channel ?: return
        for (report in RingReportStore.take(applicationContext)) channel.invokeMethod("onRingReport", report)
    }

    /** Opens this app's notification settings in the phone's Settings. True when a settings screen opened. */
    private fun openPhoneNotificationSettings(): Boolean {
        // minSdk is 26: the per-app notification page exists on every supported phone.
        val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
        return try {
            startActivity(intent)
            true
        } catch (e: ActivityNotFoundException) {
            false
        }
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        attached = this
        // PD-90: the sticker background cut-out (ML Kit, on the phone).
        StickerCutout.attach(flutterEngine.dartExecutor.binaryMessenger)

        val channel = MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            CHANNEL_NAME,
        )
        this.channel = channel

        // PD-32: taps on ordinary notifications, and sign-out clearing the tray.
        val opens = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, OPENS_CHANNEL)
        PushBridge.openChannel = opens
        opens.setMethodCallHandler { call, result ->
            when (call.method) {
                "listen" -> {
                    PushBridge.listen()
                    PushBridge.flushReplies(applicationContext)
                    result.success(null)
                }
                "clearDelivered" -> {
                    JawwidPush.clearMessages(applicationContext)
                    PushBridge.clearReplies(applicationContext)
                    result.success(null)
                }
                // The phone's own notification settings for this app (the screen that has the last word).
                "openNotificationSettings" -> {
                    result.success(openPhoneNotificationSettings())
                }
                // PD-64: the CALL channel's own page (sound, importance), else the app's page. For a muted or lowered ring.
                "openCallChannelSettings" -> {
                    result.success(openCallChannelSettings())
                }
                else -> result.notImplemented()
            }
        }

        val callChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, JawwidPush.CALL_CHANNEL_NAME)
        this.callChannel = callChannel
        callChannel.setMethodCallHandler { call, result ->
            when (call.method) {
                "ready" -> {
                    JawwidPush.attach(applicationContext, callChannel)
                    result.success(null)
                }
                "dismiss" -> {
                    call.argument<String>("callId")?.let { JawwidPush.cancelCall(applicationContext, it) }
                    result.success(null)
                }
                // S-06: the call keeps its microphone in the background (CallForegroundService).
                "ongoingStart" -> {
                    val callId = call.argument<String>("callId")
                    if (callId != null) CallForegroundService.start(applicationContext, callId, call.argument<String>("title").orEmpty())
                    result.success(null)
                }
                "ongoingStop" -> {
                    CallForegroundService.stop(applicationContext)
                    result.success(null)
                }
                // The in-app ring with the app open: the phone's own ringtone, on the ring volume.
                "ringStart" -> result.success(SystemRing.start(applicationContext).wire)
                "ringStop" -> {
                    SystemRing.stop()
                    result.success(null)
                }
                // LR-27: may a ring take over the screen (Android 14+), and the screen to allow it.
                "canUseFullScreenIntent" -> result.success(JawwidPush.canUseFullScreenIntent(applicationContext))
                "openFullScreenIntentSettings" -> result.success(openFullScreenIntentSettings())
                else -> result.notImplemented()
            }
        }

        channel.setMethodCallHandler { call, result ->
            when (call.method) {
                "start" -> {
                    startRegistering()
                    // PD-64: Dart is listening now, so ring reports that waited for it (a push while the app was closed) go.
                    pushDartReady = true
                    flushRingReports()
                    result.success(null)
                }
                // PD-64: what this phone can do about a call, read now (app version, notification permission, call channel,
                // ringer, Do Not Disturb). The registrar sends it with the token; the in-app banner reads it on resume.
                "deviceState" -> result.success(DeviceStateProbe.collect(applicationContext))
                // LR-11: the token without the prompt; answers whether `start` would prompt.
                "register" -> {
                    val promptPossible = registerForPush()
                    // PD-64: Dart is listening already (before the explanation), so waiting ring reports go now, whatever the
                    // person answers to the explanation.
                    pushDartReady = true
                    flushRingReports()
                    result.success(promptPossible)
                }
                else -> result.notImplemented()
            }
        }

        MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            SECURITY_SETTINGS_CHANNEL,
        ).setMethodCallHandler { call, result ->
            when (call.method) {
                "openSecuritySettings" -> result.success(openSecuritySettings())
                else -> result.notImplemented()
            }
        }
    }

    /**
     * App lock's "Open settings": the screen where the owner adds what app lock needs.
     *
     * Android 11+ has a biometric enrolment screen that also offers a screen lock (PIN,
     * pattern, password), asked here for exactly the strengths app lock accepts:
     * BIOMETRIC_STRONG or DEVICE_CREDENTIAL. A weak ("convenience") face unlock is not
     * one of them, and Android does not let an app use it. Not every phone ships that
     * screen, so Security settings, then Settings, are the fallbacks.
     *
     * Returns whether anything opened. It never throws into Flutter.
     */
    private fun openSecuritySettings(): Boolean {
        val candidates = mutableListOf<Intent>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            candidates.add(
                Intent(Settings.ACTION_BIOMETRIC_ENROLL).putExtra(
                    Settings.EXTRA_BIOMETRIC_AUTHENTICATORS_ALLOWED,
                    BiometricManager.Authenticators.BIOMETRIC_STRONG or
                        BiometricManager.Authenticators.DEVICE_CREDENTIAL,
                ),
            )
        }
        candidates.add(Intent(Settings.ACTION_SECURITY_SETTINGS))
        candidates.add(Intent(Settings.ACTION_SETTINGS))

        for (intent in candidates) {
            try {
                startActivity(intent)
                return true
            } catch (e: ActivityNotFoundException) {
                // This phone has no such screen; try the next one.
            } catch (e: SecurityException) {
                // Some vendors guard a screen; try the next one.
            }
        }
        return false
    }

    /**
     * LR-27: the system screen where the person lets this app's calls take over the
     * screen (Android 14+), with the app's notification settings as the fallback.
     * Returns whether anything opened; false below Android 14, where there is no such
     * permission to give. It never throws into Flutter.
     */
    private fun openFullScreenIntentSettings(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return false
        val candidates = listOf(
            Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, android.net.Uri.parse("package:$packageName")),
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName),
        )
        for (intent in candidates) {
            try {
                startActivity(intent)
                return true
            } catch (e: ActivityNotFoundException) {
                // This phone has no such screen; try the next one.
            } catch (e: SecurityException) {
                // Some vendors guard a screen; try the next one.
            }
        }
        return false
    }

    /**
     * Ask Firebase for this device's push token, and for permission to show
     * notifications (Android 13+).
     *
     * It never throws: a debug build without google-services.json has no
     * Firebase app, and then reports nothing -- push is simply off on that build.
     */
    private fun startRegistering() {
        if (registerForPush() && Build.VERSION.SDK_INT >= 33) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), NOTIFICATION_PERMISSION_REQUEST)
        }
    }

    /**
     * Everything [startRegistering] does EXCEPT ask for POST_NOTIFICATIONS (LR-11
     * `register`): the app explains notifications first and asks through `start`
     * only after Continue. Returns whether there is still a runtime prompt to show:
     * false before Android 13 (no such prompt) and once the permission is granted.
     */
    private fun registerForPush(): Boolean {
        JawwidPush.ensureChannels(applicationContext)
        val promptPossible = Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        if (FirebaseApp.getApps(applicationContext).isEmpty()) return promptPossible
        PushTokenStore.load(applicationContext)?.let { reportToken(it) }
        try {
            FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
                if (!token.isNullOrEmpty()) {
                    PushTokenStore.save(applicationContext, token)
                    reportToken(token)
                }
            }
        } catch (e: IllegalStateException) {
            // Firebase present but not initialised for messaging: push stays off.
        }
        return promptPossible
    }

    /**
     * Hand a token to Flutter. `kind` is always "standard": FCM has no VoIP
     * channel, which is why the server routes Android calls to ordinary tokens.
     */
    fun reportToken(token: String) {
        channel?.invokeMethod(
            "onToken",
            mapOf("token" to token, "platform" to "android", "kind" to "standard"),
        )
    }

    companion object {
        /** Shared with `push_tokens.dart`. One string, three places. */
        private const val CHANNEL_NAME = "jawwid/push_tokens"

        private const val NOTIFICATION_PERMISSION_REQUEST = 4601

        /** The activity whose engine is live, for a token rotated by JawwidMessagingService. */
        @Volatile
        private var attached: MainActivity? = null

        /** PD-64: hand waiting ring reports to Dart, if the app is open and Dart is listening; else they wait for the next start. */
        fun flushRingReportsIfReady(@Suppress("UNUSED_PARAMETER") context: android.content.Context) {
            val activity = attached ?: return
            if (!activity.pushDartReady) return
            activity.runOnUiThread { activity.flushRingReports() }
        }

        fun reportTokenIfAttached(token: String) {
            val activity = attached ?: return
            activity.runOnUiThread { activity.reportToken(token) }
        }

        /** Shared with `device_security_settings.dart`. */
        private const val SECURITY_SETTINGS_CHANNEL = "jawwid/device_security_settings"

        /** Shared with `lib/core/push/push_opens.dart`. */
        private const val OPENS_CHANNEL = "jawwid/push_opens"
    }
}
