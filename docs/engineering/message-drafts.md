# Message drafts (المسودة), PD-94

Server-kept unsent messages. The server owns who sees what; a client never decides it.

## API (all `Authorization: Bearer`, all under `/api/v1`)

| Call | Meaning |
|---|---|
| `GET /message-drafts?conversationId=<id>` | Drafts I may see in one chat (mine, and for staff the colleagues' shared ones). Without `conversationId`: every chat of my list (for the chat-list previews). |
| `PUT /message-drafts/conversation/:conversationId` | Save MY draft in that chat (created if none). Body `{ text?, attachments?, replyToMessageId?, visibility?, mentions?, baseRev? }`. Returns `{ draft, merged }`. |
| `PUT /message-drafts/item/:id` | A colleague edits a draft I may see. Same body, same result. |
| `DELETE /message-drafts/item/:id?rev=<n>` | Remove it for everyone. `rev` (the revision I saw) is required. 409 `COMM.DRAFT_STALE` if it changed since: re-read, do not delete. 200 if already gone. |
| `POST /message-drafts/item/:id/send` body `{ rev? }` | Send it ONCE, as me, through the ordinary send checks. 409 `DRAFT_STALE` (changed), 409 `DRAFT_BUSY` (someone else is sending it), 404 `DRAFT_NOT_FOUND` (gone), or the ordinary send error (draft stays). Returns `{ ok, messageId }`. |

`MessageDraft` = `{ id, conversationId, ownerId, ownerName, mine, rev, text, attachments[], replyToMessageId, visibility, mentions, updatedAt, updatedById }`.
`attachments[]` = `{ id, kind, mimeType, byteSize, durationMs, originalName, width, height, url, thumbnailUrl }` (`url` is a signed media link bound to the viewer; object keys never reach a client).

### Saving
- `baseRev` = the `rev` of the copy the edit started from (omit/0 for a draft this device never saw on the server). If it is not the server's current `rev`, the server MERGES (never overwrites): the response has `merged: true` and `draft.text` is what everyone now has; the client puts that text in the box.
- A save needs text or an attachment. An empty box is a DELETE (with `rev`), never a save. A stale delete is refused (409), so an old empty copy cannot wipe newer text.
- `attachments` in a save: to keep an existing one send `{ id }`; to add one send the upload result `{ kind, objectKey, mimeType, byteSize, originalName?, durationMs?, width?, height?, thumbnailObjectKey? }` after the normal upload (`POST /conversations/:id/messages/attachments/authorize`, then PUT the bytes). Omitting a kept one removes it (its object is cleaned up by the server). At most 10; the apps use one photo OR one recording.
- `visibility`: `customer` (default) or `internal` (staff only; an internal note).
- One draft per person per chat. 404 `COMM.CONVERSATION_NOT_FOUND` if I cannot open the chat.

### Realtime
Event `draft.changed` to my own user room: `{ conversationId, draftId, ownerId, change: 'saved'|'deleted'|'sent', rev }`. It carries no text: re-read `GET /message-drafts?conversationId=`. It also reaches my own other devices (and the one that wrote it: ignore if `rev` is not newer than what you hold). Realtime may be missed: also re-read when the chat opens, when the app/tab returns to the foreground, and after reconnect.

### Who sees what (enforced by the server; the client only renders what it gets)
Teacher and parent: only their own. Staff: own + colleagues' drafts in chats they may open (primary/backup supervisor, manager, super admin), except the super admin's own and drafts in staff-only chats/groups. A colleague's draft has `mine: false`.

## Client behaviour (both web and app)
1. Typing never waits for the network: keep the text locally (and on the device, so it survives closing the app/tab or losing internet), then save ~1 s after the last keystroke, and also on leaving the chat / tab hidden / app paused. Retry when back online.
2. Opening a chat: show the local text at once, read the server copy; if the box is untouched adopt the server text; if the person already typed, keep theirs and save with the server's `rev` as `baseRev` (the server merges).
3. `draft.changed` from elsewhere: re-read; adopt into my own box only if I have not typed since my last save; never overwrite typing in progress.
4. Sending a normal message from the box: then `DELETE` my draft with its `rev` (ignore 404/409). A draft is never sent by itself.
5. Another person's draft (`mine: false`): a light strip above the box: `مسودة من <name>`, its text/photo/recording mark, and three buttons: إرسال (send), تعديل (edit: opens that person's text for editing, saved through `PUT item/:id`), حذف (asks a short confirmation, then DELETE). Several drafts: one compact row each with the writer's name, never covering the messages on a phone. My own box stays empty and usable. The box shows MY draft as usual.
6. Chat list: `مسودة:` + first words (or `📷 صورة` / `🎤 تسجيل صوتي`) for mine; `مسودة من <name>:` for a colleague's. A draft is not unread and sends no notification.
7. Sign-out: drop the local copy of drafts on this device (they stay on the server).
