package com.jawwid.jawwid_chat

import com.jawwid.jawwid_chat.RingReport.Reason
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** PD-63: what the phone tells the server about a ring. The reasons are exactly the server's words. */
class RingReportTest {
    private fun decide(
        enabled: Boolean = true,
        accepted: Boolean = true,
        importance: Int? = RingReport.IMPORTANCE_HIGH,
        sound: Boolean? = true,
        dnd: Boolean = false,
        foreground: Boolean = false,
    ) = RingReport.decide(enabled, accepted, importance, sound, dnd, foreground)

    @Test
    fun aHealthyRingIsPostedWithNoReason() {
        val v = decide()
        assertTrue(v.posted)
        assertNull(v.reason)
        assertEquals("posted", v.outcomeWire)
    }

    @Test
    fun deniedNotificationPermissionIsNotPosted() {
        val v = decide(enabled = false, accepted = false)
        assertFalse(v.posted)
        assertEquals(Reason.NOTIFICATIONS_DENIED, v.reason)
        assertEquals("not_posted", v.outcomeWire)
    }

    @Test
    fun aMutedCallChannelIsNotPostedEvenThoughNotifyWasAccepted() {
        val v = decide(importance = RingReport.IMPORTANCE_NONE)
        assertFalse(v.posted)
        assertEquals(Reason.CHANNEL_MUTED, v.reason)
    }

    @Test
    fun aRefusedNotifyThatIsNotAboutPermissionIsNotifyFailed() {
        assertEquals(Reason.NOTIFY_FAILED, decide(accepted = false).reason)
    }

    @Test
    fun aLoweredChannelIsPostedButSaysWhy() {
        for (importance in listOf(1, 2, 3)) {
            val v = decide(importance = importance)
            assertTrue(v.posted)
            assertEquals(Reason.CHANNEL_IMPORTANCE_LOW, v.reason)
        }
    }

    @Test
    fun doNotDisturbIsPostedButSilent() {
        val v = decide(dnd = true)
        assertTrue(v.posted)
        assertEquals(Reason.DO_NOT_DISTURB, v.reason)
    }

    @Test
    fun aRingingChannelWithNoSoundIsNoRingtone_butTheQuietChannelInFrontIsNot() {
        assertEquals(Reason.NO_RINGTONE, decide(sound = false).reason)
        // In front the heads-up is silent on purpose and the app rings itself: that is the foreground reason, never a fault.
        assertEquals(Reason.APP_IN_FOREGROUND, decide(sound = false, foreground = true).reason)
    }

    @Test
    fun beingInFrontIsReportedLastAndIsStillPosted() {
        val v = decide(foreground = true)
        assertTrue(v.posted)
        assertEquals(Reason.APP_IN_FOREGROUND, v.reason)
        // ...and a worse cause wins over it
        assertEquals(Reason.DO_NOT_DISTURB, decide(foreground = true, dnd = true).reason)
        assertEquals(Reason.CHANNEL_IMPORTANCE_LOW, decide(foreground = true, dnd = true, importance = 3).reason)
    }

    @Test
    fun aRingAndroidDroppedIsNotPosted() {
        val v = RingReport.droppedBySystem()
        assertFalse(v.posted)
        assertEquals(Reason.DROPPED_BY_SYSTEM, v.reason)
    }

    @Test
    fun theWordsAreTheServers() {
        assertEquals(
            setOf("notifications_denied", "channel_muted", "channel_importance_low", "do_not_disturb", "no_ringtone", "app_in_foreground", "notify_failed", "dropped_by_system"),
            Reason.values().map { it.wire }.toSet(),
        )
    }

    @Test
    fun deviceStateWords() {
        assertEquals(listOf("none", "min", "low", "default", "high", "high", "unknown"), listOf(0, 1, 2, 3, 4, 5, null).map { RingReport.importanceName(it) })
        assertEquals(listOf("silent", "vibrate", "normal", "unknown"), listOf(0, 1, 2, 9).map { RingReport.ringerName(it) })
        assertEquals(listOf("all", "priority", "none", "alarms", "unknown"), listOf(1, 2, 3, 4, 0).map { RingReport.dndName(it) })
    }
}
