package com.jawwid.jawwid_chat

import android.content.Context
import android.content.res.Configuration
import java.util.Locale

/**
 * Notification text is ENGLISH on every phone (owner, 2026-12-12), while the app itself stays in the person's language. The
 * server renders every push's title and body in English (notification.service.ts); these are the app's own fallbacks, for a
 * push that carries none, and the lock-screen version of a notification.
 */
fun Context.englishString(id: Int): String {
    val config = Configuration(resources.configuration).apply { setLocale(Locale.ENGLISH) }
    return createConfigurationContext(config).getString(id)
}
