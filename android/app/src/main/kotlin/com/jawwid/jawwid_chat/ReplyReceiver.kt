package com.jawwid.jawwid_chat

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.RemoteInput

/**
 * "Reply" on a chat notification: the typed text goes to Dart ([PushBridge.reply]), which sends it as the signed-in user
 * through the app's own session. This receiver never reads a token and never calls the server itself.
 *
 * Not exported, and still checked: the intent must carry this install's nonce, like a notification tap.
 */
class ReplyReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != PushBridge.ACTION_REPLY) return
        if (!PushPayload.isTrustedTap(intent.getStringExtra(PushBridge.EXTRA_NONCE), PushBridge.nonce(context))) return
        val conversationId = intent.getStringExtra(PushBridge.EXTRA_CONVERSATION_ID) ?: return
        val text = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(PushBridge.KEY_REPLY_TEXT)?.toString() ?: return
        val pending = goAsync()
        PushBridge.reply(context, conversationId, text, intent.getStringExtra(PushBridge.EXTRA_TAG)) { pending.finish() }
    }
}
