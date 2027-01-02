/**
 * Stable, documented error codes. Clients (AI #3 mobile, AI #4 admin) branch on
 * these, never on message text. Adding a code is safe; changing one is a
 * breaking contract change. Documented in docs/communication/error-codes.md.
 */
export enum CommErrorCode {
  // --- BR-1 and the communication matrix ---
  /**
   * DEPRECATED by PD-7 (2026-10-14). PD-6's refusal for a teacher/parent pair
   * with no authorized relationship. Nothing in src/ raises it any more: PD-7
   * forbids the direct channel for every pair (BR1_TEACHER_PARENT_DIRECT).
   *
   * Kept, not deleted: shipped clients treat it as terminal (never retried),
   * and removing the constant would delete the contract those builds were
   * written against. Asserted by test/unit/authorization/br1-conformance.spec.ts.
   */
  TEACHER_PARENT_NOT_AUTHORIZED = 'COMM.TEACHER_PARENT_NOT_AUTHORIZED',
  /**
   * BR-1, restored by PD-7 (2026-10-14). A teacher and a parent may never share
   * a direct 1:1 conversation or call, whatever their relationship: refused on
   * open, on send (either side) and on call. They speak only in the Student
   * Group, with a live admin present (C-4).
   */
  BR1_TEACHER_PARENT_DIRECT = 'COMM.BR1_TEACHER_PARENT_DIRECT',
  BR1_ADMIN_PRESENCE_REQUIRED = 'COMM.BR1_ADMIN_PRESENCE_REQUIRED',
  ROLE_CANNOT_MESSAGE_FAMILY = 'COMM.ROLE_CANNOT_MESSAGE_FAMILY',
  TEACHER_TEACHER_DISABLED = 'COMM.TEACHER_TEACHER_DISABLED',
  STAFF_STAFF_DISABLED = 'COMM.STAFF_STAFF_DISABLED',
  INVALID_PARTICIPANTS = 'COMM.INVALID_PARTICIPANTS',

  // --- Authorization ---
  NOT_ON_DUTY = 'COMM.NOT_ON_DUTY',
  ASSIST_NOT_PERMITTED = 'COMM.ASSIST_NOT_PERMITTED',
  ESCALATION_NOT_PERMITTED = 'COMM.ESCALATION_NOT_PERMITTED',
  NOT_CONVERSATION_MEMBER = 'COMM.NOT_CONVERSATION_MEMBER',
  /**
   * 403. Family-facing staff, same organization, but the conversation's family
   * is not in this admin's charge: not a member, not the family's owner, not on
   * duty for it, not its live sticky handler. Managers are never refused this.
   */
  STAFF_OUT_OF_SCOPE = 'COMM.STAFF_OUT_OF_SCOPE',
  CONTACT_CANNOT_MESSAGE = 'COMM.CONTACT_CANNOT_MESSAGE',
  CONTACT_CANNOT_WRITE_INTERNAL = 'COMM.CONTACT_CANNOT_WRITE_INTERNAL',
  TEACHER_CANNOT_WRITE_INTERNAL = 'COMM.TEACHER_CANNOT_WRITE_INTERNAL',
  MEMBER_IS_SILENT = 'COMM.MEMBER_IS_SILENT',
  ACTOR_INACTIVE = 'COMM.ACTOR_INACTIVE',
  CANNOT_MANAGE_MEMBERSHIP = 'COMM.CANNOT_MANAGE_MEMBERSHIP',
  /**
   * A Student Group is provisioned by Jawwid staff for a family in their scope:
   * a manager for any family in their organization, an admin or coverage admin
   * for a family they own. Never by a parent, a teacher or department staff.
   */
  CANNOT_PROVISION_STUDENT_GROUP = 'COMM.CANNOT_PROVISION_STUDENT_GROUP',
  CANNOT_APPROVE = 'COMM.CANNOT_APPROVE',
  /**
   * A request body that fails validation (API-CONTRACT section 1: 400, the
   * message names the field). Shared with every route; first emitted by
   * `POST /conversations/:id/members`, whose missing reason used to reach the
   * audit_log NOT NULL constraint and fail as a 500.
   */
  VALIDATION = 'COMMON.VALIDATION',
  /** PD-90: stickers are not switched on for this person. 403. */
  STICKER_NOT_ENABLED = 'COMM.STICKER_NOT_ENABLED',
  /** PD-90: no such sticker, or none this person may use (removed, revoked, someone else's). 404. */
  STICKER_NOT_FOUND = 'COMM.STICKER_NOT_FOUND',
  /** PD-90: the picture or its text is not an acceptable sticker (type, size, text length). 400. */
  STICKER_INVALID = 'COMM.STICKER_INVALID',
  NOT_MESSAGE_AUTHOR = 'COMM.NOT_MESSAGE_AUTHOR',
  DELETE_WINDOW_EXPIRED = 'COMM.DELETE_WINDOW_EXPIRED',
  /** The author's edit window (`communication.edit_window_minutes`) has passed. */
  EDIT_WINDOW_EXPIRED = 'COMM.EDIT_WINDOW_EXPIRED',
  /**
   * Only a published, never-moderated, undeleted TEXT message can be edited: a
   * message that went through approval stays exactly as it was approved. 409.
   */
  MESSAGE_NOT_EDITABLE = 'COMM.MESSAGE_NOT_EDITABLE',

  // --- Validation / state ---
  UNKNOWN_ACTOR = 'COMM.UNKNOWN_ACTOR',
  CONVERSATION_NOT_FOUND = 'COMM.CONVERSATION_NOT_FOUND',
  CONVERSATION_ARCHIVED = 'COMM.CONVERSATION_ARCHIVED',
  /** Archive (2026-12-21): permanent deletion is for the super admin and department managers only. */
  ARCHIVE_DELETE_FORBIDDEN = 'COMM.ARCHIVE_DELETE_FORBIDDEN',
  /** Permanent deletion reaches archived conversations only. */
  CONVERSATION_NOT_ARCHIVED = 'COMM.CONVERSATION_NOT_ARCHIVED',
  /** The archived conversation holds a record of the academy that must be handled first. */
  ARCHIVE_DELETE_BLOCKED = 'COMM.ARCHIVE_DELETE_BLOCKED',
  MESSAGE_NOT_FOUND = 'COMM.MESSAGE_NOT_FOUND',
  REPLY_TARGET_CROSS_CONVERSATION = 'COMM.REPLY_TARGET_CROSS_CONVERSATION',
  EMPTY_MESSAGE = 'COMM.EMPTY_MESSAGE',
  /** PARENT-003: the body is longer than MESSAGE_MAX_CHARACTERS (4000) characters. 400. */
  MESSAGE_TOO_LONG = 'COMM.MESSAGE_TOO_LONG',
  ATTACHMENT_TOO_LARGE = 'COMM.ATTACHMENT_TOO_LARGE',
  ATTACHMENT_TYPE_NOT_ALLOWED = 'COMM.ATTACHMENT_TYPE_NOT_ALLOWED',
  /**
   * PARENT-023: the attachment's object is not in storage, or is not what the
   * upload was authorized for (another size or type). 409: upload it (again),
   * then send. Without this a message pointed at nothing and its bubble could
   * never play.
   */
  ATTACHMENT_NOT_UPLOADED = 'COMM.ATTACHMENT_NOT_UPLOADED',
  /**
   * An attachment names an object outside the conversation it was sent to.
   * A policy refusal, not a validation error: the key may be perfectly
   * well-formed and may name a real object -- it just is not this
   * conversation's to read.
   */
  ATTACHMENT_NOT_IN_CONVERSATION = 'COMM.ATTACHMENT_NOT_IN_CONVERSATION',
  APPROVAL_ALREADY_DECIDED = 'COMM.APPROVAL_ALREADY_DECIDED',
  APPROVAL_REASON_REQUIRED = 'COMM.APPROVAL_REASON_REQUIRED',
  GROUP_ALREADY_EXISTS = 'COMM.GROUP_ALREADY_EXISTS',

