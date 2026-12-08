# PD-61: a substitute supervisor writes as the covered supervisor

**What.** An admin sets, per parent group and date range, that a substitute supervisor writes in that group under
the covered supervisor's name and photo. The substitute signs in with her own account. Parents (and teachers) see only
the covered supervisor; staff see who really sent each message.

**Data model** (`supabase/migrations/20261207120000_chat_group_substitution.sql`)
- `chat.group_substitution(id, organization_id, conversation_id, main_staff_id, substitute_staff_id, starts_at, ends_at,
  reason, created_by, created_at, ended_at, ended_by)`. Guard trigger: both are live staff of the organization, the
  group is a student or family group, the substitute is `admin`/`coverage`, the covered person runs the group
  (`responsible` or `member`). SQL-owned, RLS on, no request-role grants.
- `chat.message.display_author_id` (nullable, staff). `author_id` stays the REAL sender; the column is the covered
  supervisor, stamped server-side at send time from `chat.active_substitution(sender, group, now())` and frozen by
  `chat.forbid_message_rewrite`. Only a customer-visible message is substituted; an internal note keeps her own name.
- The window is a live-row predicate (`starts_at <= now() < ends_at`, not ended): no sweep job, expiry to the second.

**Access.** `chat.staff_conversation_access` answers the existing `backup` basis (mode `coverage`) for the substitute on
that group only; `chat.staff_visible_conversation_ids` lists it in her chats. She does not reach the supervisor's other
groups. PD-33 covers (`supervisor_cover`, `coversOf`, the public cover lines) never read this table.

**Projection** (one place: `toMessageDto`, `toLastMessageDto`, the `message.created` client payload, the avatar check).
A viewer other than the real sender sees the covered supervisor's id, name, avatar and `onBehalfMode = 'owner'`; the
real sender sees herself (so the app's own-message test is unchanged). A staff viewer also gets `sentBy {id, name}`.
The real id never reaches a parent's socket. Her typing indicator names the covered supervisor. Her photo is not
authorized to parents through her messages; the covered supervisor's is.

**Notifications.** A live substitute is in the push audience (a parent's reply reaches her and the covered supervisor).

**Admin.** `GET/POST /org/group-substitutions`, `GET .../candidates`, `POST .../:id/end` (`org.manage`; super admin, or
the manager of the group's department, or the group's own supervisor for their own shift only). Audit: `substitution.started`, `substitution.ended` with a reason. Admin Web:
"Substitute sender" in the group's info panel; the thread shows "Sent by <name> as a substitute" to staff.

**Not covered / decided.** Calls are untouched. A parent who blocked the covered supervisor does not see substituted
messages (the block follows the displayed author). Read receipts and edit/delete key on the real author.
