package com.jawwid.jawwid_chat

import android.app.NotificationManager
import android.content.Context
import android.media.AudioManager
import android.os.Build
import androidx.core.app.NotificationManagerCompat

/**
 * WHAT THIS PHONE CAN DO ABOUT A CALL, read from the phone itself (PD-63). Reads only; nothing is changed and no permission is
 * needed. Sent to the server at registration and on every app start, and read by the in-app banner.
 *
 * The words are the server's (`device-state.ts`). Nothing personal: versions, switches and levels.
 */
object DeviceStateProbe {
    fun collect(context: Context): Map<String, Any?> {
        JawwidPush.ensureChannels(context)
        val manager = context.getSystemService(NotificationManager::class.java)
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        val channel = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) manager?.getNotificationChannel(JawwidPush.CHANNEL_CALLS) else null
        return mapOf(
            "appVersion" to appVersion(context),
            "buildSha" to BuildConfig.GIT_SHA,
            "notificationsEnabled" to NotificationManagerCompat.from(context).areNotificationsEnabled(),
            "callChannelImportance" to RingReport.importanceName(channel?.importance),
            "callChannelSound" to (channel?.sound != null),
            "ringerMode" to RingReport.ringerName(audio?.ringerMode),
            "dndFilter" to RingReport.dndName(manager?.currentInterruptionFilter),
            "fullScreenOk" to JawwidPush.canUseFullScreenIntent(context),
        )
    }

    /** versionName+versionCode, like the store shows it. */
    private fun appVersion(context: Context): String? = try {
        val info = context.packageManager.getPackageInfo(context.packageName, 0)
        val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
        "${info.versionName}+$code"
    } catch (e: Exception) {
        null
    }
}