  // --- Calling ---
  CALL_NOT_FOUND = 'COMM.CALL_NOT_FOUND',
  CALL_ALREADY_ENDED = 'COMM.CALL_ALREADY_ENDED',
  CALL_NOT_A_PARTICIPANT = 'COMM.CALL_NOT_A_PARTICIPANT',
  /**
   * The actor is recorded on this call but has already left it -- they
   * declined, or were dropped. A participant row survives leaving, so
   * "is a participant" and "is still on the call" are different questions and
   * the second one is the one that governs joining.
   */
  CALL_PARTICIPANT_LEFT = 'COMM.CALL_PARTICIPANT_LEFT',
  /** The call is no longer ringing, so there is nothing left to decline. */
  CALL_NOT_RINGING = 'COMM.CALL_NOT_RINGING',
  /**
   * Every other participant has left, so a direct call has already been
   * refused. Accepting it would record an answer nobody gave.
   */
  CALL_ALREADY_DECLINED = 'COMM.CALL_ALREADY_DECLINED',
  /** RETIRED by PD-19 (2026-10-21): no longer issued -- a parent member may
   *  start a group call. Kept so clients that still map it keep compiling. */
  PARENT_CANNOT_START_GROUP_CALL = 'COMM.PARENT_CANNOT_START_GROUP_CALL',

  // --- Stories ---
  /** Not a publisher. Also the answer to "may I see the viewer list?". */
  STORY_CANNOT_PUBLISH = 'COMM.STORY_CANNOT_PUBLISH',
  STORY_CANNOT_READ = 'COMM.STORY_CANNOT_READ',
  /**
   * Returned for "does not exist", "not yours to see" and "not published to
   * you" alike. Deliberately one code: distinguishing them would turn every
   * story route into an existence oracle.
   */
  STORY_NOT_FOUND = 'COMM.STORY_NOT_FOUND',
  /** PD-41: story media is a stories/ key Stories issued to this publisher (POST /stories/media), used once. 403. */
  STORY_MEDIA_NOT_GRANTED = 'COMM.STORY_MEDIA_NOT_GRANTED',
  STORY_EMPTY = 'COMM.STORY_EMPTY',
  STORY_TOO_LONG = 'COMM.STORY_TOO_LONG',
  STORY_ALREADY_PUBLISHED = 'COMM.STORY_ALREADY_PUBLISHED',
  STORY_NOT_PUBLISHED = 'COMM.STORY_NOT_PUBLISHED',
  /** Past expires_at. A 410: it existed, it does not any more. */
  STORY_EXPIRED = 'COMM.STORY_EXPIRED',
  STORY_DELETED = 'COMM.STORY_DELETED',
  /** PD-34: a Notification Center entry that is not the caller's, or does not exist -- one answer for both. */
  NOTIFICATION_NOT_FOUND = 'COMM.NOTIFICATION_NOT_FOUND',
  /** Stay signed in: this session's refresh is still being processed (a retry raced it). 503, safe to retry; never ends a session. */
  REFRESH_IN_PROGRESS = 'COMM.REFRESH_IN_PROGRESS',
  /** LR-46: the push token is another account's, registered by a session that is still signed in. 409. */
  DEVICE_TOKEN_IN_USE = 'COMM.DEVICE_TOKEN_IN_USE',
  STORY_DELETE_REASON_REQUIRED = 'COMM.STORY_DELETE_REASON_REQUIRED',
  /** The authored audience resolves to nobody the author may address. */
  STORY_AUDIENCE_EMPTY = 'COMM.STORY_AUDIENCE_EMPTY',
  STORY_AUDIENCE_INVALID = 'COMM.STORY_AUDIENCE_INVALID',
  /** The call to action is malformed: an unknown kind, a non-https link, a bad number. */
  STORY_CTA_INVALID = 'COMM.STORY_CTA_INVALID',
  /** The story has no call to action, so there is nothing to tap. */
  STORY_NO_CTA = 'COMM.STORY_NO_CTA',
  /** A photo, video or voice story carries no words: rule 2, no caption. */
  STORY_CAPTION_NOT_ALLOWED = 'COMM.STORY_CAPTION_NOT_ALLOWED',
  /** Family segmentation data (country, plan) is for the super admin and managers. */
  STORY_AUDIENCE_DATA_DENIED = 'COMM.STORY_AUDIENCE_DATA_DENIED',
  /** The family named for audience data does not exist in the caller's organization. */
  STORY_FAMILY_NOT_FOUND = 'COMM.STORY_FAMILY_NOT_FOUND',

  // --- PD-72 announcements (Notifications center phase 1) ---
  /** Super admin only in phase 1. */
  ANNOUNCEMENT_FORBIDDEN = 'COMM.ANNOUNCEMENT_FORBIDDEN',
  /** The audience filter is malformed (400). */
  ANNOUNCEMENT_AUDIENCE_INVALID = 'COMM.ANNOUNCEMENT_AUDIENCE_INVALID',
  /** The audience resolves to nobody (400). */
  ANNOUNCEMENT_AUDIENCE_EMPTY = 'COMM.ANNOUNCEMENT_AUDIENCE_EMPTY',
  /** Title/body missing in a language, over length, or an unknown link kind (400). */
  ANNOUNCEMENT_MESSAGE_INVALID = 'COMM.ANNOUNCEMENT_MESSAGE_INVALID',
  /** The idempotency key is missing or malformed (400). */
  ANNOUNCEMENT_KEY_INVALID = 'COMM.ANNOUNCEMENT_KEY_INVALID',
  /** No such campaign in the caller's organization (404). */
  ANNOUNCEMENT_NOT_FOUND = 'COMM.ANNOUNCEMENT_NOT_FOUND',
  /** A supervisor asked for an audience beyond her own students' families: teachers or everyone (403). */
  ANNOUNCEMENT_SCOPE_FORBIDDEN = 'COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN',
  /** Every family a supervisor's announcement reaches already received its limit in the rolling window (429). */
  ANNOUNCEMENT_RATE_LIMITED = 'COMM.ANNOUNCEMENT_RATE_LIMITED',
  /** A saved segment / template name or body is malformed: name 1 to 60 characters, a valid filter or message (400). */
  ANNOUNCEMENT_SAVED_INVALID = 'COMM.ANNOUNCEMENT_SAVED_INVALID',
  /** No such saved segment / template visible to the caller (404; another owner's and another organization's read the same). */
  ANNOUNCEMENT_SAVED_NOT_FOUND = 'COMM.ANNOUNCEMENT_SAVED_NOT_FOUND',
  /** The name is already used by one of the caller's saved segments / templates (409, case-insensitive). */
  ANNOUNCEMENT_SAVED_DUPLICATE = 'COMM.ANNOUNCEMENT_SAVED_DUPLICATE',
  /** The caller already holds the maximum of saved segments / templates (409). */
  ANNOUNCEMENT_SAVED_LIMIT = 'COMM.ANNOUNCEMENT_SAVED_LIMIT',
  /** The schedule object is malformed, in the past, under the 5 minute lead or beyond 180 days (400). */
  ANNOUNCEMENT_SCHEDULE_INVALID = 'COMM.ANNOUNCEMENT_SCHEDULE_INVALID',
  /** Local-time mode with a chosen time inside the quiet hours 00:00-07:59 (400). Nothing is saved. */
  ANNOUNCEMENT_QUIET_HOURS = 'COMM.ANNOUNCEMENT_QUIET_HOURS',
  /** Some recipients' local time falls in 00:00-07:59 and the sender has not set acceptQuietShift (409, detail has the counts). */
  ANNOUNCEMENT_QUIET_SHIFT_NOT_ACCEPTED = 'COMM.ANNOUNCEMENT_QUIET_SHIFT_NOT_ACCEPTED',
  /** Edit / cancel of a campaign that is not (or no longer) scheduled: it already went out, was cancelled or skipped (409). */
  ANNOUNCEMENT_NOT_SCHEDULED = 'COMM.ANNOUNCEMENT_NOT_SCHEDULED',

