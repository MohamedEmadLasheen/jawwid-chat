# Chat basics contract (branch fix/chat-basics-visible)

Owner rule (2026-12-18): Jawwid Chat feels like WhatsApp for EVERYONE (parent app, teacher app, Admin Web staff).
Ticks, typing, recording, edit, online/last seen work for all roles. Overrides PD-37's "families and teachers see no presence"
and PD-7's "no signals in a direct teacher<->parent chat". Decisions: see the PR body.

## Wire contract (server <-> both clients)
1. **Typing / recording.** `typing.started` / `typing.stopped` payload gains `activity: 'typing' | 'recording'`
   (absent = 'typing', so old clients keep working). Socket frame `typing.start { conversationId, activity? }`,
   `typing.stop { conversationId }`. HTTP: `POST /conversations/:id/typing { typing: boolean, activity?: 'typing'|'recording' }`.
   Who may send: anyone who may WRITE in the conversation (seated member, or staff with standing, e.g. the super admin).
   Who receives: every connected socket that may READ it (except the sender's own socket), incl. staff with standing, parents, teachers.
2. **Ticks.** `message.status` is always announced (the `realtime.receipts_announce` gate is removed in code).
   `status` on an author's own message: `sent` | `delivered` | `read`. A staff member with standing (not seated) who reads a conversation
   counts as a reader: the server records a receipt row for them. Rule: if the author is NOT staff, the staff side counts as ONE reader
   (any staff reaching the state is enough); if the author is staff and non-staff recipients exist, only non-staff recipients count;
   otherwise all countable readers (WhatsApp group rule). PD-7 direct teacher<->parent chats get ticks too.
   Clients: POST `/conversations/:id/messages/delivered {upToSeq}` on receiving `message.created`; POST `.../messages/read {upToSeq}` when the chat is open and visible.
3. **Presence.** `GET /presence?staff=<ids>&teachers=<ids>&contacts=<ids>` -> `{ presence: [{ actorId, online, lastSeenAt }] }`.
   Anyone may see the presence of anyone they share a live conversation with (any role), plus the existing staff rules.
   `presence.changed { actorId, state: 'online'|'offline', lastSeenAt }` goes to the same audience.
   A staff member's `hideLastSeen` still hides last seen (reciprocal), never "online". Every client sends socket frame `presence.heartbeat` every 20 s while connected
   (the app too: the realtime socket gains an `emit`).
4. **Edit.** Existing `PATCH /conversations/:id/messages/:messageId { body }` (author, 15 min, text only). Event `message.updated` with the message seq.
   Clients show "معدّلة" / "Edited" from `editedAt`.
5. **Voice notes** are client-only (app).

Each workstream owns its own files; do not edit another stream's files. Tests first for behaviour changes.
