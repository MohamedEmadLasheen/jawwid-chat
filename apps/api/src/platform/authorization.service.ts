import { Inject, Injectable, Optional } from '@nestjs/common';
import { Conversation, ConversationMember } from '@prisma/client';
import { COVERAGE_SERVICE, STAFF_GROUP_FLAG_TOKEN, STAFF_SCOPE, SUBSCRIPTION_LOCK } from './tokens';
import { NO_STAFF_GROUP_FLAG, type StaffGroupFlag } from './staff-group-flag';
import { NO_SUBSCRIPTION_LOCK, type SubscriptionLockReader } from './subscription-lock';
import type { CoverageService } from './coverage.service';
import { NO_STAFF_SCOPE, StaffAccessBasis, type ActsFor, type StaffScope } from './staff-scope';
import { Actor, isConversationStaff, isFamilyFacingStaff } from './types';
import { CommErrorCode } from './errors';
import {
  NEVER_A_TEAM_MEMBER,
  NO_PROFILE_ACCESS,
  StaffProfilePermission,
  profilePermissionsFor,
  type StaffProfileAccess,
  type StaffProfileTarget,
} from './staff-profile-policy';
import { decideTeacherFileAccess, type RecordsDepartmentRole, type TeacherFileAccess, type TeachersDepartmentRole } from './teacher-file-policy';
import { accountAdminActs, type AccountAdminAct, type AccountAdminStanding } from './account-admin-policy';
import {
  ActorKind,
  CONVERSATION_STAFF_ROLES,
  ConversationType,
  GROUP_CONVERSATION_TYPES,
  MemberRole,
  Moderation,
  OnBehalfMode,
  StaffRole,
  Visibility,
  isSupervisorRole,
} from '../communication/contracts/vocab';

/**
 * PD-21: what an administrator may do to another account. PD-23 adds
 * 'sign_out' (end one or all of its sessions), under the same rule as suspend.
 * PD-40 moved the department matrix into account-admin-policy.ts.
 */
export type { AccountAdminAct, AccountAdminStanding } from './account-admin-policy';

/** PD-21: the account an administrator acts on, resolved by the caller. */
export interface AccountAdminTarget {
  accountId: string;
  organizationId: string;
  /** chat.account.kind: staff | family | teacher */
  kind: string;
  /** Present when kind = staff. */
  staffId?: string | null;
  staffRole?: string | null;
  /**
   * PD-40 PR-3: the actor is the manager of the department this staff member
   * (a specialist) belongs to -- chat.may_administer_staff_account, resolved
   * by the caller. Absent = no.
   */
  managedByActor?: boolean;
}

export type AnnouncementScope = 'org' | 'supervisor' | 'operations_manager' | 'teachers_manager';
export type AnnouncementReadScope = 'org' | 'department' | 'own';

export type Decision =
  | { allowed: true; onBehalfMode: string | null; moderation: string }
  | { allowed: false; code: CommErrorCode; reason: string };

const refuse = (code: CommErrorCode, reason: string): Extract<Decision, { allowed: false }> => ({ allowed: false, code, reason });
const deny = (code: CommErrorCode, reason: string): Decision => ({ allowed: false, code, reason });
const allow = (onBehalfMode: string | null = null, moderation: string = Moderation.PUBLISHED): Decision => ({
  allowed: true,
  onBehalfMode,
  moderation,
});

/**
 * PD-9 / PD-11: how an actor stands to one lesson. `manager` -- the super admin
 * or the Teachers department; `supervisor` -- the learner's PD-8 supervisor
 * (an Operations supervisor, their active backup, or the Operations manager
 * through staff_principals); `teacher` -- the lesson's own teacher; `family` --
 * a contact of the learner's family.
 */
export type LessonStanding = 'manager' | 'supervisor' | 'teacher' | 'family';

export type LessonAct =
  | 'report'
  | 'absence'
  | 'apology'
  | 'teacher_apology'
  | 'cancel'
  | 'teacher_no_show'
  | 'late_apology'
  | 'decide_apology_request'
  | 'decide_ruling'
  | 'book_makeup'
  | 'request_schedule_change'
  | 'move_lesson'
  | 'change_length'
  | 'decide_schedule_change'
  | 'resolve_makeup'
  | 'read_schedule'
  | 'transfer'
  | 'suspend'
  | 'late_excuse'
  | 'correct_outcome'
  | 'edit_report'
  | 'delete_report'
  | 'manage_enrollment'
  | 'read_profile'
  | 'read_materials'
  | 'correct_memorization';

/**
 * Who may record what (PD-11's table, extended by PD-15). The report is the
 * teacher's own words, so nobody writes it for them; an absence the Teachers
 * department may record when the teacher cannot; a late apology is the
 * family's to file and never the teacher's to judge.
 *
 * PD-15: the child's supervisor (Operations) records excuses from the group --
 * a student's before the start (`apology`) or after it (`late_excuse`, which
 * excuses at once), and a teacher's (`teacher_apology`). Corrections, and
 * editing or deleting any report, are the Teachers department's, Operations'
 * and the super admin's; a teacher edits their own report only.
 */
const LESSON_ACTS: Readonly<Record<LessonAct, readonly LessonStanding[]>> = {
  report: ['teacher'],
  absence: ['teacher', 'manager'],
  // Owner, 2026-12-12: the apology -- the student's and the teacher's -- is raised by supervision only. A parent or a teacher
  // has no apology and no late apology to raise; supervision records a late one as an excuse (`late_excuse`).
  apology: ['manager', 'supervisor'],
  teacher_apology: ['manager', 'supervisor'],
  // Owner, 2026-12-17: no excuse after the start for anyone (the route answers with a refusal).
  late_excuse: [],
  correct_outcome: ['manager', 'supervisor'],
  edit_report: ['teacher', 'manager', 'supervisor'],
  delete_report: ['manager', 'supervisor'],
  manage_enrollment: ['manager', 'supervisor'],
  cancel: ['manager'],
  teacher_no_show: ['manager'],
  late_apology: [],
  // PD-70: a parent's or a teacher's apology is a request; supervision (the child's supervisor, the Teachers department, the
  // super admin) approves or rejects it.
  decide_apology_request: ['manager', 'supervisor'],
  decide_ruling: ['manager'],
  // PD-11 T2: a family books the make-up it is owed itself, instantly; a
  // regular-time change it may only ask for. PD-15: the teacher and the
  // child's supervisor record the make-up time the family and teacher agreed.
  // Owner, 2026-12-17: excuses and make-up booking are supervision's only -- a parent and a teacher are refused here even
  // while an older app build still shows the button. `supervisor` includes the child's active backup; `manager` stays.
  book_makeup: ['manager', 'supervisor'],
  // PD-31: a teacher may ask for new weekly times too; the Teachers department
  // still decides. Moving ONE lesson is instant for everyone who takes part in
  // it -- the family within its limits (SchedulingService), never a violation.
  // Owner, 2026-12-12: a parent and a teacher have no "change lesson time" -- neither asking for new weekly times nor moving one
  // lesson. The Teachers department and the child's supervisor move a lesson; the Teachers department decides schedules.
  request_schedule_change: [],
  move_lesson: ['manager', 'supervisor'],
  // PD-79: merge a lesson with the next one, or extend it -- the child's supervisor, their active backup, the managers above them.
  // A parent and a teacher never; the server refuses them (standing 'family' / 'teacher').
  change_length: ['manager', 'supervisor'],
  decide_schedule_change: ['manager'],
  resolve_makeup: ['manager'],
  read_schedule: ['manager', 'supervisor', 'teacher', 'family'],
  // PD-11 T3: moving a child between teachers is the Teachers department's; a
  // pause or a stop may also be recorded by the child's own (Operations) supervisor.
  // PD-31: so may the change of teacher -- the child's PD-8 supervisor, their
  // active backup and the Operations Manager (chat.transfer_learner agrees).
  transfer: ['manager', 'supervisor'],
  suspend: ['manager', 'supervisor'],
  // PD-17: the Student Profile -- the administration (the Teachers department,
  // the super admin, the child's supervisor) and the child's own teacher. Not
  // the family: parents see their children on their own profile.
  read_profile: ['manager', 'supervisor', 'teacher'],
  // PD-29: a child's Materials page -- the library and opened this week -- for
  // the family, the child's own teacher and the staff whose PD-8 scope reaches
  // the child. correct_memorization served the memorization map, retired on
  // 2026-10-26 (its routes answer 410); no route asks for it any more.
  read_materials: ['manager', 'supervisor', 'teacher', 'family'],
  correct_memorization: ['manager', 'supervisor', 'teacher'],
};

export interface SendIntent {
  visibility: string;
  /** Only ASSIST / ESCALATION are honoured; OWNER vs COVERAGE is derived. */
  requestedMode?: string;
}

/**
 * Why the actor is being authorized for a call.
 *
 * PD-2 (2026-09-07) once refused a parent STARTING a group call while letting
 * them JOIN one. PD-19 (2026-10-21) superseded it: a member who may speak in a
 * conversation may start a call there, parents included. No rule currently
 * answers the two intents differently; start() and the join path still name
 * theirs, and INITIATE stays the default.
 */
export const CallIntent = {
  INITIATE: 'initiate',
  JOIN: 'join',
} as const;
export type CallIntent = (typeof CallIntent)[keyof typeof CallIntent];

type Conv = Pick<
  Conversation,
  | 'id'
  | 'type'
  | 'organizationId'
  | 'familyId'
  | 'stickyHandlerId'
  | 'stickyUntil'
  | 'teacherRequiresApproval'
  | 'parentRequiresApproval'
  | 'archivedAt'
>;

type Member = Pick<ConversationMember, 'actorId' | 'actorKind' | 'memberRole' | 'isSilent' | 'leftAt'>;

/**
 * A live member of a conversation, as it stands AT THE MOMENT OF THE OPERATION.
 *
 * `isActive` is what makes this different from the membership row: a member row
 * survives an account being deactivated, so "an admin is a member" and "an admin
 * is present" are not the same statement. Product decision C-4 requires the
 * second one, evaluated when the message is posted or the call is authorized.
 */
export interface LiveMember {
  actorId: string;
  actorKind: string;
  memberRole: string;
  /** Resolved identity state. Undefined means "not resolved"; only an explicit
   *  false excludes the member from satisfying admin presence. */
  isActive?: boolean;
}

/**
 * THE centralized communication authorization service.
 *
 * There is exactly one implementation of the communication matrix in this
 * codebase and it is this class. No controller, gateway or worker makes its own
 * access decision. Messaging and calling both route through it, so a permission
 * can never be enforced for chat but forgotten for calls.
 *
 * BR-1 (restored by PD-7, 2026-10-14, superseding PD-6) -- a teacher and a
 * parent NEVER share a direct 1:1 channel, message or call, whatever their
 * relationship. They communicate only inside the official Student Group, where
 * a live Jawwid admin is present (C-4). Defended three times over:
 *   1. canOpenDirect() below refuses to create the channel.
 *   2. canSend()/canCall() refuse it even if it exists -- a direct
 *      teacher<->parent conversation created under PD-6 stays readable as
 *      history and accepts nothing new.
 *   3. Database triggers (chat.enforce_direct_conversation_rules,
 *      chat.enforce_call_participant_rules, chat.enforce_br1_direct_message)
 *      refuse the row outright, so a compromised API or a manual SQL session
 *      cannot create one either.
 *
 * PD-6 made this decision depend on a resolved relationship. PD-7 removed that
 * input: the refusal is decided from the participant KINDS alone, so no
 * relationship lookup, stale or forged, can open the channel again.
 */