  // --- PD-74 occasions (birthdays and join anniversaries) ---
  /** Not the super admin or a manager (403). */
  OCCASION_FORBIDDEN = 'COMM.OCCASION_FORBIDDEN',
  /** A date, a switch or a kind is malformed (400). */
  OCCASION_INVALID = 'COMM.OCCASION_INVALID',
  /** No such person or family in the caller's organization (404). */
  OCCASION_NOT_FOUND = 'COMM.OCCASION_NOT_FOUND',
  /** A student's birth date lives in the student's details (enrolment); it is edited there (409). */
  OCCASION_BIRTH_IN_ENROLMENT = 'COMM.OCCASION_BIRTH_IN_ENROLMENT',
  /** A greeting template is malformed: a field empty or too long, an unknown placeholder, or the academy's name misspelt (400). */
  OCCASION_TEMPLATE_INVALID = 'COMM.OCCASION_TEMPLATE_INVALID',

  // --- App update notice ---
  /** Not the super admin (403). */
  APP_UPDATE_FORBIDDEN = 'COMM.APP_UPDATE_FORBIDDEN',
  /** A platform, a version or a type is malformed (400). */
  APP_UPDATE_INVALID = 'COMM.APP_UPDATE_INVALID',

  // --- Hiring stage bar (the bar and celebration at the top of the app) ---
  /** Not the super admin (403). */
  HIRING_STAGE_FORBIDDEN = 'COMM.HIRING_STAGE_FORBIDDEN',
  /** The submitted settings are malformed (400). */
  HIRING_STAGE_INVALID = 'COMM.HIRING_STAGE_INVALID',

  // --- PD-75 accounts (the academy's internal books) ---
  /** Not the super admin, or a money line / person / department outside the caller's scope (403). */
  FINANCE_FORBIDDEN = 'COMM.FINANCE_FORBIDDEN',
  /** An amount, a currency, a date, a line or a body is malformed (400). */
  FINANCE_INVALID = 'COMM.FINANCE_INVALID',
  /** No such entry, money line or person in the caller's organization (404). */
  FINANCE_NOT_FOUND = 'COMM.FINANCE_NOT_FOUND',
  /** The books are not open for this: month locked, before the books start date, books not started, already reversed (409). */
  FINANCE_CLOSED = 'COMM.FINANCE_CLOSED',
  /** No rate is known for a currency on that day (409). */
  FINANCE_NO_RATE = 'COMM.FINANCE_NO_RATE',

  // --- Admin Portal ---
  /** Not the super admin. The `/admin` inspection surface is theirs alone. Never retry. */
  ADMIN_INSPECTION_DENIED = 'COMM.ADMIN_INSPECTION_DENIED',

  // --- Realtime revocation (RT-009) ---
  /**
   * 503. The revocation (a membership removal, a logout, a session or account
   * revocation) IS committed and durable -- but not every API node confirmed
   * that it can no longer deliver to the revoked recipient on a decision made
   * before it. The operation is therefore NOT reported as complete. Retrying
   * the same request is safe and idempotent; it succeeds once every node
   * confirms.
   */
  REVOCATION_UNCONFIRMED = 'COMM.REVOCATION_UNCONFIRMED',

  // --- Saved schedule filters (PD-38) ---
  /** No such saved view among the caller's own (another person's reads the same as an unknown id; a non-staff caller too). 404. */
  SCHEDULE_VIEW_NOT_FOUND = 'COMM.SCHEDULE_VIEW_NOT_FOUND',
  /** A saved view is malformed: name 1 to 40 characters, view day/week/month, known filters only, bounded sizes. 400. */
  SCHEDULE_VIEW_INVALID = 'COMM.SCHEDULE_VIEW_INVALID',
  /** The caller already holds the maximum of 50 saved views. Delete one first. 409. */
  SCHEDULE_VIEW_LIMIT = 'COMM.SCHEDULE_VIEW_LIMIT',

