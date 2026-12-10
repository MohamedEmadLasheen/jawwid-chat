package com.jawwid.jawwid_chat

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * Ring reports waiting to reach the server (PD-64).
 *
 * The ring is drawn by native code that can run with no Flutter engine and no session in the process (a push while the app is
 * closed), and only Dart holds the session that may talk to the API. So a report is written down here first and handed to
 * Dart the moment it is listening: at once when the app is open, at the next app start when it was not. Nothing is lost to a
 * killed process; a report older than a day is dropped, since the call is long over and nobody is helped by it.
 *
 * It holds the call id, the verdict and the push token the ring came to -- the token the server must already know to accept it.
 * Private preferences, like [PushTokenStore].
 */
object RingReportStore {
    private const val PREFS = "jawwid_push"
    private const val KEY = "pending_ring_reports"
    private const val MAX_KEPT = 30
    private const val MAX_AGE_MS = 24L * 60 * 60 * 1000

    @Synchronized
    fun add(context: Context, callId: String, verdict: RingReport.Verdict, nowMs: Long = System.currentTimeMillis()) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val list = read(prefs.getString(KEY, null), nowMs)
        // A later report for the same call replaces the earlier one (a re-posted ring): the server keeps one per device too.
        for (i in list.length() - 1 downTo 0) if (list.getJSONObject(i).optString("callId") == callId) list.remove(i)
        list.put(
            JSONObject()
                .put("callId", callId)
                .put("outcome", verdict.outcomeWire)
                .put("reason", verdict.reason?.wire ?: JSONObject.NULL)
                .put("at", nowMs)
                .put("token", PushTokenStore.load(context) ?: JSONObject.NULL),
        )
        while (list.length() > MAX_KEPT) list.remove(0)
        prefs.edit().putString(KEY, list.toString()).apply()
    }

    /** Everything waiting, oldest first; the store is emptied. */
    @Synchronized
    fun take(context: Context, nowMs: Long = System.currentTimeMillis()): List<Map<String, Any?>> {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val list = read(prefs.getString(KEY, null), nowMs)
        prefs.edit().remove(KEY).apply()
        return (0 until list.length()).map { i ->
            val o = list.getJSONObject(i)
            mapOf(
                "callId" to o.getString("callId"),
                "outcome" to o.getString("outcome"),
                "reason" to if (o.isNull("reason")) null else o.getString("reason"),
                "at" to o.getLong("at"),
                "token" to if (o.isNull("token")) null else o.getString("token"),
            )
        }
    }

    private fun read(raw: String?, nowMs: Long): JSONArray {
        val out = JSONArray()
        val src = try { JSONArray(raw ?: "[]") } catch (e: org.json.JSONException) { JSONArray() }
        for (i in 0 until src.length()) {
            val o = src.optJSONObject(i) ?: continue
            if (nowMs - o.optLong("at", 0) <= MAX_AGE_MS) out.put(o)
        }
        return out
    }
}