@Injectable()
export class AuthorizationService {
  constructor(
    // Kept for the positional construction the harnesses share. Since PD-8 the
    // coverage engine (on_duty) decides NOTHING here: backup access is an
    // explicit, activated chat.supervisor_backup link, read through `scope`.
    @Inject(COVERAGE_SERVICE) private readonly coverage: CoverageService,
    // PD-8: the staff conversation scope. Defaults to nobody-in-scope, so a
    // construction that forgets it narrows staff access instead of widening it.
    @Optional() @Inject(STAFF_SCOPE) private readonly scope: StaffScope = NO_STAFF_SCOPE,
    // PD-63 stage 4: a closed package (no lessons left) keeps the parent from posting. Defaults to no locks at all.
    @Optional() @Inject(SUBSCRIPTION_LOCK) private readonly packageLocks: SubscriptionLockReader = NO_SUBSCRIPTION_LOCK,
    // Staff groups: who has the feature. Defaults to nobody, so a construction that forgets it hides the feature.
    @Optional() @Inject(STAFF_GROUP_FLAG_TOKEN) private readonly staffGroupFlag: StaffGroupFlag = NO_STAFF_GROUP_FLAG,
  ) {}

  /** Staff groups: may this actor see anything of the feature at all? (`feature.staff_groups`). */
  staffGroupsEnabled(actorId: string): Promise<boolean> {
    return this.staffGroupFlag.enabled(actorId);
  }

  /** A staff group is a not-found for whoever does not have the feature; every other conversation passes. */
  private async staffGroupHidden(actor: Actor, conv: { type: string }): Promise<boolean> {
    return conv.type === ConversationType.STAFF_GROUP && !(await this.staffGroupFlag.enabled(actor.actorId));
  }

  // ------------------------------------------------------------------
  // Opening a 1:1 channel
  // ------------------------------------------------------------------

  /**
   * The complete allow-list for direct conversations. Anything not named here
   * is denied, so a new actor kind is denied by default rather than allowed by
   * accident.
   */
  canOpenDirect(
    a: Actor,
    b: Actor,
    /**
     * PD-8: for a Parent <-> staff pair, does the staff side reach the parent's
     * family (chat.staff_reaches_family -- supervises one of its children, or
     * acts for whoever does)? Resolved by the caller. Defaults to false: a
     * caller that does not resolve it cannot open a family channel.
     */
    staffReachesFamily = false,
    /**
     * PD-57 (roadmap §6.2): `b` has blocked `a`, the requester -- a blocked
     * person never opens a direct conversation with the blocker. Resolved by
     * the caller (platform/blocks.ts). Only ever the blocked person themself:
     * the staff covering the family's direct conversation are someone else and
     * are not affected (D-6 exception 4); a manager or the Super Admin cannot
     * be blocked at all.
     */
    blockedByOther = false,
    /**
     * Both sides are staff (owner, 2026-12-08): any conversation-staff member may hold a private conversation with a
     * colleague from their own account, a substitute included -- it does not depend on a handover. Resolved by the
     * caller; defaults to false, so a caller that does not say keeps staff-to-staff closed (STAFF_STAFF_DISABLED).
     */
    staffDirectOpen = false,
  ): Decision {
    // Tenant first (RT-030). A direct conversation is filed under its two
    // participants' organization, so they must share one -- and an actor in
    // another organization is answered exactly as an unknown one, before any
    // other property of theirs (activity, role) can be read off the refusal.
    // SYSTEM has no organization and therefore never opens a direct channel.
    if (!a.organizationId || a.organizationId !== b.organizationId) {
      return deny(CommErrorCode.UNKNOWN_ACTOR, 'unknown actor');
    }
    if (!a.isActive || !b.isActive) {
      return deny(CommErrorCode.ACTOR_INACTIVE, 'one of the participants is inactive');
    }
    if (a.actorId === b.actorId) {
      return deny(CommErrorCode.INVALID_PARTICIPANTS, 'cannot open a conversation with yourself');
    }

    const kinds = [a.kind, b.kind].sort().join('+');

    // BR-1, restored by PD-7. Never a direct teacher<->parent channel; the
    // Student Group is the only place they speak.
    if (kinds === 'contact+teacher') {
      return deny(
        CommErrorCode.BR1_TEACHER_PARENT_DIRECT,
        'BR-1: a teacher and a parent communicate only inside the Student Group, never directly',
      );
    }
    if (kinds === 'contact+contact') {
      return deny(CommErrorCode.INVALID_PARTICIPANTS, 'two family contacts cannot open a channel');
    }
    if (kinds === 'teacher+teacher') {
      return deny(
        CommErrorCode.TEACHER_TEACHER_DISABLED,
        'teacher-to-teacher direct messaging is disabled',
      );
    }
    if (kinds === 'staff+staff' && staffDirectOpen) {
      // Both sides must still be staff who take part in conversations; BR-3 family charge is not in play (no family).
      if (!isConversationStaff(a) || !isConversationStaff(b)) {
        return deny(CommErrorCode.ROLE_CANNOT_MESSAGE_FAMILY, 'this role may not take part in conversations');
      }
      return blockedByOther
        ? deny(CommErrorCode.DIRECT_BLOCKED, 'this person is not available for a direct conversation')
        : allow();
    }
    if (kinds === 'staff+staff') {
      return deny(
        CommErrorCode.STAFF_STAFF_DISABLED,
        'staff-to-staff direct messaging is not part of MVP; use internal notes',
      );
    }

    // Allowed: contact <-> staff, teacher <-> staff. The staff side must take
    // part in conversations: finance / technical / academic staff never do.
    const staff = a.kind === ActorKind.STAFF ? a : b.kind === ActorKind.STAFF ? b : null;
    if (!staff) {
      return deny(CommErrorCode.INVALID_PARTICIPANTS, 'a direct conversation requires a staff participant');
    }
    if (!isConversationStaff(staff)) {
      return deny(
        CommErrorCode.ROLE_CANNOT_MESSAGE_FAMILY,
        `role ${staff.staffRole} may never take part in family communication`,
      );
    }
    // PD-8 / BR-3: a family is reached by the staff in charge of it -- the
    // supervisor of one of its children, their active backup, their department
    // manager, or the super admin. Never an open directory, in either direction.
    if (kinds === 'contact+staff' && !staffReachesFamily) {
      return deny(CommErrorCode.STAFF_OUT_OF_SCOPE, 'this family is outside the staff member\'s charge');
    }
    if (blockedByOther) {
      return deny(CommErrorCode.DIRECT_BLOCKED, 'this person is not available for a direct conversation');
    }
    return allow();
  }

  // ------------------------------------------------------------------
  // Reading
  // ------------------------------------------------------------------

  /**
   * May this actor read the conversation?
   *
   * A teacher or a parent must be a live member.
   *
   * STAFF SCOPE (PD-8, 2026-10-15). A staff member reads a conversation only on
   * a BASIS chat.staff_conversation_access() returns (see platform/staff-scope):
   * responsible supervisor of the group's learners, a live member who still
   * reaches the family, an active backup of either, their department manager,
   * or the super admin. That arrives here as `staffInScope`, a RESOLVED FACT --
   * the same shape as every other fact this class decides on. It defaults to
   * FALSE, so a call site that forgets to resolve it narrows, never widens.
   *
   * Neither a manager role nor a membership row grants staff access on its own
   * any more: a manager reads their department, and a supervisor whose children
   * were reassigned loses the families' conversations even though the
   * membership rows remain.
   *
   * Another organization's conversation reads as not found, for every staff
   * role, before anything else about it is revealed.
   */
  canRead(actor: Actor, conv: Conv, membership: Member | null, staffInScope = false): Decision {
    if (!actor.isActive) return deny(CommErrorCode.ACTOR_INACTIVE, 'actor is inactive');
    if (actor.kind === ActorKind.SYSTEM) return allow();

    const isLiveMember = !!membership && membership.leftAt === null;

    if (actor.kind === ActorKind.STAFF) {
      if (!isConversationStaff(actor)) {
        return deny(
          CommErrorCode.ROLE_CANNOT_MESSAGE_FAMILY,
          `role ${actor.staffRole} may not access conversations`,
        );
      }
      if (!actor.organizationId || conv.organizationId !== actor.organizationId) {
        return deny(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found');
      }
      if (staffInScope) return allow();
      return deny(
        CommErrorCode.STAFF_OUT_OF_SCOPE,
        'this conversation belongs to a family outside your charge',
      );
    }

    if (!isLiveMember) {
      return deny(CommErrorCode.NOT_CONVERSATION_MEMBER, 'actor is not a member of this conversation');
    }
    return allow();
  }

  /**
   * The basis on which a staff actor may access this conversation, or null.
   * The one place the API asks chat.staff_conversation_access(). Never for a
   * non-staff, inactive or tenant-less actor.
   */
  async staffAccess(
    actor: Actor,
    conv: Pick<Conv, 'id' | 'organizationId'>,
    now: Date,
  ): Promise<StaffAccessBasis | null> {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) return null;
    if (!isConversationStaff(actor) || conv.organizationId !== actor.organizationId) return null;
    return this.scope.conversationAccess(actor.actorId, conv.id, now);
  }

  /**
   * The staff-scope fact for canRead. Kept under its old name and shape so the
   * call sites that resolve it did not have to move; the family owner argument
   * is no longer an input (PD-8).
   */
  async staffInScope(
    actor: Actor,
    conv: Pick<Conv, 'id' | 'organizationId'>,
    _familyOwnerId: string | null,
    now: Date,
  ): Promise<boolean> {
    return (await this.staffAccess(actor, conv, now)) !== null;
  }

  /** PD-8: how `staff` may act for `principal` ('self' | 'backup' | 'manager'), or null. */
  async actsFor(staff: Actor, principalId: string, now: Date): Promise<ActsFor> {
    if (staff.kind !== ActorKind.STAFF || !staff.isActive) return null;
    return this.scope.actsFor(staff.actorId, principalId, now);
  }

  /**
   * PD-8: does this staff actor reach the family (supervise one of its
   * children, or act for whoever does)? The input canOpenDirect decides a
   * Parent <-> staff channel on.
   */
  async reachesFamily(staff: Actor, familyId: string, now: Date): Promise<boolean> {
    if (staff.kind !== ActorKind.STAFF || !staff.isActive || !isConversationStaff(staff)) return false;
    return (await this.scope.familyReach(staff.actorId, familyId, now)) !== null;
  }

  /** `reachesFamily` for many (staffId, familyId) pairs; keyed `${staffId}:${familyId}`. */
  async reachesFamilyMany(
    pairs: ReadonlyArray<{ staffId: string; familyId: string }>,
    now: Date,
  ): Promise<Set<string>> {
    const reach = await this.scope.familyReachMany(pairs, now);
    return new Set([...reach.entries()].filter(([, v]) => v !== null).map(([k]) => k));
  }