  // --- Staff profiles ---
  /**
   * The profile does not exist, is in another organization, or is not one the
   * caller may see. One code for all three, so the route is not an existence
   * oracle for staff ids. 404.
   */
  STAFF_PROFILE_NOT_FOUND = 'COMM.STAFF_PROFILE_NOT_FOUND',
  /** The caller may see this profile but may not change this part of it. 403. */
  STAFF_PROFILE_EDIT_DENIED = 'COMM.STAFF_PROFILE_EDIT_DENIED',
  /** A field failed validation (length, characters, unknown field). 400. */
  STAFF_PROFILE_INVALID = 'COMM.STAFF_PROFILE_INVALID',
  /** Someone saved the profile after the caller loaded it. Reload, then retry. 409. */
  STAFF_PROFILE_CONFLICT = 'COMM.STAFF_PROFILE_CONFLICT',
  /** The uploaded bytes are not an acceptable profile photo. 400. */
  STAFF_AVATAR_INVALID = 'COMM.STAFF_AVATAR_INVALID',
  /** An official assignment (responsibility, reporting line) was refused. 403. */
  STAFF_ASSIGNMENT_DENIED = 'COMM.STAFF_ASSIGNMENT_DENIED',
  /** The assignment is not a lawful shape (hierarchy, duplicate, already ended). 409. */
  STAFF_ASSIGNMENT_INVALID = 'COMM.STAFF_ASSIGNMENT_INVALID',
  /** The organization-wide profile overview belongs to the super admin. 403. */
  STAFF_DIRECTORY_DENIED = 'COMM.STAFF_DIRECTORY_DENIED',
  /** The message cannot leave its conversation: deleted, held, rejected, a system message or a card. 403. */
  MESSAGE_NOT_FORWARDABLE = 'COMM.MESSAGE_NOT_FORWARDABLE',
  /** A chat theme or wallpaper request failed validation (unknown preset, wrong image). 400. */
  CHAT_THEME_INVALID = 'COMM.CHAT_THEME_INVALID',
  /**
   * A wallpaper photo was refused for what it IS, one code per reason so the
   * clients can say it in the viewer's language (the message stays English for
   * logs). 400 each: not a JPEG/PNG/WebP (or bytes that do not match the
   * declared type); over the byte limit; outside the pixel limits; animated.
   */
  CHAT_WALLPAPER_TYPE = 'COMM.CHAT_WALLPAPER_TYPE',
  CHAT_WALLPAPER_TOO_LARGE = 'COMM.CHAT_WALLPAPER_TOO_LARGE',
  CHAT_WALLPAPER_DIMENSIONS = 'COMM.CHAT_WALLPAPER_DIMENSIONS',
  CHAT_WALLPAPER_ANIMATED = 'COMM.CHAT_WALLPAPER_ANIMATED',
  /** No wallpaper for this viewer and chat (or not theirs to see). 404. */
  CHAT_WALLPAPER_NOT_FOUND = 'COMM.CHAT_WALLPAPER_NOT_FOUND',
  /** Exporting a chat (transcript + media) is the super admin's alone. 403. */
  CONVERSATION_EXPORT_DENIED = 'COMM.CONVERSATION_EXPORT_DENIED',
  // --- Staff tools: labels and quick replies (staff only) ---
  /** Labels and quick replies are staff tools; teachers and families never reach them. 403. */
  STAFF_TOOLS_DENIED = 'COMM.STAFF_TOOLS_DENIED',
  /** No such label or quick reply for this caller (or another person's private one). 404. */
  STAFF_TOOL_NOT_FOUND = 'COMM.STAFF_TOOL_NOT_FOUND',
  /** A name, colour, shortcut or body failed validation. 400. */
  STAFF_TOOL_INVALID = 'COMM.STAFF_TOOL_INVALID',
  /** PD-37: presence settings are staff-only (families and teachers have no presence to hide). 403. */
  PRESENCE_DENIED = 'COMM.PRESENCE_DENIED',
  /** That label name or shortcut is already taken in this library. 409. */
  STAFF_TOOL_CONFLICT = 'COMM.STAFF_TOOL_CONFLICT',
  // --- Profile photos (parents, teachers, children) ---
  /**
   * The photo does not exist or is not one the caller may see or change -- one
   * code for all of them, so a photo link is not an oracle. 404.
   */
  PROFILE_PHOTO_NOT_FOUND = 'COMM.PROFILE_PHOTO_NOT_FOUND',
  /** The caller may not change this photo (e.g. staff use their staff profile). 403. */
  PROFILE_PHOTO_DENIED = 'COMM.PROFILE_PHOTO_DENIED',
  /** The upload is not an acceptable profile photo (type, size, dimensions, key). 400. */
  PROFILE_PHOTO_INVALID = 'COMM.PROFILE_PHOTO_INVALID',
  /** PD-8: the learner has no supervisor, so no group can carry the required admin. 409. */
  LEARNER_UNSUPERVISED = 'COMM.LEARNER_UNSUPERVISED',
  /** PD-8: the organization structure (departments, supervision, backups) may not be changed by this actor. 403. */
  ORG_STRUCTURE_DENIED = 'COMM.ORG_STRUCTURE_DENIED',
  /** PD-8: the requested structure is not lawful (wrong department, ended link, mixed supervisors). 409. */
  ORG_STRUCTURE_INVALID = 'COMM.ORG_STRUCTURE_INVALID',
  /** PD-33: the change could not finish in time (a busy database); nothing was committed. 503; safe to retry. */
  ORG_STRUCTURE_BUSY = 'COMM.ORG_STRUCTURE_BUSY',
  /** PD-11: no such lesson, or none this caller may see. 404. */
  LESSON_NOT_FOUND = 'COMM.LESSON_NOT_FOUND',
  /** PD-11: this caller may see the lesson but may not record this on it. 403. */
  LESSON_DENIED = 'COMM.LESSON_DENIED',
  /** PD-11: the lesson is not in a state that allows this (already closed, not started, too late). 409. */
  LESSON_STATE = 'COMM.LESSON_STATE',
  /** PD-11: the teacher already has a lesson at that time. 409. */
  LESSON_TEACHER_BUSY = 'COMM.LESSON_TEACHER_BUSY',
  /** PD-10: this actor may not see, or may not make this change to, a Teacher File. 403. */
  TEACHER_FILE_DENIED = 'COMM.TEACHER_FILE_DENIED',
  /** PD-10: no such teacher in the actor's organization. 404, identical for a foreign id. */
  TEACHER_FILE_NOT_FOUND = 'COMM.TEACHER_FILE_NOT_FOUND',
  /** PD-10: the timeline refused the entry (already resolved, already recorded, wrong target). 409. */
  TEACHER_FILE_CONFLICT = 'COMM.TEACHER_FILE_CONFLICT',
  /** PD-18: payout accounts cannot be sealed or opened (no payout key configured, or a retired key). 503. */
  TEACHER_PAYROLL_UNAVAILABLE = 'COMM.TEACHER_PAYROLL_UNAVAILABLE',
  /** PD-43: this actor may not add a teacher, or may not name that supervisor. 403. */
  TEACHER_ONBOARDING_DENIED = 'COMM.TEACHER_ONBOARDING_DENIED',
  /** PD-92: this staff member may not see or make this change to a teacher application (or the form). 403. */
  TEACHER_APPLICATION_DENIED = 'COMM.TEACHER_APPLICATION_DENIED',
  /** PD-92: no such application or tracking link. 404, identical for every wrong id or token. */
  TEACHER_APPLICATION_NOT_FOUND = 'COMM.TEACHER_APPLICATION_NOT_FOUND',
  /** PD-92: the move is not allowed from this stage, or something else must be confirmed first. 409. */
  TEACHER_APPLICATION_CONFLICT = 'COMM.TEACHER_APPLICATION_CONFLICT',
  /**
   * PD-43: the sign-in e-mail, or the phone, cannot be used. One answer,
   * whatever holds it -- another organization's account, a parent, a teacher
   * out of the caller's reach -- so it tells nobody what exists (gate P2-5). 409.
   */
  TEACHER_EMAIL_UNAVAILABLE = 'COMM.TEACHER_EMAIL_UNAVAILABLE',
  /** PD-43: that sign-in is a teacher the caller reaches; `detail.teacher` names them. 409. */
  TEACHER_ALREADY_ADDED = 'COMM.TEACHER_ALREADY_ADDED',
  /** PD-43: that phone or e-mail is on another teacher's file; named in `detail.teacher` only when the caller reaches them. 409. */
  TEACHER_CONTACT_TAKEN = 'COMM.TEACHER_CONTACT_TAKEN',
  /** PD-43: the teacher has signed in; a password reset, not a first sign-in code. 409. */
  TEACHER_ALREADY_SIGNED_IN = 'COMM.TEACHER_ALREADY_SIGNED_IN',
  /** PD-43: the teacher's sign-in is suspended; reactivate it before anything else. 409. */
  TEACHER_SIGN_IN_SUSPENDED = 'COMM.TEACHER_SIGN_IN_SUSPENDED',
  /** PD-43: Give sign-in for a teacher who already has a login (send a new first sign-in code, or reset). 409. */
  TEACHER_HAS_SIGN_IN = 'COMM.TEACHER_HAS_SIGN_IN',
  /** PD-43: the database was too busy to finish adding the teacher; nothing was written. 503. */
  TEACHER_ONBOARDING_BUSY = 'COMM.TEACHER_ONBOARDING_BUSY',
  /** PD-43: a teacher still has students; move them to other teachers before offboarding. 409. */
  TEACHER_HAS_STUDENTS = 'COMM.TEACHER_HAS_STUDENTS',
  /** PD-43: a teacher has lessons ahead; offboard with cancelOpenLessons to cancel them. 409. */
  TEACHER_HAS_OPEN_LESSONS = 'COMM.TEACHER_HAS_OPEN_LESSONS',
  /**
   * PD-43 §3.4: an active teacher the caller reaches has the same name;
   * `detail.teachers` names them. A warning: confirmSimilarName continues. 409.
   */
  TEACHER_SIMILAR_NAME = 'COMM.TEACHER_SIMILAR_NAME',
  /** PD-12: no such certificate, or none this caller may see. 404. */
  CERTIFICATE_NOT_FOUND = 'COMM.CERTIFICATE_NOT_FOUND',
  /** PD-12: this caller may not request, issue or decline this certificate. 403. */
  CERTIFICATE_DENIED = 'COMM.CERTIFICATE_DENIED',
  /** PD-12: the certificate is not in a state that allows this (already decided, no group to deliver into). 409. */
  CERTIFICATE_STATE = 'COMM.CERTIFICATE_STATE',
  /** PD-41: the same certificate (recipient, type, Juz' or period) is already open or sent; detail names it. 409. */
  CERTIFICATE_DUPLICATE = 'COMM.CERTIFICATE_DUPLICATE',
  /** PD-41: a similar certificate exists for this recipient in the last 30 days; resend with confirmDuplicate. 409. */
  CERTIFICATE_DUPLICATE_SUSPECTED = 'COMM.CERTIFICATE_DUPLICATE_SUSPECTED',
  /** PD-41: send and Story need the requester's approval of the current design first. 409. */
  CERTIFICATE_NOT_APPROVED = 'COMM.CERTIFICATE_NOT_APPROVED',
  /** PD-41: the design changed since the reviewer looked at it; review the current revision. 409. */
  CERTIFICATE_REVISION_CHANGED = 'COMM.CERTIFICATE_REVISION_CHANGED',
  /** PD-41: the person who uploaded a design does not approve it. 403. */
  CERTIFICATE_SELF_APPROVAL = 'COMM.CERTIFICATE_SELF_APPROVAL',
  /** PD-41: the group the server would send into changed since it was shown; check it and send again. 409. */
  CERTIFICATE_TARGET_CHANGED = 'COMM.CERTIFICATE_TARGET_CHANGED',
  /** PD-41: the request did not opt in to a Story. 409. */
  CERTIFICATE_STORY_NOT_OPTED_IN = 'COMM.CERTIFICATE_STORY_NOT_OPTED_IN',
  /** PD-41: a student certificate's Story needs the family's recorded consent; none, or it was withdrawn. 409. */
  CERTIFICATE_STORY_CONSENT_MISSING = 'COMM.CERTIFICATE_STORY_CONSENT_MISSING',
  /** PD-41: a Story shows an image; this certificate's file is a PDF. 409. */
  CERTIFICATE_STORY_NEEDS_IMAGE = 'COMM.CERTIFICATE_STORY_NEEDS_IMAGE',
  /** PD-41: this certificate type is disabled; pick an active one. 409. */
  CERTIFICATE_TYPE_DISABLED = 'COMM.CERTIFICATE_TYPE_DISABLED',
  /** PD-12: no such leave request or teacher, or none this caller may see. 404. */
  LEAVE_NOT_FOUND = 'COMM.LEAVE_NOT_FOUND',
  /** PD-12: this caller may not request, decide or cancel this leave, or set this allowance. 403. */
  LEAVE_DENIED = 'COMM.LEAVE_DENIED',
  /** PD-12: the leave is not in a state that allows this (decided, overlapping, past, crossing a year). 409. */
  LEAVE_STATE = 'COMM.LEAVE_STATE',
  /** PD-12: open lessons fall inside the leave; approve again with cancelCollidingLessons. 409. */
  LEAVE_LESSONS_COLLIDE = 'COMM.LEAVE_LESSONS_COLLIDE',
  /** PD-32: parent feedback is filed by a family's parent and handled by the Teachers department; nobody else. 403. */
  FEEDBACK_DENIED = 'COMM.FEEDBACK_DENIED',
  /** PD-32: no such feedback, or no such child (with a teacher) in the parent's family. 404. */
  FEEDBACK_NOT_FOUND = 'COMM.FEEDBACK_NOT_FOUND',
  /** PD-32: the family or child has filed as much feedback as a day allows. 429. */
  FEEDBACK_LIMIT = 'COMM.FEEDBACK_LIMIT',
  /** PD-32: the feedback is not in a state that allows this (a complaint resolves through its PD-26 resolution). 409. */
  FEEDBACK_STATE = 'COMM.FEEDBACK_STATE',
  /** PD-12: this caller may not open this teacher's supervision conversation. 403. */
  SUPERVISION_DENIED = 'COMM.SUPERVISION_DENIED',
  /** PD-12: no such active teacher in the caller's organization. 404. */
  SUPERVISION_NOT_FOUND = 'COMM.SUPERVISION_NOT_FOUND',
  /** PD-12 S2: no such violation, lesson or teacher, or none this caller may see. 404. */
  DISCIPLINE_NOT_FOUND = 'COMM.DISCIPLINE_NOT_FOUND',
  /** PD-12 S2: only the Teachers department (and the super admin) records and decides discipline. 403. */
  DISCIPLINE_DENIED = 'COMM.DISCIPLINE_DENIED',
  /** PD-12 S2: not allowed now (already decided, below the late threshold, lesson not held, students still assigned). 409. */
  DISCIPLINE_STATE = 'COMM.DISCIPLINE_STATE',
  /** PD-12 S2: open lessons fall inside the suspension; decide again with cancelCollidingLessons. 409. */
  DISCIPLINE_LESSONS_COLLIDE = 'COMM.DISCIPLINE_LESSONS_COLLIDE',
  /**
   * PD-12 S2: a permanent suspension's lessons are cancelled first; some could not
   * be, so nothing was decided and the teacher is still active. `detail` names
   * the cancelled and the not-cancelled lessons. 409.
   */
  DISCIPLINE_NOT_CANCELLED = 'COMM.DISCIPLINE_NOT_CANCELLED',
  /** PD-12 S3: only Operations (in scope), the Operations Manager and the super admin read instalments. 403. */
  BILLING_DENIED = 'COMM.BILLING_DENIED',
  /** PD-12 S3: no such family in the caller's organization, or none this caller may see. 404. */
  BILLING_NOT_FOUND = 'COMM.BILLING_NOT_FOUND',
  /** PD-17: the instalment is already paid or voided, so it cannot be paid or voided again. 409. */
  BILLING_STATE = 'COMM.BILLING_STATE',
  /** PD-27: card payments are not configured on this deployment (no STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET). 503. */
  PAYMENTS_UNAVAILABLE = 'COMM.PAYMENTS_UNAVAILABLE',
  /**
   * PD-27 S1: another tap is opening Stripe's page for this same request right
   * now. 409; nothing was opened. Not "paid" or "closed": try again in a moment.
   */
  CHECKOUT_OPENING = 'COMM.CHECKOUT_OPENING',
  /**
   * Store payments policy: this request is not for live one-to-one lessons (e.g.
   * purpose `other`), so the app's card checkout and bank-transfer receipt refuse
   * it (App Store 3.1.3(d), Google Play 1:1 services). 409. Never retry in the app.
   */
  PAYMENT_NOT_IN_APP = 'COMM.PAYMENT_NOT_IN_APP',
  /**
   * PD-30: the child's group is read-only for the parent and the teacher -- the
   * subscription's lessons are used up (after the grace lessons) or an
   * instalment is overdue. Staff still write; the parent's direct chat with
   * their supervisor is never locked. Also refuses calls in the group and
   * booking a lesson for the child. 403. Retry after paying.
   */
  SUBSCRIPTION_LOCKED = 'COMM.SUBSCRIPTION_LOCKED',
  /**
   * PD-63 stage 4: the child's package has no lessons left, so the parent may read the group but not post in it, and no new
   * lesson is booked for it. Only with SUBSCRIPTION_LOCK_ENFORCED on. Staff and teachers still write. 403. Renew to reopen.
   */
  PACKAGE_CLOSED = 'COMM.PACKAGE_CLOSED',
  /** PD-30: granting or revoking an exception is the super admin's, the Operations Manager's and the Sales Manager's alone; the ledger is the payment recorders'. 403. */
  SUBSCRIPTION_DENIED = 'COMM.SUBSCRIPTION_DENIED',
  /** PD-30: already voided / revoked, or a renewal was already asked for today. 409. */
  SUBSCRIPTION_STATE = 'COMM.SUBSCRIPTION_STATE',
  /** PD-17: Parent Profiles are the administration's -- Operations (in scope), the Operations Manager and the super admin. Never a teacher. 403. */
  PARENT_PROFILE_DENIED = 'COMM.PARENT_PROFILE_DENIED',
  /** Detailed search is the administration's: a parent or a teacher is refused. 403. */
  SEARCH_DENIED = 'COMM.SEARCH_DENIED',
  /** PD-17: no such parent in the caller's organization, or none this caller may see. 404. */
  PARENT_PROFILE_NOT_FOUND = 'COMM.PARENT_PROFILE_NOT_FOUND',
  /**
   * PD-21: this caller may not reset, suspend, reactivate or impersonate this
   * account -- not staff, the target is the caller's own account, the super
   * admin's, or (for anyone but the super admin) another staff member's; or an
   * impersonation of a staff account. 403. Never retry.
   */
  ACCOUNT_ADMIN_DENIED = 'COMM.ACCOUNT_ADMIN_DENIED',
  /**
   * PD-40: this staff account does not hold the permission the route declares
   * (or the route declares none, or is a parent's or a teacher's own). 403.
   * Never retry: it changes only when the account's roles change.
   */
  PERMISSION_DENIED = 'COMM.PERMISSION_DENIED',
  /**
   * PD-40 PR-3: this caller may not create or manage this staff account, or
   * grant this role (plan §13 S1/S2: only the super admin creates supervisors
   * and managers; a department manager acts on the specialists of their own
   * department, with roles whose every key they hold and may delegate). 403.
   */
  STAFF_ACCOUNT_DENIED = 'COMM.STAFF_ACCOUNT_DENIED',
  /** PD-40 PR-3: no such staff account in the caller's reach. 404. */
  STAFF_ACCOUNT_NOT_FOUND = 'COMM.STAFF_ACCOUNT_NOT_FOUND',
  /** PD-40 PR-3: a malformed request -- name, e-mail, tier, department, role list or reason. 400. */
  STAFF_ACCOUNT_INVALID = 'COMM.STAFF_ACCOUNT_INVALID',
  /** PD-40 PR-3: the sign-in e-mail already signs in to Chat. 409. */
  STAFF_ACCOUNT_CONFLICT = 'COMM.STAFF_ACCOUNT_CONFLICT',
  /** PD-40 PR-3: an access role that cannot be defined -- an unknown or super-admin-only key, a bad tier, a taken key. 400. */
  ACCESS_ROLE_INVALID = 'COMM.ACCESS_ROLE_INVALID',
  /**
   * PD-40 PR-3: the edit adds a key that a manager who granted this role may not
   * grant; the message names those grants -- revoke them first (H5). 409.
   */
  ACCESS_ROLE_CONFLICT = 'COMM.ACCESS_ROLE_CONFLICT',
  /** PD-21: no such account in the caller's organization. 404. */
  ACCOUNT_ADMIN_NOT_FOUND = 'COMM.ACCOUNT_ADMIN_NOT_FOUND',
  /** PD-21: not in a state for this (suspend an inactive account, reactivate one that is not suspended, impersonate an inactive one). 409. */
  ACCOUNT_ADMIN_STATE = 'COMM.ACCOUNT_ADMIN_STATE',
  /**
   * PD-23: the account has no live session with this id -- ended already, or
   * another account's. One code for both, so the status never confirms that a
   * session id exists. 404.
   */
  SESSION_NOT_FOUND = 'COMM.SESSION_NOT_FOUND',
  /**
   * PD-21: not allowed in a support session (an administrator acting as a
   * parent or teacher): it would act in the person's name where others see it,
   * unlabelled -- receipts, calls, reactions, edits, devices, logout, ... 403.
   */
  SUPPORT_SESSION_FORBIDDEN = 'COMM.SUPPORT_SESSION_FORBIDDEN',
  /** PD-21: no such support session of the caller's. 404. */
  IMPERSONATION_NOT_FOUND = 'COMM.IMPERSONATION_NOT_FOUND',
  /** PD-21: the support session has ended, expired or reached its hour. 409. */
  IMPERSONATION_ENDED = 'COMM.IMPERSONATION_ENDED',
  /** PD-13: no such scheduled call, or none in a conversation this caller may read. 404. */
  SCHEDULED_CALL_NOT_FOUND = 'COMM.SCHEDULED_CALL_NOT_FOUND',
  /** PD-13: only someone who may start a call in the conversation schedules one there; only its creator cancels it. 403. */
  SCHEDULED_CALL_DENIED = 'COMM.SCHEDULED_CALL_DENIED',
  /** PD-13: cancelled, not yet open (more than 10 minutes early), or over (2 hours after its start). 409. */
  SCHEDULED_CALL_NOT_JOINABLE = 'COMM.SCHEDULED_CALL_NOT_JOINABLE',
  /** PD-81: only staff and teachers schedule a message (403); a parent or student is refused. */
  SCHEDULED_MESSAGE_DENIED = 'COMM.SCHEDULED_MESSAGE_DENIED',
  /** PD-95: no such draft, or one this person may not see (404, the same answer for both). */
  DRAFT_NOT_FOUND = 'COMM.DRAFT_NOT_FOUND',
  /** PD-95: the draft changed since the caller saw it (409); read it again. */
  DRAFT_STALE = 'COMM.DRAFT_STALE',
  /** PD-95: the draft is being sent right now by someone (409). */
  DRAFT_BUSY = 'COMM.DRAFT_BUSY',
  /** PD-81: no such scheduled message of this author (404, indistinguishable from another person's). */
  SCHEDULED_MESSAGE_NOT_FOUND = 'COMM.SCHEDULED_MESSAGE_NOT_FOUND',
  /** PD-81: it was already sent, cancelled or failed, or is being sent right now (409). */
  SCHEDULED_MESSAGE_NOT_PENDING = 'COMM.SCHEDULED_MESSAGE_NOT_PENDING',
  /** PD-81: the worker was down so long the message would arrive far too late; it was not sent. */
  SCHEDULED_MESSAGE_MISSED = 'COMM.SCHEDULED_MESSAGE_MISSED',

