package com.jawwid.jawwid_chat

import android.content.Context
import io.flutter.plugin.common.MethodChannel
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * Taps on ordinary notifications, on their way to Dart (`jawwid/push_opens`).
 *
 * A tap can arrive before Dart listens: the tap that launched the app does. It is held
 * here until `listen`, then handed over in order. Tokens are not here: they are
 * [PushTokenStore] and MainActivity's (`jawwid/push_tokens`, store blocker S-05).
 */
object PushBridge {
    const val EXTRA_NONCE = "jawwid.push.nonce"
    const val ACTION_OPEN = "com.jawwid.jawwid_chat.PUSH_OPEN"

    const val ACTION_REPLY = "com.jawwid.jawwid_chat.PUSH_REPLY"
    const val EXTRA_CONVERSATION_ID = "jawwid.push.conversationId"
    const val EXTRA_TAG = "jawwid.push.tag"
    const val KEY_REPLY_TEXT = "jawwid.push.replyText"
    private const val PREFS = "jawwid_push"
    private const val KEY_PENDING_REPLIES = "pending_replies"
    private const val REPLY_MAX_AGE_MS = 24L * 60 * 60 * 1000
    private const val REPLY_MAX_CHARS = 4000

    var openChannel: MethodChannel? = null
    private var listening = false
    private val pendingOpens = mutableListOf<Map<String, String>>()

    fun open(payload: Map<String, String>) {
        val channel = openChannel
        if (channel == null || !listening) {
            pendingOpens.add(payload)
            return
        }
        channel.invokeMethod("onOpen", payload)
    }

    fun listen() {
        listening = true
        val waiting = pendingOpens.toList()
        pendingOpens.clear()
        waiting.forEach(::open)
    }

    /** What a typed reply becomes while it waits for Dart: the key is minted ONCE here, so every retry is the same send. */
    private data class PendingReply(val id: String, val conversationId: String, val text: String, val at: Long)

    private val repliesInFlight = mutableSetOf<String>()

    /**
     * A reply typed into a chat notification. It is persisted FIRST (the receiver's process can die), then handed to Dart,
     * which sends it through the app's own session -- this file never touches a token (see lib/core/network/http_stack.dart:
     * a second refresher would revoke the account). Dart answers `sent`, `dropped` or `retry`; only the last keeps it.
     */
    fun reply(context: Context, conversationId: String, text: String, tag: String?, done: () -> Unit) {
        val clean = text.trim().take(REPLY_MAX_CHARS)
        if (clean.isEmpty()) { done(); return }
        val entry = PendingReply(UUID.randomUUID().toString(), conversationId, clean, System.currentTimeMillis())
        persist(context, entry)
        deliver(context, entry, tag, done)
    }

    /** Dart is listening: send what waited for it (a reply typed while the app was closed). */
    fun flushReplies(context: Context) {
        for (entry in loadAll(context)) deliver(context, entry, null) {}
    }

    private fun deliver(context: Context, entry: PendingReply, tag: String?, done: () -> Unit) {
        val channel = openChannel
        val ready = synchronized(this) { channel != null && listening && repliesInFlight.add(entry.id) }
        if (!ready || channel == null) {
            JawwidPush.replyOutcome(context, tag, JawwidPush.ReplyOutcome.QUEUED)
            done()
            return
        }
        fun settle(verdict: String?) {
            synchronized(this) { repliesInFlight.remove(entry.id) }
            val outcome = when (verdict) {
                "sent" -> JawwidPush.ReplyOutcome.SENT
                "dropped" -> JawwidPush.ReplyOutcome.FAILED
                else -> JawwidPush.ReplyOutcome.QUEUED
            }
            if (outcome != JawwidPush.ReplyOutcome.QUEUED) remove(context, entry.id)
            JawwidPush.replyOutcome(context, tag, outcome)
            done()
        }
        channel.invokeMethod(
            "onReply",
            mapOf("conversationId" to entry.conversationId, "text" to entry.text, "clientMessageId" to entry.id),
            object : MethodChannel.Result {
                override fun success(result: Any?) = settle(result as? String)
                override fun error(code: String, message: String?, details: Any?) = settle(null)
                override fun notImplemented() = settle(null)
            },
        )
    }

    @Synchronized
    private fun persist(context: Context, entry: PendingReply) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val list = JSONArray(prefs.getString(KEY_PENDING_REPLIES, "[]"))
        list.put(JSONObject().put("id", entry.id).put("c", entry.conversationId).put("t", entry.text).put("at", entry.at))
        prefs.edit().putString(KEY_PENDING_REPLIES, list.toString()).apply()
    }

    @Synchronized
    private fun remove(context: Context, id: String) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val list = JSONArray(prefs.getString(KEY_PENDING_REPLIES, "[]"))
        val kept = JSONArray()
        for (i in 0 until list.length()) if (list.getJSONObject(i).getString("id") != id) kept.put(list.getJSONObject(i))
        prefs.edit().putString(KEY_PENDING_REPLIES, kept.toString()).apply()
    }

    /** The persisted replies still fresh; stale ones (a day old: the moment has passed) are dropped, never sent. */
    @Synchronized
    private fun loadAll(context: Context): List<PendingReply> {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val list = JSONArray(prefs.getString(KEY_PENDING_REPLIES, "[]"))
        val now = System.currentTimeMillis()
        val fresh = JSONArray()
        val out = mutableListOf<PendingReply>()
        for (i in 0 until list.length()) {
            val o = list.getJSONObject(i)
            if (now - o.optLong("at", 0) > REPLY_MAX_AGE_MS) continue
            fresh.put(o)
            out.add(PendingReply(o.getString("id"), o.getString("c"), o.getString("t"), o.getLong("at")))
        }
        prefs.edit().putString(KEY_PENDING_REPLIES, fresh.toString()).apply()
        return out
    }

    /** Sign-out: a reply typed for the previous account must never reach the next one. */
    @Synchronized
    fun clearReplies(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY_PENDING_REPLIES).apply()
    }

    fun detach() {
        listening = false
        openChannel = null
    }

    /**
     * This install's secret for tap intents. The launcher activity is exported, so any app
     * can start it with made-up extras; only a PendingIntent this app built carries this.
     */
    fun nonce(context: Context): String {
        val prefs = context.getSharedPreferences("jawwid_push", Context.MODE_PRIVATE)
        prefs.getString("open_nonce", null)?.let { return it }
        val fresh = UUID.randomUUID().toString()
        prefs.edit().putString("open_nonce", fresh).apply()
        return fresh
    }
}