  /**
   * The conversation ids a staff actor may access, for list queries. Computed
   * by the same SQL function as `staffAccess`, so a list can never be wider
   * than the per-conversation check.
   */
  async visibleConversationIds(actor: Actor, now: Date): Promise<string[]> {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) return [];
    if (!isConversationStaff(actor)) return [];
    return this.scope.visibleConversationIds(actor.actorId, now);
  }

  /** PD-8: the supervisor responsible for a group (who decides its held messages), or null. */
  responsibleSupervisor(conversationId: string): Promise<string | null> {
    return this.scope.responsibleSupervisor(conversationId);
  }

  /**
   * Group package lock (owner, 2026-12-20): a PARENT'S view of a group whose package ended shows no history -- no messages, pins,
   * search hits, previews or media -- only the renewal notice the conversation carries. Staff and the teacher read as before.
   */
  async historyHiddenFrom(actor: Actor, conversationId: string): Promise<boolean> {
    if (actor.kind !== ActorKind.CONTACT || !this.packageLocks.packageEnforced) return false;
    return this.packageLocks.packageClosedIn(conversationId);
  }

  /** The ids among `conversationIds` whose history is hidden from this actor (see historyHiddenFrom). */
  async hiddenHistoryOf(actor: Actor, conversationIds: readonly string[]): Promise<Set<string>> {
    const out = new Set<string>();
    if (actor.kind !== ActorKind.CONTACT || !this.packageLocks.packageEnforced) return out;
    for (const id of conversationIds) if (await this.packageLocks.packageClosedIn(id)) out.add(id);
    return out;
  }

  /** Internal notes are invisible to contacts and to teachers. */
  canReadInternal(actor: Actor): boolean {
    // JC-006 (re-applied, see JC-011): a deactivated or offboarded actor loses
    // access on EVERY path, not only the one that happens to check first. Each
    // public method of this service must be independently safe to call.
    if (!actor.isActive) return false;
    return isConversationStaff(actor);
  }

  // ------------------------------------------------------------------
  // Sending
  // ------------------------------------------------------------------

  async canSend(
    actor: Actor,
    conv: Conv,
    membership: Member | null,
    intent: SendIntent,
    now: Date,
    /** chat.family.owner_id. Supplied by the caller; owner/coverage is derived
     *  from it and from on_duty(), never taken from the request. */
    familyOwnerId: string | null = null,
    /** actor_kind of every live member. Supplied by the caller for the BR-1
     *  participant-set check; the database trigger is the final backstop. */
    participantKinds: string[] = [],
    /** Live membership with roles and resolved activity, for the C-4
     *  admin-presence check. When empty the check cannot run and says so. */
    liveMembers: LiveMember[] = [],
  ): Promise<Decision> {
    if (await this.staffGroupHidden(actor, conv)) return deny(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found');
    const basis = await this.staffAccess(actor, conv, now);
    const readable = this.canRead(actor, conv, membership, basis !== null);
    if (!readable.allowed) return readable;

    if (conv.archivedAt) {
      return deny(CommErrorCode.CONVERSATION_ARCHIVED, 'conversation is archived');
    }

    if (actor.kind === ActorKind.SYSTEM) return allow(null, Moderation.PUBLISHED);

    // --- family contact (parent) ---
    if (actor.kind === ActorKind.CONTACT) {
      if (intent.visibility === Visibility.INTERNAL) {
        return deny(CommErrorCode.CONTACT_CANNOT_WRITE_INTERNAL, 'contacts cannot write internal notes');
      }
      if (!actor.canMessage) {
        return deny(CommErrorCode.CONTACT_CANNOT_MESSAGE, 'contact lacks the can_message capability');
      }
      if (membership?.isSilent) {
        return deny(CommErrorCode.MEMBER_IS_SILENT, 'this member is present but may not post');
      }
      // BR-1 (PD-7). The parent's side of a direct teacher<->parent channel. A
      // conversation created under PD-6 still exists, so this is checked on
      // every send and not only at creation.
      const direct = this.refuseDirectTeacherParent(actor, conv, participantKinds);
      if (direct) return direct;
      const presence = this.requireAdminPresence(conv, liveMembers, participantKinds);
      if (presence) return presence;
      // PD-30 amendment (owner, 2026-11-06): no payment lock on the chat. A
      // child locked for payment pauses only new lesson bookings
      // (LessonService.assertMayBook); the group stays writable and callable.
      // PD-63 stage 4 (owner, 2026-12-10): the ONE exception is a package with no lessons left -- the parent reads
      // everything and cannot post until it is renewed. Only with SUBSCRIPTION_LOCK_ENFORCED on; teachers and staff
      // are untouched. canCall asks canSend, so the parent's calls into a closed group stop with it.
      if (
        this.packageLocks.packageEnforced &&
        (conv.type === ConversationType.FAMILY_GROUP || conv.type === ConversationType.STUDENT_GROUP) &&
        (await this.packageLocks.packageClosedIn(conv.id))
      ) {
        return deny(CommErrorCode.PACKAGE_CLOSED, 'this package has no lessons left; renew it to write in the group again');
      }
      return allow(null, Moderation.PUBLISHED); // PD-14: never held for approval
    }

    // --- teacher ---
    if (actor.kind === ActorKind.TEACHER) {
      if (intent.visibility === Visibility.INTERNAL) {
        return deny(CommErrorCode.TEACHER_CANNOT_WRITE_INTERNAL, 'teachers cannot write internal notes');
      }
      // BR-1 (PD-7). A teacher may speak in a group and in a 1:1 whose other
      // side is Jawwid staff -- never in a 1:1 with a parent. The check is on
      // the participant set, not on the conversation type: Teacher <-> Admin is
      // a permitted 1:1 and must not be caught here.
      const direct = this.refuseDirectTeacherParent(actor, conv, participantKinds);
      if (direct) return direct;
      if (membership?.isSilent) {
        return deny(CommErrorCode.MEMBER_IS_SILENT, 'this member is present but may not post');
      }
      const presence = this.requireAdminPresence(conv, liveMembers, participantKinds);
      if (presence) return presence;
      // Group package lock (owner, 2026-12-20): the teacher cannot write in a group whose package ended either. Staff can.
      if (
        this.packageLocks.packageEnforced &&
        (conv.type === ConversationType.FAMILY_GROUP || conv.type === ConversationType.STUDENT_GROUP) &&
        (await this.packageLocks.packageClosedIn(conv.id))
      ) {
        return deny(CommErrorCode.PACKAGE_CLOSED, 'this package has ended; the group is locked until it is renewed');
      }
      return allow(null, Moderation.PUBLISHED); // PD-14: never held for approval (no payment lock: see above)
    }

    // --- staff ---
    // canRead above admitted the actor on a scope basis (PD-8); what follows
    // decides only the SHAPE of the send and its recorded capacity, which is
    // derived from that basis and never taken from the client.
    // An internal note is staff-to-staff and needs no further rule -- EXCEPT in a private conversation between two
    // STAFF (a direct with no family): the party rule below applies to any message there, so an observer who may read
    // it (a manager, the super admin) cannot write into it as an "internal note". (In a parent's direct an internal
    // note is staff-only and never reaches the parent: unchanged.)
    if (intent.visibility === Visibility.INTERNAL && !(conv.type === ConversationType.DIRECT && conv.familyId === null)) {
      return allow(this.modeFor(basis), Moderation.PUBLISHED);
    }

    // DEF-001. A DIRECT staff conversation that is not family-scoped: the
    // Teacher <-> Admin channel (decision C-2, "never family-scoped").
    //
    // MEMBERSHIP IS THE AUTHORITY HERE, and it has to be stated explicitly:
    // `canRead` above admits a department manager or an active backup to READ
    // a supervisor's teacher channel, but neither is a party to it. Without
    // this check such a non-member could SEND into a 1:1 between two other
    // people. This reads nothing the caller sent: `membership` is the server's
    // own chat.conversation_member row.
    // A party to a direct conversation is a live member, or (healing a missing member row) listed among its live
    // members. The authority is the server's own rows, never the request.
    const party =
      (membership !== null && membership.leftAt === null) || liveMembers.some((m) => m.actorId === actor.actorId);
    if (conv.type === ConversationType.DIRECT && conv.familyId === null) {
      if (party) {
        return allow(OnBehalfMode.OWNER, Moderation.PUBLISHED);
      }
      // Owner, 2026-12-21: a department manager and the super admin are NEVER read-only. In a private chat that is not
      // theirs (staff <-> staff, teacher <-> staff) they write under their own name, recorded as a step-in (assist, or
      // escalation when they ask), exactly as in a group. This lifts the old "members alone" rule (DEC-20/DEC-25) for
      // these two roles only; a substitute or backup keeps the DEC-25 rule below.
      if (basis === StaffAccessBasis.MANAGER || basis === StaffAccessBasis.SUPER_ADMIN) {
        return allow(this.modeFor(basis, intent.requestedMode), Moderation.PUBLISHED);
      }
      // DEC-25 (owner, 2026-12-10): the one exception to "members only" is a supervisor's private chat with a TEACHER
      // while a shift handover or a live supervisor cover of that supervisor is live -- the substitute answers the
      // teacher in her place, and loses the chat the moment the handover or cover ends (the basis is read live from
      // the database). Staff-to-staff private chats have no such exception.
      // She answers the teacher; an internal note (invisible to the teacher) is not part of that.
      // Owner, 2026-12-22: the cover answers in EVERY private chat of the person she covers -- a teacher's, and another
      // staff member's too (shown under the primary's name).
      if (
        intent.visibility !== Visibility.INTERNAL &&
        (basis === StaffAccessBasis.HANDOVER || basis === StaffAccessBasis.BACKUP)
      ) {
        return allow(this.modeFor(basis), Moderation.PUBLISHED);
      }
      return deny(
        CommErrorCode.NOT_CONVERSATION_MEMBER,
        'a direct staff conversation is answerable only by its members',
      );
    }

    // A parent-facing private chat (a supervisor's direct with a parent) may be written by whoever works it AND, since
    // owner decision 2026-12-08, by the oversight roles: a department manager and the super admin speak into it under
    // their own name or -- by choice, per message (speakAs) -- the supervisor's, exactly as in the group. That is the
    // private chat they write in under the supervisor's name option. A staff-to-staff or teacher-to-staff direct (no
    // family) was settled above: its members write in it, and so, since 2026-12-21, do a manager and the super admin
    // (never read-only); nobody else does.

    // JC-005 - FAIL CLOSED. A client-supplied mode never grants anything and
    // never chooses an attribution the facts do not support: only a manager or
    // the super admin -- who are stepping in by definition -- may record a
    // message as an escalation. Anyone else asking for ASSIST/ESCALATION is
    // refused by name rather than silently re-attributed.
    const steppingIn = basis === StaffAccessBasis.MANAGER || basis === StaffAccessBasis.SUPER_ADMIN;
    if (intent.requestedMode === OnBehalfMode.ASSIST && !steppingIn) {
      return deny(
        CommErrorCode.ASSIST_NOT_PERMITTED,
        'assist requires a server-evaluated grant; a client-supplied mode never grants access',
      );
    }
    if (intent.requestedMode === OnBehalfMode.ESCALATION && !steppingIn) {
      return deny(
        CommErrorCode.ESCALATION_NOT_PERMITTED,
        'escalation requires a server-evaluated grant; a client-supplied mode never grants access',
      );
    }

    return allow(this.modeFor(basis, intent.requestedMode), Moderation.PUBLISHED);
  }

  /**
   * What the client is told about a conversation it reads: may THIS staff viewer write in it? The same facts canSend
   * uses for the shape of the conversation -- access (PD-8), archived, and the private-chat rule: a direct with no family
   * (staff-to-staff, teacher-to-staff) is answerable only by its two members. It never replaces canSend (the server
   * still decides every send); it only keeps the screen from hiding or offering a composer the server would refuse.
   */
  async staffMayWrite(
    actor: Actor,
    conv: Conv,
    isParty: boolean,
    now: Date,
    /** actor_kind of every live member (DEC-25: a teacher chat is open to a substitute holding a handover or cover). */
    participantKinds: readonly string[] = [],
  ): Promise<boolean> {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || conv.archivedAt) return false;
    if (conv.type === ConversationType.DIRECT && conv.familyId === null) {
      if (isParty) return true;
      const held = await this.staffAccess(actor, conv, now);
      // Owner, 2026-12-21: a manager and the super admin are never read-only (see canSend).
      if (held === StaffAccessBasis.MANAGER || held === StaffAccessBasis.SUPER_ADMIN) return true;
      // Owner, 2026-12-22: a cover answers every private chat of the person she covers, not only a teacher's.
      return held === StaffAccessBasis.HANDOVER || held === StaffAccessBasis.BACKUP;
    }
    const basis = await this.staffAccess(actor, conv, now);
    return basis !== null || isParty;
  }

  /**
   * BR-1, restored by PD-7 (2026-10-14). A DIRECT conversation that pairs a
   * teacher with a family contact accepts nothing -- no message, no call.
   *
   * Evaluated on the participant SET, never on the conversation type alone:
   * Teacher <-> Admin and Parent <-> Admin are direct conversations too and
   * must not be caught here.
   *
   * One method called from three places -- the contact branch of canSend, the
   * teacher branch of canSend, and canCall -- so messaging and calling cannot
   * disagree about who may speak to whom. Both sides are checked: a channel
   * opened under PD-6 must be closed for the parent exactly as for the teacher.
   *
   * Returns a denial, or null when the rule does not apply.
   */
  private refuseDirectTeacherParent(
    actor: Actor,
    conv: Conv,
    participantKinds: string[],
  ): Decision | null {
    if (conv.type !== ConversationType.DIRECT) return null;

    // The actor's own kind is included: a caller that supplies an incomplete
    // member list must not thereby escape the check.
    const kinds = new Set([...participantKinds, actor.kind]);
    if (!kinds.has(ActorKind.TEACHER) || !kinds.has(ActorKind.CONTACT)) return null;

    return deny(
      CommErrorCode.BR1_TEACHER_PARENT_DIRECT,
      'BR-1: a teacher and a parent communicate only inside the Student Group, never directly',
    );
  }

  /**
   * BR-1 required admin presence, evaluated at operation time (product decision
   * C-4, 2026-09-06).
   *
   * PRD BR-1: "Teachers and parents communicate only inside the official
   * Student Group, WHERE THE ASSIGNED ADMIN/SUPERVISOR IS A MEMBER." A group
   * that pairs a teacher with a family contact and has no live Jawwid admin in
   * it is a private teacher<->parent channel wearing a group's name, so the
   * prohibited interaction is refused -- for the teacher and the parent. Staff
   * are not the prohibited interaction and are deliberately still allowed, so
   * an admin can always rejoin and repair the group.
   *
   * The database backstop (chat.assert_conversation_br1) constrains the
   * COMMITTED membership state. This is the other half: a membership row
   * survives deactivation, so an offboarded admin still satisfies the row-level
   * rule while satisfying nothing operationally. Both checks are required, and
   * neither replaces the other.
   *
   * Returns a denial, or null when the rule does not apply.
   */
  private requireAdminPresence(
    conv: Conv,
    liveMembers: LiveMember[],
    participantKinds: string[],
  ): Decision | null {
    if (!GROUP_CONVERSATION_TYPES.has(conv.type)) return null;

    const kinds = liveMembers.length > 0 ? liveMembers.map((m) => m.actorKind) : participantKinds;
    const pairsTeacherAndParent =
      kinds.includes(ActorKind.TEACHER) && kinds.includes(ActorKind.CONTACT);
    if (!pairsTeacherAndParent) return null;

    if (liveMembers.length === 0) {
      // Fail closed. A caller that cannot say who is present cannot be told the
      // interaction is safe.
      return deny(
        CommErrorCode.BR1_ADMIN_PRESENCE_REQUIRED,
        'BR-1: admin presence could not be established for this group',
      );
    }

    const adminPresent = liveMembers.some(
      (m) =>
        m.actorKind === ActorKind.STAFF &&
        m.memberRole === MemberRole.ADMIN &&
        m.isActive !== false,
    );
    if (!adminPresent) {
      return deny(
        CommErrorCode.BR1_ADMIN_PRESENCE_REQUIRED,
        'BR-1: a teacher and a parent may communicate only with a live Jawwid admin present',
      );
    }
    return null;
  }

  /**
   * PD-14 (2026-10-20): whose sent messages may this staff member edit or
   * delete for everyone, after the fact? Nothing is held for approval any more;
   * moderation happens AFTER sending, by whoever is in charge of the
   * conversation on a PD-8 basis.
   *
   *   teachers and parents   any staff basis: the children's supervisor, their
   *                          active backup or department manager, the super
   *                          admin, or the staff party of a 1:1
   *   other staff            the department manager or the super admin only, so
   *                          a supervisor never rewrites a colleague
   *   system                 never: system messages and cards are records
   *   (a seat, PD-35)        nobody's: 'seated' is presence, not charge
   *
   * An actor's OWN message is not moderation; the author rules (window) apply.
   * `basis` is chat.staff_conversation_access for this conversation, now.
   */
  moderatableAuthorKinds(actor: Actor, basis: StaffAccessBasis | null): string[] {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !isConversationStaff(actor) || basis === null) return [];
    // PD-35: a seat is presence by choice, never charge of the conversation.
    if (basis === StaffAccessBasis.SEATED || basis === StaffAccessBasis.HANDOVER) return [];
    if (basis === StaffAccessBasis.MANAGER || basis === StaffAccessBasis.SUPER_ADMIN) {
      return [ActorKind.TEACHER, ActorKind.CONTACT, ActorKind.STAFF];
    }
    return [ActorKind.TEACHER, ActorKind.CONTACT];
  }

  /**
   * on_behalf_mode is DERIVED from the scope basis, never accepted from the
   * client (PD-8):
   *
   *   owner      the responsible supervisor, or the staff party of a 1:1
   *   coverage   acting for them through an active backup link
   *   escalation a manager / the super admin who asked to record it as such
   *   assist     a manager / the super admin stepping in otherwise (audited)
   */
  private modeFor(basis: StaffAccessBasis | null, requested?: string): string {
    switch (basis) {
      case StaffAccessBasis.RESPONSIBLE:
      case StaffAccessBasis.MEMBER:
      // PD-35: a seated person speaks as themselves, a party to the chat.
      case StaffAccessBasis.SEATED:
      // A substitute holding a handover writes as herself (in a group the server then shows her as the primary).
      case StaffAccessBasis.HANDOVER:
        return OnBehalfMode.OWNER;
      case StaffAccessBasis.BACKUP:
        return OnBehalfMode.COVERAGE;
      default:
        return requested === OnBehalfMode.ESCALATION ? OnBehalfMode.ESCALATION : OnBehalfMode.ASSIST;
    }
  }

  // ------------------------------------------------------------------
  // Membership, approval, calling
  // ------------------------------------------------------------------

  /**
   * Teachers and parents can never change a group's membership. Managers can;
   * so can the family's admins. The client is never the source of truth.
   *
   * This is the gate, asked before the conversation is loaded. Which
   * conversation, and which member, are `canManageMembershipIn` and
   * `canAddMember` -- passing the gate grants neither.
   */
  canManageMembership(actor: Actor): Decision {
    if (!actor.isActive) return deny(CommErrorCode.ACTOR_INACTIVE, 'actor is inactive');
    if (!isConversationStaff(actor)) {
      return deny(CommErrorCode.CANNOT_MANAGE_MEMBERSHIP, 'only Jawwid admins may change membership');
    }
    if (!actor.organizationId) {
      return deny(CommErrorCode.CANNOT_MANAGE_MEMBERSHIP, 'an actor with no organization cannot change membership');
    }
    return allow();
  }

  /**
   * May this actor change the membership of THIS conversation?
   *
   * PD-8: whoever is in charge of it -- the responsible supervisor of a group's
   * learners, their active backup, their department manager, the super admin.
   * A conversation that is neither a group nor a direct one (class group,
   * official) only through live ADMIN membership of it.
   *
   * A `direct` conversation's membership is never changed by anyone: its
   * identity IS its two members (`direct_key`), so removing one and adding
   * another would not edit a conversation, it would hijack one.
   *
   * Another organization's conversation reads as NOT FOUND.
   */
  canManageMembershipIn(
    actor: Actor,
    conv: {
      type: string;
      organizationId: string;
      /** The actor's resolved scope basis on this conversation (PD-8), or null. */
      actorBasis: StaffAccessBasis | null;
      /** The actor's own live member_role in this conversation, or null. */
      actorMemberRole: string | null;
      /** Staff groups: the actor is a live member who is a group admin. */
      actorIsGroupAdmin?: boolean;
      /** PD-93: Operations or Sales staff (who manage lesson groups), resolved by the caller. A group chat only. */
      lessonGroupManager?: boolean;
    },
  ): Decision {
    const gate = this.canManageMembership(actor);
    if (!gate.allowed) return gate;
    if (conv.organizationId !== actor.organizationId) {
      return deny(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found');
    }
    // Staff groups: the group's own admins and the super admin; supervisor, backup and manager scope means nothing here.
    if (conv.type === ConversationType.STAFF_GROUP) {
      if (conv.actorBasis === StaffAccessBasis.SUPER_ADMIN || conv.actorIsGroupAdmin === true) return allow();
      return deny(CommErrorCode.CANNOT_MANAGE_MEMBERSHIP, "only the group's admins or the super admin may change this group");
    }
    if (conv.type === ConversationType.DIRECT) {
      return deny(
        CommErrorCode.CANNOT_MANAGE_MEMBERSHIP,
        'a direct conversation is defined by its two members; its membership never changes',
      );
    }
    // PD-35 B6: a department room's members are its department -- the room sync
    // (DepartmentRoomService) is their only writer, so no one ejects a peer here.
    if (conv.type === ConversationType.DEPARTMENT_ROOM) {
      return deny(
        CommErrorCode.CANNOT_MANAGE_MEMBERSHIP,
        "a department room's members are its department; change the department instead",
      );
    }
    // PD-93: a lesson group's chat follows its group (LessonGroupChatService.sync); Operations and Sales, who manage
    // lesson groups, may also change who is in it, beside the group's supervisor, backup, manager and the super admin.
    if (conv.type === ConversationType.CLASS_GROUP && conv.lessonGroupManager === true) return allow();
    switch (conv.actorBasis) {
      case StaffAccessBasis.RESPONSIBLE:
      case StaffAccessBasis.BACKUP:
      case StaffAccessBasis.MANAGER:
      case StaffAccessBasis.SUPER_ADMIN:
        return allow();
      case StaffAccessBasis.MEMBER:
        if (conv.actorMemberRole === MemberRole.ADMIN) return allow();
        break;
      default:
        break;
    }
    return deny(
      CommErrorCode.CANNOT_MANAGE_MEMBERSHIP,
      "only the children's supervisor, their backup or manager, or the super admin may change this conversation's membership",
    );
  }

  /**
   * May this candidate be ADDED to this conversation in this role?
   *
   * Every fact is read from the candidate's own row by the caller; nothing the
   * client sent is trusted beyond which row to look up and which role is asked
   * for. An unknown candidate and one in another organization get the same
   * answer, so this cannot be used to probe for ids across a tenant boundary.
   *
   * The roles each kind may hold mirror how membership is built
   * (`ensureStudentGroup` / `syncStudentGroup`): a contact is a parent, a
   * teacher is a teacher, staff are admin or observer. A contact belongs only
   * in their own family's conversations; a teacher only in the Student Group of
   * a learner they teach (PD-1: membership "exactly as built"). Class groups and
   * official conversations have no product rules for contacts or teachers yet
   * (Phase 2), so those adds are refused rather than guessed.
   */
  canAddMember(
    conv: {
      type: string;
      organizationId: string;
      familyId: string | null;
      learnerTeacherId: string | null;
      /** PD-8: teachers of a family group's learners (chat.conversation_learner). */
      anchorTeacherIds?: readonly string[];
    },
    requestedRole: string,
    candidate:
      | { kind: 'contact'; organizationId: string; isActive: boolean; familyId: string; canMessage: boolean }
      | { kind: 'teacher'; actorId: string; organizationId: string; isActive: boolean; leftAt: Date | null }
      | {
          kind: 'staff';
          organizationId: string;
          isActive: boolean;
          leftAt: Date | null;
          staffRole: string;
          /** PD-8: the candidate's own scope basis on this conversation. */
          access: StaffAccessBasis | null;
        }
      | null,
  ): Decision {
    const ineligible = (reason: string) => deny(CommErrorCode.INVALID_PARTICIPANTS, reason);
    if (!candidate || candidate.organizationId !== conv.organizationId) {
      return ineligible('no such member can join this conversation');
    }
    // Staff groups: active staff and active teachers of the organization, never a family contact.
    if (conv.type === ConversationType.STAFF_GROUP) {
      switch (candidate.kind) {
        case 'contact':
          return ineligible('a staff group never admits a family contact');
        case 'teacher':
          if (requestedRole !== MemberRole.TEACHER) return ineligible('a teacher joins as teacher');
          if (!candidate.isActive || candidate.leftAt !== null) return ineligible('this teacher is not active');
          return allow();
        case 'staff':
          if (requestedRole !== MemberRole.ADMIN) return ineligible('staff join a staff group as admin');
          if (!candidate.isActive || candidate.leftAt !== null) return ineligible('this staff member is not active');
          if (!CONVERSATION_STAFF_ROLES.has(candidate.staffRole)) return ineligible('this staff role does not take part in conversations');
          return allow();
      }
    }
    // PD-93: a lesson group's chat holds its teacher and the parents of its students; the group decides, not a hand.
    if (conv.type === ConversationType.CLASS_GROUP && candidate.kind !== 'staff') {
      return ineligible("a group chat's teacher and parents follow its lesson group; change the group instead");
    }
    switch (candidate.kind) {
      case 'contact':
        if (requestedRole !== MemberRole.PARENT) return ineligible('a family contact joins as parent');
        if (!candidate.isActive || !candidate.canMessage) return ineligible('this contact may not communicate');
        if (conv.familyId === null || candidate.familyId !== conv.familyId) {
          return ineligible("a contact joins only their own family's conversations");
        }
        return allow();
      case 'teacher':
        if (requestedRole !== MemberRole.TEACHER) return ineligible('a teacher joins as teacher');
        if (!candidate.isActive || candidate.leftAt !== null) return ineligible('this teacher is not active');
        if (conv.type === ConversationType.FAMILY_GROUP) {
          if (!(conv.anchorTeacherIds ?? []).includes(candidate.actorId)) {
            return ineligible('a teacher joins a family group only if they teach one of its children');
          }
          return allow();
        }
        if (conv.type !== ConversationType.STUDENT_GROUP || conv.learnerTeacherId !== candidate.actorId) {
          return ineligible("a teacher joins only the Student Group of a learner they teach");
        }
        return allow();
      case 'staff':
        if (requestedRole !== MemberRole.ADMIN && requestedRole !== MemberRole.OBSERVER) {
          return ineligible('staff join as admin or observer');
        }
        if (!candidate.isActive || candidate.leftAt !== null) return ineligible('this staff member is not active');
        if (!CONVERSATION_STAFF_ROLES.has(candidate.staffRole)) {
          return ineligible('this staff role does not take part in family communication');
        }
        // PD-8: a staff member joins only a conversation they are already in
        // charge of. Adding another supervisor would hand them a family that
        // is not theirs -- exactly what the scope exists to prevent.
        //
        // The one exception (owner, 2026-12-20): whoever manages a student or family group's members may bring ANY
        // conversation-capable staff member in to handle a problem. The person then holds an 'added' seat (visible line,
        // leaves by themselves); the caller has already passed canManageMembershipIn.
        if (candidate.access === null && conv.type !== ConversationType.STUDENT_GROUP && conv.type !== ConversationType.FAMILY_GROUP) {
          return ineligible('this staff member is not in charge of this conversation');
        }
        return allow();
    }
  }

  /**
   * May this actor write into a record of this organization? (RT-030)
   *
   * Every write that is attributed to a conversation's organization must first
   * establish that the actor belongs to it; otherwise correcting the attribution
   * would turn a write the database used to refuse (default tenant vs the
   * conversation's) into one it accepts. SYSTEM belongs to no organization and
   * acts for all of them; nothing reachable over HTTP is SYSTEM.
   */
  canActInOrganization(actor: Actor, organizationId: string): Decision {
    if (actor.kind === ActorKind.SYSTEM) return allow();
    if (!actor.organizationId || actor.organizationId !== organizationId) {
      return deny(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found');
    }
    return allow();
  }

  /**
   * May this actor provision (create or re-sync) a Student Group at all?
   *
   * Asked BEFORE the learner is looked up, so a refused caller learns nothing
   * about whether the learner id exists: a real id and a random one get the
   * same answer. A Student Group is provisioning, not communication -- its
   * membership is derived from the academy's own relationships -- so a parent
   * or a teacher is its subject and never its author.
   *
   * SYSTEM is allowed because Core ingestion and the fixtures that stand in for
   * it provision with no person behind the call. HTTP cannot reach that branch:
   * every route resolves its actor from a verified bearer token.
   */
  canProvisionStudentGroup(actor: Actor): Decision {
    if (!actor.isActive) return deny(CommErrorCode.ACTOR_INACTIVE, 'actor is inactive');
    if (actor.kind === ActorKind.SYSTEM) return allow();
    if (!isConversationStaff(actor)) {
      return deny(
        CommErrorCode.CANNOT_PROVISION_STUDENT_GROUP,
        'a Student Group is provisioned by Jawwid staff, never by a family member or a teacher',
      );
    }
    // A staff actor with no tenant cannot be scoped. Every real actor carries
    // one, so this refuses a state the identity layer does not produce -- but
    // the alternative is a comparison that silently passes on undefined.
    if (!actor.organizationId) {
      return deny(
        CommErrorCode.CANNOT_PROVISION_STUDENT_GROUP,
        'an actor with no organization cannot provision a Student Group',
      );
    }
    return allow();
  }

  /**
   * May this actor provision a group about THESE learners -- a Student Group
   * (one learner) or a supervisor-created family group (PD-8)?
   *
   * Asked after `canProvisionStudentGroup` has passed and the learners are
   * loaded. The facts are resolved by the caller; this method reads no database.
   *
   * Tenant: a learner in another organization is reported as NOT FOUND, not as
   * forbidden, so a tenant boundary never confirms that an id exists.
   *
   * Scope (PD-8): the learners' supervisor, their active backup, their
   * department manager, or the super admin. A learner nobody supervises has no
   * group: there would be no admin to satisfy BR-1.
   */
  canProvisionStudentGroupFor(
    actor: Actor,
    target: {
      learnerOrganizationId: string;
      familyOrganizationId: string;
      /** chat.learner_supervision.supervisor_id, or null when unassigned. */
      supervisorId: string | null;
      /** How the actor acts for that supervisor (chat.staff_acts_for), or null. */
      actorActsFor: ActsFor;
    },
  ): Decision {
    const gate = this.canProvisionStudentGroup(actor);
    if (!gate.allowed) return gate;

    if (
      actor.kind !== ActorKind.SYSTEM &&
      (target.learnerOrganizationId !== actor.organizationId ||
        target.familyOrganizationId !== actor.organizationId)
    ) {
      return deny(CommErrorCode.CONVERSATION_NOT_FOUND, 'learner not found');
    }
    if (target.supervisorId === null) {
      return deny(
        CommErrorCode.LEARNER_UNSUPERVISED,
        'this learner has no supervisor yet; the Operations Manager assigns one first',
      );
    }
    if (actor.kind === ActorKind.SYSTEM || actor.staffRole === StaffRole.SUPER_ADMIN) return allow();
    if (target.actorActsFor !== null) return allow();
    return deny(
      CommErrorCode.CANNOT_PROVISION_STUDENT_GROUP,
      "only the learner's supervisor, their backup or manager, or the super admin may provision its group",
    );
  }

  /**
   * May this actor REVIEW a teacher's professional profile?
   *
   * The same staff set that publishes stories (family-facing staff and the
   * super admin). Deciding what a
   * family may read ABOUT a teacher is the same kind of authority as deciding
   * what a family is told, so it does not get a looser rule of its own.
   *
   * Says nothing about whose profile it is. "A teacher may not review their own"
   * is a separate fact the service checks against the resolved owner, and the
   * database enforces independently -- a role predicate cannot express it,
   * because the reviewer's role is identical either way.
   */
  canReviewTeacherProfile(actor: Actor): Decision {
    if (!actor.isActive) {
      return deny(CommErrorCode.ACTOR_INACTIVE, 'an inactive actor may not review');
    }
    // The super admin reviews too: PD-8 gave it full write, and canPublishStory
    // already admits it for the same family-facing reason.
    if (!isFamilyFacingStaff(actor) && actor.staffRole !== StaffRole.SUPER_ADMIN) {
      return deny(
        CommErrorCode.TEACHER_PROFILE_CANNOT_REVIEW,
        'only Jawwid admins, coverage admins, managers and the super admin may review a teacher profile',
      );
    }
    return allow();
  }

  /**
   * May this actor own a professional profile at all?
   *
   * Only a teacher. Staff and family contacts have no professional profile in
   * this product, and answering "no" here is what stops `/me/...` from quietly
   * creating one for an admin.
   */
  canOwnTeacherProfile(actor: Actor): Decision {
    if (!actor.isActive) {
      return deny(CommErrorCode.ACTOR_INACTIVE, 'an inactive actor may not edit a profile');
    }
    if (actor.kind !== 'teacher') {
      return deny(
        CommErrorCode.TEACHER_PROFILE_NOT_A_TEACHER,
        'only a teacher has a professional profile',
      );
    }
    return allow();
  }

  /**
   * May this actor publish a story?
   *
   * The family-facing staff roles, and only them: `isFamilyFacingStaff` is the
   * same predicate that decides who may message a family, which is the right
   * comparison -- a story is an academy-to-family communication. Department
   * staff (finance, technical, academic) complete tasks and never address
   * families, so they do not publish either. Teachers and contacts cannot: the
   * mobile client cannot even authenticate as a role that could.
   *
   * NECESSARY, NOT SUFFICIENT. This says "you may publish something"; it says
   * nothing about the audience. StoryAudienceResolver independently refuses
   * every clause outside the author's own organization, so this verdict can
   * never widen anybody's reach on its own.
   *
   * Written as an intent method on this service rather than as a permission-key
   * lookup, because this codebase has exactly one authorization model and adding
   * a second (the abandoned Phase 5 lineage's `chat.role_permission`) would mean
   * two places to read before knowing whether an actor may act.
   */
  canPublishStory(actor: Actor): Decision {
    if (!actor.isActive) {
      return deny(CommErrorCode.ACTOR_INACTIVE, 'an inactive actor may not publish');
    }
    // 2026-10-17: the super admin publishes too -- the Admin Portal is its
    // publishing surface, and PD-8 already gave it full write.
    if (!isFamilyFacingStaff(actor) && actor.staffRole !== StaffRole.SUPER_ADMIN) {
      return deny(
        CommErrorCode.STORY_CANNOT_PUBLISH,
        'only Jawwid admins, coverage admins, managers and the super admin may publish a story',
      );
    }
    // A publisher with no tenant cannot be scoped, and an unscoped audience
    // clause is not a narrow one -- `all_families` resolved without an
    // organization filter would mean every contact in the database. Every real
    // actor carries an organization (IdentityService requires the column), so
    // this is refusing a state the identity layer does not produce rather than
    // one anybody reaches. It is here because the alternative is a `where`
    // clause that silently omits a filter, which is the wrong shape for a tenant
    // boundary: it fails open.
    if (!actor.organizationId) {
      return deny(
        CommErrorCode.STORY_CANNOT_PUBLISH,
        'an actor with no organization cannot publish: the audience could not be scoped',
      );
    }
    return allow();
  }

  /**
   * PD-72: may this actor send an announcement (a staff-authored notification to an audience), and with what reach?
   *
   * Two modes (owner 2026-12-14):
   *  - `org`: the super admin, whose reach is the whole organization (unchanged since phase 1).
   *  - `supervisor`: any other active staff member who supervises at least one learner (chat.learner_supervision).
   *    Her reach is her own students' families, nothing else (enforced by the audience resolver, see
   *    supervisor-scope.ts). Not a role check: `supervises` is read from the database by the caller, never from the client.
   * Everyone else -- a backup, a department manager, a teacher, a parent -- is refused (403 ANNOUNCEMENT_FORBIDDEN).
   * Decided here, as an intent method, never as a role string in a controller.
   */
  announcementSendScope(
    actor: Actor,
    supervises: boolean,
    managedDepartmentKind: string | null = null,
  ): { allowed: true; scope: AnnouncementScope } | { allowed: false; code: CommErrorCode; reason: string } {
    if (!actor.isActive) {
      return refuse(CommErrorCode.ACTOR_INACTIVE, 'an inactive actor may not send an announcement');
    }
    if (actor.kind !== ActorKind.STAFF) {
      return refuse(CommErrorCode.ANNOUNCEMENT_FORBIDDEN, 'only the super admin or a supervisor may send an announcement');
    }
    if (!actor.organizationId) {
      return refuse(CommErrorCode.ANNOUNCEMENT_FORBIDDEN, 'an actor with no organization cannot send an announcement');
    }
    if (actor.staffRole === StaffRole.SUPER_ADMIN) return { allowed: true, scope: 'org' };
    // Owner 2026-12-14: the Operations manager sends to all families, the Teachers manager to all teachers. Identified by
    // the stable department kind (chat.department.kind), never by a display name. A manager scope WINS over a supervisor
    // one (no union): a manager is never a department member, so the overlap is not expected anyway.
    if (managedDepartmentKind === 'operations') return { allowed: true, scope: 'operations_manager' };
    if (managedDepartmentKind === 'teachers') return { allowed: true, scope: 'teachers_manager' };
    // Managers of any other department (sales...) do not send; they are refused even if they happen to supervise.
    if (managedDepartmentKind !== null) {
      return refuse(CommErrorCode.ANNOUNCEMENT_FORBIDDEN, 'only the super admin, the Operations or Teachers manager, or a supervisor may send an announcement');
    }
    if (supervises) return { allowed: true, scope: 'supervisor' };
    return refuse(CommErrorCode.ANNOUNCEMENT_FORBIDDEN, 'only the super admin, the Operations or Teachers manager, or a supervisor may send an announcement');
  }

  /** The org-wide check of phase 1 as a Decision: the super admin yes; anyone else only when `supervises`. */
  canSendAnnouncement(actor: Actor, supervises = false, managedDepartmentKind: string | null = null): Decision {
    const d = this.announcementSendScope(actor, supervises, managedDepartmentKind);
    return d.allowed ? allow() : d;
  }

  /**
   * PD-72: whose announcements and stories-sent this actor may READ (the campaign list, one campaign, the sent log).
   *  - `org`: the super admin, everyone's.
   *  - `department`: a department manager (chat.department.manager_id), the sends of the supervisors of that
   *    department only. Reading, never sending.
   *  - `own`: a supervisor, her own sends only.
   * Anyone else is refused (403 ANNOUNCEMENT_FORBIDDEN).
   */
  announcementReadScope(
    actor: Actor,
    facts: { supervises: boolean; managesDepartment: boolean },
  ): { allowed: true; scope: AnnouncementReadScope } | { allowed: false; code: CommErrorCode; reason: string } {
    if (!actor.isActive) {
      return refuse(CommErrorCode.ACTOR_INACTIVE, 'an inactive actor may not read announcements');
    }
    if (actor.kind !== ActorKind.STAFF || !actor.organizationId) {
      return refuse(CommErrorCode.ANNOUNCEMENT_FORBIDDEN, 'announcements are read by staff only');
    }
    if (actor.staffRole === StaffRole.SUPER_ADMIN) return { allowed: true, scope: 'org' };
    if (facts.managesDepartment) return { allowed: true, scope: 'department' };
    if (facts.supervises) return { allowed: true, scope: 'own' };
    return refuse(CommErrorCode.ANNOUNCEMENT_FORBIDDEN, 'only the super admin, a department manager or a supervisor may read announcements');
  }

  /**
   * May this actor read the stories published to them?
   *
   * Everyone active may. Which stories they then see is not decided here at all:
   * it is the join against their own chat.story_recipient rows. Splitting the two
   * is the point -- "may I read stories" must never be the check that decides
   * WHICH stories, or the answer becomes a filter somebody can forget to apply.
   */
  canReadStories(actor: Actor): Decision {
    if (!actor.isActive) {
      return deny(CommErrorCode.ACTOR_INACTIVE, 'an inactive actor has no story feed');
    }
    if (actor.kind === ActorKind.CONTACT && actor.canMessage === false) {
      return deny(
        CommErrorCode.STORY_CANNOT_READ,
        'this contact is not a communicating contact for the family',
      );
    }
    return allow();
  }

  /**
   * May this actor see WHO viewed a story?
   *
   * Only a publisher, and the service additionally requires the story to belong
   * to their organization. A viewer list is the most privacy-sensitive read in
   * the feature -- it says which named parent opened which publication and when --
   * so it is deliberately not granted to the recipients themselves, however
   * WhatsApp-like that might feel: a parent is not the owner of an academy
   * publication.
   */
  canReadStoryViewers(actor: Actor): Decision {
    return this.canPublishStory(actor);
  }

  /**
   * May this actor read and set a family's targeting attributes (country,
   * subscription plan)?
   *
   * The super admin and managers. These are organization-wide customer facts
   * that Jawwid Core owns, and a supervisor editing them for the families they
   * happen to supervise would make targeting depend on who typed what. A
   * supervisor still TARGETS by them: estimating and publishing a segment is
   * canPublishStory, and the estimate returns counts, never a family list.
   */
  canManageStoryAudienceData(actor: Actor): Decision {
    if (!actor.isActive) {
      return deny(CommErrorCode.ACTOR_INACTIVE, 'an inactive actor may not edit audience data');
    }
    if (
      actor.kind !== ActorKind.STAFF ||
      (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.MANAGER)
    ) {
      return deny(
        CommErrorCode.STORY_AUDIENCE_DATA_DENIED,
        'only the super admin and managers may manage family audience data',
      );
    }
    if (!actor.organizationId) {
      return deny(CommErrorCode.STORY_AUDIENCE_DATA_DENIED, 'an actor with no organization cannot be scoped');
    }
    return allow();
  }

  /**
   * May this actor inspect the whole organization -- every account, every
   * conversation and its messages, every story -- through the Admin Portal's
   * read-only `/admin` surface?
   *
   * `super_admin` only (PD-5; AUTHORIZATION-MODEL §3 `users.manage`, which no
   * other role holds). A manager also sees every family in the organization by
   * §6, but `/admin` lists ACCOUNTS, and account inspection is user management.
   *
   * READ-ONLY BY CONSTRUCTION. This answers "may you look", never "may you act":
   * no route behind it writes. Acting in a family conversation is still decided
   * by canSend / canPublishStory / canApprove, which do not admit super_admin
   * yet, because the SQL helpers they agree with do not either.
   *
   * The organization is required for the same reason canPublishStory requires
   * it: every query behind this verdict is filtered on it, and a missing tenant
   * would be a `where` clause that silently omits its filter -- failing open.
   */
  canInspectOrganization(actor: Actor): Decision {
    if (!actor.isActive) {
      return deny(CommErrorCode.ACTOR_INACTIVE, 'an inactive actor may not inspect the organization');
    }
    if (actor.kind !== ActorKind.STAFF || actor.staffRole !== StaffRole.SUPER_ADMIN) {
      return deny(
        CommErrorCode.ADMIN_INSPECTION_DENIED,
        'only the super admin may inspect the organization',
      );
    }
    if (!actor.organizationId) {
      return deny(
        CommErrorCode.ADMIN_INSPECTION_DENIED,
        'an actor with no organization cannot be scoped',
      );
    }
    return allow();
  }

  // ------------------------------------------------------------------
  // Staff profiles
  // ------------------------------------------------------------------

  /**
   * What `actor` may do with the profile of `target`.
   *
   * THE RELATION IS AN INPUT, NOT A LOOKUP -- the same arrangement as PD-6.
   * StaffProfileService resolves `target` (role, organization, activity, and
   * whether it reports to the actor) from the database and hands it here; this
   * method compares no ids it fetched itself and has no database dependency.
   *
   * Three relations, checked in order, and nothing else is visible:
   *   self          the actor's own row
   *   organization  the actor holds org_profiles.view (super_admin), same tenant
   *   team          the target reports DIRECTLY to the actor, the actor holds
   *                 team_profiles.view, and the target is not a manager or the
   *                 super admin
   *
   * WHAT NO BRANCH GRANTS: a change to role, permissions, account status, login
   * identity or credentials. Those fields have no setter behind this decision at
   * all. The reporting line is never editable on one's own profile, and a
   * responsibility is never assignable to oneself unless one is the super admin
   * (whom nobody else could assign). An inactive actor gets nothing; an
   * inactive target is viewable by whoever could view it, and editable by
   * nobody but the super admin.
   */
  staffProfileAccess(actor: Actor, target: StaffProfileTarget): StaffProfileAccess {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) {
      return NO_PROFILE_ACCESS;
    }
    if (target.organizationId !== actor.organizationId) return NO_PROFILE_ACCESS;

    const keys = profilePermissionsFor(actor.staffRole);
    const has = (key: StaffProfilePermission) => keys.has(key);
    const isSelf = target.staffId === actor.actorId;
    const audit = has(StaffProfilePermission.PROFILE_AUDIT_READ);

    if (isSelf) {
      return {
        relation: 'self',
        canView: true,
        canEditProfessional: has(StaffProfilePermission.SELF_EDIT),
        canEditPhoto: false, // generated avatars (2026-12-21): nobody uploads a staff picture
        canEditDisplayName: has(StaffProfilePermission.ORG_EDIT_IDENTITY),
        canManageResponsibilities: has(StaffProfilePermission.ORG_RESPONSIBILITIES_MANAGE),
        // Never one's own: a staff member cannot choose who manages them.
        canManageReportingLine: false,
        canReadAudit: audit,
      };
    }

    if (has(StaffProfilePermission.ORG_VIEW)) {
      const editable = target.isActive;
      return {
        relation: 'organization',
        canView: true,
        canEditProfessional: editable && has(StaffProfilePermission.ORG_EDIT_PROFESSIONAL),
        canEditPhoto: false, // generated avatars (2026-12-21)
        canEditDisplayName: editable && has(StaffProfilePermission.ORG_EDIT_IDENTITY),
        canManageResponsibilities: editable && has(StaffProfilePermission.ORG_RESPONSIBILITIES_MANAGE),
        canManageReportingLine:
          editable &&
          has(StaffProfilePermission.REPORTING_LINES_MANAGE) &&
          target.role !== StaffRole.SUPER_ADMIN,
        canReadAudit: audit,
      };
    }

    if (
      target.reportsToActor &&
      actor.staffRole === StaffRole.MANAGER &&
      !NEVER_A_TEAM_MEMBER.has(target.role) &&
      has(StaffProfilePermission.TEAM_VIEW)
    ) {
      const editable = target.isActive;
      return {
        relation: 'team',
        canView: true,
        canEditProfessional: editable && has(StaffProfilePermission.TEAM_EDIT_PROFESSIONAL),
        // A photo and a name are the person's own; a manager edits neither.
        canEditPhoto: false,
        canEditDisplayName: false,
        canManageResponsibilities: editable && has(StaffProfilePermission.TEAM_RESPONSIBILITIES_MANAGE),
        // Team membership is user management: super admin only.
        canManageReportingLine: false,
        canReadAudit: audit,
      };
    }

    return NO_PROFILE_ACCESS;
  }

  /**
   * May this actor see the organization-wide staff overview (every account,
   * every team, every responsibility, global workload)? `org_profiles.view`,
   * which only the super admin holds.
   */
  canViewOrganizationProfiles(actor: Actor): Decision {
    if (!actor.isActive) {
      return deny(CommErrorCode.ACTOR_INACTIVE, 'an inactive actor may not view the organization');
    }
    if (
      actor.kind !== ActorKind.STAFF ||
      !actor.organizationId ||
      !profilePermissionsFor(actor.staffRole).has(StaffProfilePermission.ORG_VIEW)
    ) {
      return deny(CommErrorCode.STAFF_DIRECTORY_DENIED, 'only the super admin may view the organization overview');
    }
    return allow();
  }

  // ------------------------------------------------------------------
  // Ownership and offboarding (approved policy, 20261014110000)
  // ------------------------------------------------------------------
  //
  // The SQL functions are the enforcement (chat.require_super_admin,
  // server-side only); this is the same rule for any API route that offers
  // the action, so the API never offers what the database will refuse:
  //   deactivate a staff account super_admin only; never the super admin, never self
  //
  // PD-40 removed canAssignFamilies and canTransferStaffFamilies. Nothing
  // called them, and their "any manager" rule was wider than the one that
  // decides: a family's supervisor is changed through canAssignSupervision
  // (the manager of the department both supervisors belong to, PD-8/PD-24),
  // and PermissionGuard's org.manage gates the route.

  canDeactivateStaff(actor: Actor, target: { staffId: string; organizationId: string; role: string }): Decision {
    const base = this.ownershipAuthority(actor, target.organizationId, ['super_admin'], 'deactivate staff');
    if (!base.allowed) return base;
    if (target.role === StaffRole.SUPER_ADMIN || target.staffId === actor.actorId) {
      return deny(CommErrorCode.STAFF_ASSIGNMENT_DENIED, 'the super admin cannot be deactivated, and nobody deactivates themselves');
    }
    return base;
  }

  // ------------------------------------------------------------------
  // PD-21: account administration
  // ------------------------------------------------------------------

  /**
   * May `actor` reset the password of, suspend, reactivate or impersonate the
   * account `target`? Owner decision 2026-10-22 (PD-21), narrowed by PD-40:
   *
   *   - a PARENT account by the super admin and the Operations department
   *     (Sales: reset and sign out only); a TEACHER account by the super admin
   *     and the Teachers department -- account-admin-policy.ts, decided on
   *     `standing`, the actor's department roles, resolved by the caller;
   *   - a STAFF account only by the super admin, and never the super admin's
   *     own (its only credential writer is the bootstrap CLI);
   *   - never one's own account;
   *   - impersonation: parent (family) and teacher accounts only, never staff.
   *
   * Another tenant's account is answered as NOT FOUND, never as forbidden, so
   * the status does not reveal that the id exists elsewhere. Like the other
   * rules here this takes the target as an input and reads nothing itself.
   * The account's STATE (already suspended, ...) is the service's to check.
   *
   * An impersonation session cannot reach this at all: its actor is the
   * parent or teacher, never staff.
   */
  canAdministerAccount(actor: Actor, target: AccountAdminTarget, act: AccountAdminAct, standing: AccountAdminStanding): Decision {
    if (!actor.isActive) return deny(CommErrorCode.ACTOR_INACTIVE, 'an inactive actor may not administer accounts');
    if (actor.kind !== ActorKind.STAFF || !actor.organizationId) {
      return deny(CommErrorCode.ACCOUNT_ADMIN_DENIED, 'only staff administer accounts');
    }
    if (target.organizationId !== actor.organizationId) {
      return deny(CommErrorCode.ACCOUNT_ADMIN_NOT_FOUND, 'no such account');
    }
    if (target.kind === 'staff') {
      if (target.staffId === actor.actorId) {
        return deny(CommErrorCode.ACCOUNT_ADMIN_DENIED, 'nobody administers their own account this way');
      }
      if (target.staffRole === StaffRole.SUPER_ADMIN) {
        return deny(CommErrorCode.ACCOUNT_ADMIN_DENIED, "the super admin's account is never administered from the portal");
      }
      // PD-40 PR-3 (owner 2026-10-28, S1): a department manager also
      // administers the specialists of their department -- never anyone else.
      if (actor.staffRole !== StaffRole.SUPER_ADMIN && target.managedByActor !== true) {
        return deny(
          CommErrorCode.ACCOUNT_ADMIN_DENIED,
          "only the super admin, or a manager for a specialist of their department, administers a staff member's account",
        );
      }
      if (act === 'impersonate') {
        return deny(CommErrorCode.ACCOUNT_ADMIN_DENIED, 'a staff account is never impersonated');
      }
      return allow();
    }
    if (target.kind !== 'family' && target.kind !== 'teacher') {
      return deny(CommErrorCode.ACCOUNT_ADMIN_DENIED, 'unknown account kind');
    }
    if (!accountAdminActs(actor, standing, target.kind).has(act)) {
      return deny(
        CommErrorCode.ACCOUNT_ADMIN_DENIED,
        target.kind === 'family'
          ? 'only the super admin and the Operations department administer parent accounts'
          : 'only the super admin and the Teachers department administer teacher accounts',
      );
    }
    return allow();
  }

  private ownershipAuthority(actor: Actor, organizationId: string, roles: string[], what: string): Decision {
    if (!actor.isActive) return deny(CommErrorCode.ACTOR_INACTIVE, `an inactive actor may not ${what}`);
    if (actor.kind !== ActorKind.STAFF || !actor.organizationId || actor.organizationId !== organizationId) {
      return deny(CommErrorCode.STAFF_ASSIGNMENT_DENIED, `only staff of this organization may ${what}`);
    }
    if (!roles.includes(actor.staffRole ?? '')) {
      return deny(CommErrorCode.STAFF_ASSIGNMENT_DENIED, `${actor.staffRole} may not ${what}`);
    }
    return allow();
  }

  /**
   * May this actor decide held messages in a conversation? PD-8: whoever is in
   * charge of it -- the responsible supervisor, their active backup, their
   * department manager, the super admin. `basis` is the actor's resolved scope
   * basis on the conversation; `undefined` asks only "may you decide at all"
   * (the queue gate), which every conversation-staff member passes.
   */
  canApprove(actor: Actor, basis?: StaffAccessBasis | null): Decision {
    // JC-006: every public method is independently safe -- a deactivated
    // manager decides nothing, whichever caller forgot to check first.
    if (!actor.isActive) return deny(CommErrorCode.ACTOR_INACTIVE, 'an inactive actor may not decide approvals');
    if (!isConversationStaff(actor)) {
      return deny(CommErrorCode.CANNOT_APPROVE, 'only Jawwid admins may decide approvals');
    }
    if (basis === undefined) return allow();
    if (
      basis === StaffAccessBasis.RESPONSIBLE ||
      basis === StaffAccessBasis.BACKUP ||
      basis === StaffAccessBasis.MANAGER ||
      basis === StaffAccessBasis.SUPER_ADMIN
    ) {
      return allow();
    }
    return deny(CommErrorCode.CANNOT_APPROVE, "only the children's supervisor, their backup or manager may decide");
  }

  // ------------------------------------------------------------------
  // Organization structure (PD-8)
  // ------------------------------------------------------------------

  /**
   * Departments: creating them, naming their manager, placing supervisors in
   * them. That is the shape of the organization itself -- super admin only.
   */
  canManageDepartments(actor: Actor, target: { organizationId: string }): Decision {
    return this.orgAuthority(actor, target.organizationId, (a) => a.staffRole === StaffRole.SUPER_ADMIN, 'change departments');
  }

  /**
   * Assigning a child to a supervisor. The super admin, or the manager of the
   * department BOTH supervisors belong to -- the new one and, if the child has
   * one, the current one -- so a manager can neither pull a child out of
   * another department nor push one into it. `actsForNew` / `actsForCurrent`
   * are chat.staff_acts_for(actor, supervisor), resolved by the caller.
   */
  canAssignSupervision(
    actor: Actor,
    target: { organizationId: string; actsForNew: ActsFor; currentSupervisorId: string | null; actsForCurrent: ActsFor },
  ): Decision {
    return this.orgAuthority(
      actor,
      target.organizationId,
      (a) =>
        a.staffRole === StaffRole.SUPER_ADMIN ||
        (a.staffRole === StaffRole.MANAGER &&
          target.actsForNew === 'manager' &&
          (target.currentSupervisorId === null || target.actsForCurrent === 'manager')),
      'assign learners to supervisors',
    );
  }

  /**
   * Creating, activating, deactivating or ending a backup link for `primary`.
   * The super admin, or the manager of the primary's department.
   */
  canConfigureBackup(actor: Actor, target: { organizationId: string; actsForPrimary: ActsFor }): Decision {
    return this.orgAuthority(
      actor,
      target.organizationId,
      (a) => a.staffRole === StaffRole.SUPER_ADMIN || (a.staffRole === StaffRole.MANAGER && target.actsForPrimary === 'manager'),
      'configure backup supervisors',
    );
  }

  /**
   * PD-61 part 1: may this actor choose, per message, to be shown under the name of the supervisor responsible for
   * the group? A permission of exactly these roles -- the super admin, a manager (an operations manager or an
   * operations department manager) and a supervisor -- and of nobody else: a teacher, a parent, a substitute
   * (always shown as the covered supervisor, never by choice) and every other staff role are refused. Whether the
   * actor may write in the group at all is canSend's decision, taken before this.
   */
  canSpeakAsSupervisor(actor: Actor): Decision {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive) {
      return deny(CommErrorCode.ASSIST_NOT_PERMITTED, 'only management and supervisors may speak in a supervisor\'s name');
    }
    const role = actor.staffRole;
    return role === StaffRole.SUPER_ADMIN || role === StaffRole.MANAGER || isSupervisorRole(role)
      ? allow()
      : deny(CommErrorCode.ASSIST_NOT_PERMITTED, 'only management and supervisors may speak in a supervisor\'s name');
  }

  /**
   * PD-33: starting, extending or ending a supervisor's cover. The supervisor
   * themself, the manager of their department, or the super admin -- and, to
   * END it only, the backup who is covering. `actsForPrimary` is
   * chat.staff_acts_for(actor, primary); a backup's 'backup' basis never counts
   * here, so covering for someone gives no power over the arrangement itself.
   */
  canManageCover(
    actor: Actor,
    target: { organizationId: string; actsForPrimary: ActsFor; isCoveringBackup: boolean },
    action: 'start' | 'extend' | 'end',
  ): Decision {
    return this.orgAuthority(
      actor,
      target.organizationId,
      (a) =>
        a.staffRole === StaffRole.SUPER_ADMIN ||
        (a.staffRole === StaffRole.MANAGER && target.actsForPrimary === 'manager') ||
        (isSupervisorRole(a.staffRole) && target.actsForPrimary === 'self') ||
        (action === 'end' && target.isCoveringBackup),
      action === 'end' ? 'end this cover' : 'hand this supervisor over to a backup',
    );
  }

  /** Reading the structure: the super admin (all of it) and managers (their department). */
  /**
   * PD-10: what this actor may see and change in a Teacher File. The caller
   * resolves the actor's relation to the Teachers department; the matrix is in
   * teacher-file-policy.ts.
   */
  teacherFileAccess(
    actor: Actor,
    target: { organizationId: string; teachersDepartmentRole: TeachersDepartmentRole; recordsDepartmentRole?: RecordsDepartmentRole },
  ): TeacherFileAccess {
    return decideTeacherFileAccess(actor, target);
  }

  canViewOrgStructure(actor: Actor): Decision {
    if (!actor.isActive) return deny(CommErrorCode.ACTOR_INACTIVE, 'an inactive actor may not view the structure');
    if (
      actor.kind !== ActorKind.STAFF ||
      !actor.organizationId ||
      (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.MANAGER)
    ) {
      return deny(CommErrorCode.ORG_STRUCTURE_DENIED, 'only managers and the super admin may view the organization structure');
    }
    return allow();
  }

  // ------------------------------------------------------------------
  // PD-9 / PD-11: lessons
  // ------------------------------------------------------------------

  /**
   * How `actor` stands to one lesson, or null when they may not see it at all
   * (which the caller answers as not found). Facts are resolved by
   * LessonService: `teachersDepartment` -- the actor manages or belongs to the
   * organization's Teachers department; `supervisesLearner` -- the learner's
   * PD-8 supervisor is one of the actor's principals.
   */
  lessonStanding(
    actor: Actor,
    lesson: { organizationId: string; teacherId: string; familyId: string },
    facts: { teachersDepartment: boolean; supervisesLearner: boolean },
  ): LessonStanding | null {
    if (!actor.isActive || !actor.organizationId || actor.organizationId !== lesson.organizationId) return null;
    switch (actor.kind) {
      case ActorKind.STAFF:
        if (actor.staffRole === StaffRole.SUPER_ADMIN || facts.teachersDepartment) return 'manager';
        return facts.supervisesLearner ? 'supervisor' : null;
      case ActorKind.TEACHER:
        return actor.actorId === lesson.teacherId ? 'teacher' : null;
      case ActorKind.CONTACT:
        return actor.familyId === lesson.familyId ? 'family' : null;
      default:
        return null;
    }
  }

  /**
   * Whether `standing` may record `act` on a lesson. WHO, never WHEN: whether
   * the lesson's state and the clock allow it is LessonService's pre-check and,
   * authoritatively, chat.guard_lesson's.
   */
  canRecordLessonAct(actor: Actor, standing: LessonStanding | null, act: LessonAct): Decision {
    if (standing === null) return deny(CommErrorCode.LESSON_NOT_FOUND, 'lesson not found');
    if (!LESSON_ACTS[act].includes(standing)) {
      return deny(CommErrorCode.LESSON_DENIED, `${standing} may not record ${act} on a lesson`);
    }
    if (standing === 'family' && actor.canMessage === false) {
      return deny(CommErrorCode.LESSON_DENIED, 'this contact may not act for the family');
    }
    return allow();
  }

  /** Scheduling lessons and reading the needs-action list: the super admin and the Teachers department. */
  canManageLessons(actor: Actor, organizationId: string, facts: { teachersDepartment: boolean }): Decision {
    return this.orgAuthority(
      actor,
      organizationId,
      (a) => a.staffRole === StaffRole.SUPER_ADMIN || facts.teachersDepartment,
      'manage lessons',
    );
  }

  private orgAuthority(actor: Actor, organizationId: string, permitted: (a: Actor) => boolean, what: string): Decision {
    if (!actor.isActive) return deny(CommErrorCode.ACTOR_INACTIVE, `an inactive actor may not ${what}`);
    if (actor.kind !== ActorKind.STAFF || !actor.organizationId || actor.organizationId !== organizationId) {
      return deny(CommErrorCode.ORG_STRUCTURE_DENIED, `only staff of this organization may ${what}`);
    }
    if (!permitted(actor)) return deny(CommErrorCode.ORG_STRUCTURE_DENIED, `${actor.staffRole} may not ${what}`);
    return allow();
  }

  /**
   * Whoever STARTS a call is ON it. A live member of the conversation already is; anyone else who may open the
   * conversation is given a seat on the call itself -- a call participant row, never chat membership -- so no call is
   * ever started by someone who holds no seat in it (D1, PD-A: the "phantom call").
   *
   * Owner, 2026-12-09 ("every chat has a call button, no exceptions"): a staff actor who may open the conversation is
   * seated whatever the basis (substitute, department manager, seated supervisor, super admin) and whatever the kind of
   * conversation. This is only the SEAT: whether the caller may open the conversation, BR-1 and C-4 are decided by
   * canCall before this is asked. A direct call has two seats, so CallService turns a direct call that would seat a
   * third person into a group call (decideInitiate).
   *
   * A teacher or a parent is never seated this way: they call only where they are a member.
   */
  canStartCallAsParticipant(
    actor: Pick<Actor, 'actorId' | 'kind' | 'staffRole'>,
    participants: ReadonlyArray<Pick<Actor, 'actorId'>>,
    _conv?: Pick<Conv, 'type'>,
  ): Decision {
    if (participants.some((p) => p.actorId === actor.actorId)) return allow();
    if (actor.kind === ActorKind.STAFF) return allow();
    return deny(CommErrorCode.NOT_CONVERSATION_MEMBER, 'the caller would not be a participant of this call');
  }

  /**
   * Calling uses the same matrix as messaging - deliberately. A permission can
   * never be enforced for chat and forgotten for calls.
   */
  async canCall(
    actor: Actor,
    conv: Conv,
    membership: Member | null,
    participants: Array<Pick<Actor, 'kind'>>,
    now: Date,
    familyOwnerId: string | null = null,
    /** Live membership for the C-4 admin-presence check on the call path.
     *  Calling is never more permissive than messaging, so it runs the same
     *  check with the same data. */
    liveMembers: LiveMember[] = [],
    /** Which question the caller is asking: start a call, or join one. Since
     *  PD-19 no rule answers them differently; callers still say which, so a
     *  future start-only rule has exactly one place to go. */
    intent: CallIntent = CallIntent.INITIATE,
  ): Promise<Decision> {
    // Owner, 2026-12-09: whoever may OPEN a conversation may call in it. For staff that is read access (scope, a
    // substitute's handover or cover, a seat, the manager, the super admin) and a conversation that is not archived --
    // not canSend's "answerable only by its members" rule for a staff-to-staff direct, which is about who may WRITE.
    // A teacher and a parent still go through canSend (membership, silence, can_message, C-4 admin presence).
    if (await this.staffGroupHidden(actor, conv)) return deny(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found');
    if (actor.kind === ActorKind.STAFF) {
      const basis = await this.staffAccess(actor, conv, now);
      const readable = this.canRead(actor, conv, membership, basis !== null);
      if (!readable.allowed) return readable;
      if (conv.archivedAt) return deny(CommErrorCode.CONVERSATION_ARCHIVED, 'conversation is archived');
    } else {
      const sendable = await this.canSend(
        actor,
        conv,
        membership,
        { visibility: Visibility.CUSTOMER },
        now,
        familyOwnerId,
        participants.map((p) => p.kind),
        liveMembers,
      );
      if (!sendable.allowed) return sendable;
    }

    // BR-1 (PD-7). canSend already refused a direct teacher/parent
    // conversation, so a call cannot be more permissive than a message in the
    // same channel -- which is the property C-2 asks for and the reason calling
    // routes through canSend at all. Restated here on the call's own
    // participant set, because the two are supplied separately and a caller
    // that assembles them inconsistently must not slip through.
    const direct = this.refuseDirectTeacherParent(
      actor,
      conv,
      participants.map((p) => p.kind),
    );
    if (direct) return direct;

    /**
     * PD-19 (2026-10-21, supersedes PD-2). Every member who may speak in a
     * conversation may also start a call in it -- a parent included, in their
     * family's group. There is no start-only refusal any more: whoever reaches
     * this point has passed canSend (membership, scope, C-4 admin presence) and
     * the BR-1 refusal above, and D1 in CallService still requires the caller
     * to be a live member. Chats a person is not a member of are unchanged.
     */
    return allow();
  }
}