  // Teacher professional profile. The review states are a vocabulary of their
  // own: a client that cannot tell "you may not review" from "this is not ready
  // to review" shows the wrong thing to the wrong person.
  TEACHER_PROFILE_NOT_FOUND = 'COMM.TEACHER_PROFILE_NOT_FOUND',
  TEACHER_PROFILE_NOT_A_TEACHER = 'COMM.TEACHER_PROFILE_NOT_A_TEACHER',
  TEACHER_PROFILE_CANNOT_REVIEW = 'COMM.TEACHER_PROFILE_CANNOT_REVIEW',
  TEACHER_PROFILE_REVIEW_NOTE_REQUIRED = 'COMM.TEACHER_PROFILE_REVIEW_NOTE_REQUIRED',
  TEACHER_PROFILE_CONFLICT = 'COMM.TEACHER_PROFILE_CONFLICT',

  // The profile-level review codes are gone with the workflow that raised them
  // (NO_OPEN_REVISION, NOT_SUBMITTED, ALREADY_SUBMITTED, CERTIFICATES_UNDECIDED,
  // REVISION_CLOSED). A teacher saves their own profile and it is immediately
  // current, so there is no state a save can be refused for. REVIEW_NOTE_REQUIRED
  // stays: rejecting a CERTIFICATE still needs a reason.

  /** The teacher's own name, on chat.teacher -- the only teacher identity. */
  TEACHER_NAME_INVALID = 'COMM.TEACHER_NAME_INVALID',
  TEACHER_PROFILE_INVALID_CONTENT = 'COMM.TEACHER_PROFILE_INVALID_CONTENT',
  TEACHER_CERTIFICATE_NOT_FOUND = 'COMM.TEACHER_CERTIFICATE_NOT_FOUND',
  TEACHER_CERTIFICATE_INVALID_TYPE = 'COMM.TEACHER_CERTIFICATE_INVALID_TYPE',
  TEACHER_CERTIFICATE_TOO_LARGE = 'COMM.TEACHER_CERTIFICATE_TOO_LARGE',
  /** The upload never reached storage, so there is no file to claim. 409. */
  TEACHER_CERTIFICATE_NOT_UPLOADED = 'COMM.TEACHER_CERTIFICATE_NOT_UPLOADED',

  /** The caller is authenticated but is not a family contact, so has no parent profile. */
  PROFILE_NOT_AVAILABLE = 'COMM.PROFILE_NOT_AVAILABLE',
  /** A submitted name or About failed server-side validation. */
  PROFILE_FIELD_INVALID = 'COMM.PROFILE_FIELD_INVALID',
  /**
   * The learner is not in the caller's family.
   *
   * Deliberately ONE code for "no such learner" and "not your learner" alike: telling them
   * apart would turn every child route into an oracle for which learner ids exist, which is
   * the same reasoning STORY_NOT_FOUND above is written for.
   */
  LEARNER_NOT_IN_FAMILY = 'COMM.LEARNER_NOT_IN_FAMILY',

  // --- PD-29: Materials ---
  /** No such library item, recitation or upload, or none this caller may see. 404. */
  MATERIAL_NOT_FOUND = 'COMM.MATERIAL_NOT_FOUND',
  /** The library is managed by the super admin and the Teachers manager; this caller may not do this. 403. */
  MATERIAL_DENIED = 'COMM.MATERIAL_DENIED',
  /** A library item, import row or recitation failed validation. 400. */
  MATERIAL_INVALID = 'COMM.MATERIAL_INVALID',
  /** The uploaded file is not what it claims, or the package is refused (unsafe path, type, size). 400. */
  MATERIAL_FILE_REFUSED = 'COMM.MATERIAL_FILE_REFUSED',
  /** The upload never reached storage, so there is no file to use. 409. */
  MATERIAL_NOT_UPLOADED = 'COMM.MATERIAL_NOT_UPLOADED',
  /** The lessons site is not configured on this deployment (MATERIALS_SITE_BASE_URL). 409. */
  MATERIAL_UNAVAILABLE = 'COMM.MATERIAL_UNAVAILABLE',
  /** PD-36: the mention list is malformed (shape, span outside the text, overlap, too many). 400. */
  MENTION_INVALID = 'COMM.MENTION_INVALID',
  /**
   * PD-36: this person cannot be mentioned here by this sender -- not a member
   * and not in charge of the conversation, a parent naming a non-member, a role
   * mention from a non-parent, or a summons where none is taken. Nothing was
   * sent: a mention never grants standing. 403.
   */
  MENTION_NOT_ALLOWED = 'COMM.MENTION_NOT_ALLOWED',
  /** PD-36: no such mention of the caller. 404. */
  MENTION_NOT_FOUND = 'COMM.MENTION_NOT_FOUND',
  /** PD-36: the mention was already answered, has expired, or the caller lost their standing. 409. */
  MENTION_CLOSED = 'COMM.MENTION_CLOSED',
  /** A Materials feature that was retired (the memorization map, 2026-10-26). 410. */
  MATERIAL_RETIRED = 'COMM.MATERIAL_RETIRED',
  /** The shared Quran text could not be verified against its pinned fingerprints: nothing is served. 503. */
  QURAN_UNAVAILABLE = 'COMM.QURAN_UNAVAILABLE',
  /** A Quran range that does not exist or is too long (at most 50 ayat). 422. */
  QURAN_INVALID = 'COMM.QURAN_INVALID',

  // --- PD-48: lesson voice-over (computer voice, two teacher approvals per clip) ---
  /** No such lesson, string or clip (or not one this lesson's text knows). 404. */
  LESSON_AUDIO_NOT_FOUND = 'COMM.LESSON_AUDIO_NOT_FOUND',
  /** A malformed review: an unknown action, a missing reason or category, a hash that is not one. 422. */
  LESSON_AUDIO_INVALID = 'COMM.LESSON_AUDIO_INVALID',
  /** What was heard is not this clip, or the clip is no longer pending/approved, or a decision comes too early. 409. */
  LESSON_AUDIO_STATE = 'COMM.LESSON_AUDIO_STATE',
  /** The reviewer does not hold lesson_audio.review, or has already approved this clip. 403. */
  LESSON_AUDIO_DENIED = 'COMM.LESSON_AUDIO_DENIED',

  // --- PD-49: the review of children's Quran content and of game mechanics ---
  /** No such scope or item (or not one the API was built with). 404. */
  LESSON_CONTENT_NOT_FOUND = 'COMM.LESSON_CONTENT_NOT_FOUND',
  /** A malformed review: an unknown step or action, a missing category or reason, a hash that is not one. 422. */
  LESSON_CONTENT_INVALID = 'COMM.LESSON_CONTENT_INVALID',
  /** The text changed, is already rejected or withdrawn, a step is out of order or already signed. 409. */
  LESSON_CONTENT_STATE = 'COMM.LESSON_CONTENT_STATE',
  /** The reviewer does not hold the step's key, or already signed another step of this text. 403. */
  LESSON_CONTENT_DENIED = 'COMM.LESSON_CONTENT_DENIED',
  /** The API has no approvals signing key (LESSON_APPROVALS_SIGNING_KEY): nothing is exported unsigned. 503. */
  LESSON_CONTENT_SIGNING_UNAVAILABLE = 'COMM.LESSON_CONTENT_SIGNING_UNAVAILABLE',

  // --- PD-39: the teacher whiteboard ---
  /** No such board or page, or not one the caller may see (outside scope reads as missing). 404. */
  WHITEBOARD_NOT_FOUND = 'COMM.WHITEBOARD_NOT_FOUND',
  /** Only the owning teacher edits a board: staff, another teacher, a support session are refused. 403. */
  WHITEBOARD_DENIED = 'COMM.WHITEBOARD_DENIED',
  /** A malformed request or document: an unknown element, a verse carrying text, a page over 512 KB. 422. */
  WHITEBOARD_INVALID = 'COMM.WHITEBOARD_INVALID',
  /** The board changed since the revision the write names (another tab): reload or save a copy. 409. */
  WHITEBOARD_CONFLICT = 'COMM.WHITEBOARD_CONFLICT',
  /** The board is not in a state for this (trashed, retained, not trashed for a restore). 409. */
  WHITEBOARD_STATE = 'COMM.WHITEBOARD_STATE',
  /** A limit: boards, pages, or the teacher's document storage; `detail` names which. 409. */
  WHITEBOARD_LIMIT = 'COMM.WHITEBOARD_LIMIT',
  /**
   * Images and export are switched off on this deployment (config
   * `whiteboards.assets_enabled`): on only once the bucket and its versioning
   * exist (design §11.3). 503.
   */
  WHITEBOARD_ASSETS_OFF = 'COMM.WHITEBOARD_ASSETS_OFF',

  // --- PD-35: the visible seat (joining a conversation by choice) ---
  /** No such seat reason, or no feature on this deployment takes seats for it. 400. */
  SEAT_REASON_UNKNOWN = 'COMM.SEAT_REASON_UNKNOWN',
  /** This reason does not give the caller a seat here, now. 403. */
  SEAT_NOT_ELIGIBLE = 'COMM.SEAT_NOT_ELIGIBLE',
  /** A seat for this reason cannot be taken in this kind of conversation (a 1:1). 409. */
  SEAT_NOT_ALLOWED_HERE = 'COMM.SEAT_NOT_ALLOWED_HERE',
  /** The caller is already a member in their own right: there is no seat to take. 409. */
  SEAT_ALREADY_MEMBER = 'COMM.SEAT_ALREADY_MEMBER',
  /** The caller holds no open seat here. 404. */
  SEAT_NOT_FOUND = 'COMM.SEAT_NOT_FOUND',
  /** A join's note or source failed validation. 400. */
  SEAT_INVALID = 'COMM.SEAT_INVALID',

  // --- PD-35 B5: escalation cases ---
  /** No such case, or not one the caller may see (an unscoped subject reads the same). 404. */
  CASE_NOT_FOUND = 'COMM.CASE_NOT_FOUND',
  /** The caller may see the case but not act on it (only its owner, the target manager, the super admin). 403. */
  CASE_DENIED = 'COMM.CASE_DENIED',
  /** The case is closed, or the change does not follow open -> in_progress -> resolved | cancelled. 409. */
  CASE_STATE = 'COMM.CASE_STATE',
  /** A field failed validation. 400. */
  CASE_INVALID = 'COMM.CASE_INVALID',

  // --- PD-47: tasks ---
  /** No such task, or not one the caller may see (assignee, responsible manager, teacher supervisor, super admin). 404. */
  TASK_NOT_FOUND = 'COMM.TASK_NOT_FOUND',
  /** The caller may see the task but not do this (only the assignee completes or disputes; only the responsible manager or the super admin decides). 403. */
  TASK_DENIED = 'COMM.TASK_DENIED',
  /** The task is closed, or the action is not one of its exits from where it stands. 409. */
  TASK_STATE = 'COMM.TASK_STATE',
  /** A field failed validation, or the new assignee is not a live person of the organization. 400. */
  TASK_INVALID = 'COMM.TASK_INVALID',

  // --- PD-35 B6: department rooms ---
  /** Calls are not available in a department room (a later PD-19 decision). 403. */
  CALL_NOT_IN_ROOM = 'COMM.CALL_NOT_IN_ROOM',

  // --- PD-35 B7: the action log ---
  /** No such staff member, or not one whose log the caller may read (self, their department's manager, the super admin). 404. */
  ACTION_LOG_NOT_FOUND = 'COMM.ACTION_LOG_NOT_FOUND',

  // --- PD-42: entering families by hand ---
  /** Families are entered by Sales and Operations supervisors (for their own families) and their managers. 403, before any lookup. */
  INTAKE_DENIED = 'COMM.INTAKE_DENIED',
  /** No such family or child, or not one of the caller's own families. 404. */
  INTAKE_NOT_FOUND = 'COMM.INTAKE_NOT_FOUND',
  /** A field failed validation (the message names it). 400. */
  INTAKE_INVALID = 'COMM.INTAKE_INVALID',
  /** The intake id was used by someone else or for another body, or the change does not apply any more. 409. */
  INTAKE_STATE = 'COMM.INTAKE_STATE',
  /**
   * Entering families waits for the contact-key backfill (every existing
   * family's parents keyed), so that no parent is entered twice. 409; the
   * operator runs family-contact-keys-backfill --apply.
   */
  INTAKE_NOT_READY = 'COMM.INTAKE_NOT_READY',
  /**
   * This parent is already in Chat (the e-mail or the number). `detail` names
   * the family only when the caller may handle it; otherwise it says nothing
   * more. 409. Add the children to that family instead.
   */
  PARENT_EXISTS = 'COMM.PARENT_EXISTS',
  /** A child with this name (and date of birth) is already in the family; resend with confirmDuplicate for twins. 409. */
  CHILD_EXISTS = 'COMM.CHILD_EXISTS',
  // --- PD-59: the Sales pipeline ---
  /** The pipeline (and a lead's contact) is for Sales and the super admin. 403, before any lookup. */
  SALES_LEAD_DENIED = 'COMM.SALES_LEAD_DENIED',
  /** No such lead in this organization. 404. */
  SALES_LEAD_NOT_FOUND = 'COMM.SALES_LEAD_NOT_FOUND',
  /** A field failed validation (the message names the field, never its value). 400. */
  SALES_LEAD_INVALID = 'COMM.SALES_LEAD_INVALID',
  /** The change does not apply to the lead's stage (a trial decides it, already converted, no contact). 409. */
  SALES_LEAD_STATE = 'COMM.SALES_LEAD_STATE',
  // --- PD-57 WP-1: Report (roadmap 2026-11-03 §5.4) ---
  /**
   * The message or person is not one the reporter can see now: a message they
   * cannot read (or no such message), a person they share no conversation with
   * (or no such person). One answer for all, so a report never confirms that a
   * message or a person exists. 404.
   */
  REPORT_TARGET_NOT_VISIBLE = 'COMM.REPORT_TARGET_NOT_VISIBLE',
  /** The reporter's own message, or themself. 400. */
  REPORT_SELF = 'COMM.REPORT_SELF',
  /**
   * Not reportable: a system or card message (the server's), or the academy's
   * official account, a manager or the Super Admin (the administrative
   * channel, roadmap §6.1 rule 6). 400.
   */
  REPORT_NOT_REPORTABLE = 'COMM.REPORT_NOT_REPORTABLE',
  /** The reason `other` needs a note (1-500 characters). 400. */
  REPORT_NOTE_REQUIRED = 'COMM.REPORT_NOTE_REQUIRED',
  /** This Idempotency-Key was used by this reporter for another report; use a new key. 409. */
  REPORT_KEY_REUSED = 'COMM.REPORT_KEY_REUSED',
  /** No such report in the caller's organization (another organization's reads the same). 404. */
  REPORT_NOT_FOUND = 'COMM.REPORT_NOT_FOUND',
  /** Another staff member has already taken this report. 409. */
  REPORT_ALREADY_TAKEN = 'COMM.REPORT_ALREADY_TAKEN',
  /** The report is closed (actioned or dismissed) and never changes. 409. */
  REPORT_CLOSED = 'COMM.REPORT_CLOSED',
  /**
   * PD-57 closure plan §4: POST /moderation/reports/:id/attachments/:index/url
   * -- the report (in the caller's scope) has no attachment at that index. 404.
   */
  REPORT_ATTACHMENT_NOT_FOUND = 'COMM.REPORT_ATTACHMENT_NOT_FOUND',
  // --- LD-12 / MG-3: the pre-posting content filter (Apple 1.2) ---
  /**
   * The text (a message, a caption, an edit, feedback, a name or a profile
   * text) holds a word on the content filter's list. Nothing was stored. The
   * message never names the word. 400; the client keeps the text so it can be
   * rephrased. Off when chat.config `moderation.content_filter.enabled` = false.
   */
  CONTENT_NOT_ALLOWED = 'COMM.CONTENT_NOT_ALLOWED',
  // --- PD-80: contact shield ---
  /** Not management of this organization. 403. */
  SHIELD_FORBIDDEN = 'COMM.SHIELD_FORBIDDEN',
  /** Someone decided this held message first; it is closed for everyone. 409. */
  SHIELD_DECIDED = 'COMM.SHIELD_DECIDED',
  /** An edit that would carry contact details is refused (the original stays). 400. */
  SHIELD_EDIT_REFUSED = 'COMM.SHIELD_EDIT_REFUSED',
  // --- PD-57 WP-2: Block (closure plan 2026-11-06 §5, roadmap §6.2) ---
  /**
   * The caller may not block, or nobody may block this person. `detail.reason`:
   * `staff_caller` (staff never block), `self`, `official_account`, `manager`
   * (any department manager) or `super_admin`. 403.
   */
  BLOCK_NOT_ALLOWED = 'COMM.BLOCK_NOT_ALLOWED',
  /** No such person, or none the caller shares a conversation with now. 404. */
  BLOCK_NO_SHARED_CONVERSATION = 'COMM.BLOCK_NO_SHARED_CONVERSATION',
  /** No block of the caller's with this id. 404. */
  BLOCK_NOT_FOUND = 'COMM.BLOCK_NOT_FOUND',
  /** The other person has blocked the caller: no direct conversation with them. 403. */
  DIRECT_BLOCKED = 'COMM.DIRECT_BLOCKED',
  /**
   * The person called cannot take a call now (they blocked the caller, and it is
   * not a lesson call): answered like a busy line, nobody is rung. 409.
   */
  CALL_UNAVAILABLE = 'COMM.CALL_UNAVAILABLE',
  /**
   * OA-12 (store payments: one teacher, one learner per paid lesson). While one
   * of the teacher's lessons is in its call window, a call in a lesson
   * conversation (Student Group or family group, never a class group) that
   * seats that teacher (still on the call) and that lesson's family may not
   * also seat a guardian of another family -- another learner. Refused on start (and in the call capability) and when that
   * guardian answers or asks for media. The lesson's own parents, the teacher
   * and staff are never refused it. 403; not retried. (A call already live
   * when the window opens is corrected by CallService.separateLessonLearners,
   * which announces `call.participant_left` with reason one_learner_lesson; a
   * guardian it took off who asks again for media, or answers, gets this code
   * while the window is open, CALL_PARTICIPANT_LEFT after.)
   */
  LESSON_ONE_LEARNER = 'COMM.LESSON_ONE_LEARNER',
  /**
   * TEACHER-027: the database could not serve the request in time (unreachable,
   * no pool connection, a transaction or statement timeout). Nothing was
   * committed. 503 with Retry-After; retry the same request.
   */
  DATABASE_UNAVAILABLE = 'COMM.DATABASE_UNAVAILABLE',

  // --- PD-58 Terms of Use (roadmap 2026-11-03 §7.4) ---
  /**
   * 403. The caller has not accepted the current version of its kind's terms
   * and of the Code of Conduct, and the route creates content others see.
   * `detail.required` lists what to accept ({documentKey, version, urlAr,
   * urlEn}); accept with POST /me/legal/accept, then retry.
   */
  TERMS_NOT_ACCEPTED = 'COMM.TERMS_NOT_ACCEPTED',
  /** 409. A version accepted is no longer the current one: reload GET /me and accept what it lists. */
  LEGAL_VERSION_STALE = 'COMM.LEGAL_VERSION_STALE',
  /** 400. The documents accepted are not exactly this account kind's terms plus the Code of Conduct. */
  LEGAL_WRONG_DOCUMENTS = 'COMM.LEGAL_WRONG_DOCUMENTS',
  /** 400. PD-16 sign-up without `acceptLegal` (the family terms and the Code of Conduct). */
  LEGAL_REQUIRED = 'COMM.LEGAL_REQUIRED',
  /**
   * 503. The owner's `legal.current.*` configuration is missing (production) or
   * names a version that was never published (anywhere). An operator fixes it;
   * nothing the caller can do. Never answered as "no terms required".
   */
  LEGAL_NOT_CONFIGURED = 'COMM.LEGAL_NOT_CONFIGURED',
}

export class CommError extends Error {
  constructor(
    readonly code: CommErrorCode,
    message: string,
    // A refusal that says "not found" IS a 404, whoever throws it. Several call
    // sites passed a canRead decision straight through and so answered another
    // organization's conversation as 403 CONVERSATION_NOT_FOUND while an unknown
    // id was 404 -- the status alone told a caller the id exists in another
    // tenant (found by org-scope-pd8.spec, 2026-10-15). Deciding it here means
    // no call site can forget it again.
    readonly status: number = code.endsWith('_NOT_FOUND') ? 404 : 403,
    /** Sent as `error.detail` (what the Admin Web client reads), beside the code and message. */
    readonly detail?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'CommError';
  }
}
