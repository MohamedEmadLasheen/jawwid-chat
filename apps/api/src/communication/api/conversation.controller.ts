import { ShieldService } from '../../contact-shield/shield.service';
import { StaffToolsService } from '../staff-tools/staff-tools.service';
import { groupAvatarUrl, signAvatar } from '../profile/avatar-urls';
import { AvatarService } from '../profile/avatar.service';
import { isGeneratedKey } from '../../avatars/avatar-subjects';
import { Body, Controller, Delete, Inject, Optional, Get, Param, Patch, Post, Query, UseFilters } from '@nestjs/common';
import { ConversationService } from '../conversations/conversation.service';
import { ConversationArchiveService } from '../conversations/conversation-archive.service';
import { mayDeleteArchived } from '../conversations/conversation-archive';
import { ActorKind } from '../contracts/vocab';
import { MessageService } from '../messages/message.service';
import { CallService } from '../calls/call.service';
import { toConversationDto, toLastMessageDto, type ConversationViewerStateDto, type ResolvedMember } from '../contracts/dto';
import { AuthorizationService } from '../../platform/authorization.service';
import { ActorId } from './actor.decorator';
import { CommErrorFilter } from './http-exception.filter';
import { CommError, CommErrorCode } from '../../platform/errors';
import { signWallpaper } from '../themes/wallpaper-urls';
import { MentionService, type ViewerMentionDto } from '../mentions/mention.service';
import { SUBSCRIPTION_LOCK } from '../../platform/tokens';
import type { SubscriptionLockReader } from '../../platform/subscription-lock';
import type { Actor } from '../../platform/types';
import { packageEndedParentNotice, packageStoppedNoticeForTeacher } from '../../platform/package-lock-notice';
import { Requires } from '../../platform/permissions/route-access';
import { RequiresLegal } from '../../legal/requires-legal.decorator';

@Controller('conversations')
@UseFilters(CommErrorFilter)
export class ConversationController {
  /**
   * Two services, composed here rather than one calling the other.
   *
   * MessageService already depends on ConversationService; having conversations
   * reach back for an unread count would close that loop. The controller is the
   * place the two meet, which is what MessageController already does with
   * AttachmentService.
   */
  constructor(
    private readonly conversations: ConversationService,
    private readonly messages: MessageService,
    private readonly calls: CallService,
    private readonly authz: AuthorizationService,
    // Optional only so the positional constructions the harnesses share do not
    // shift; without it no labels are attached.
    @Optional() private readonly tools?: StaffToolsService,
    // PD-30: whether the group is locked for payment, for the banner.
    @Inject(SUBSCRIPTION_LOCK) private readonly locks?: SubscriptionLockReader,
    // PD-36, optional like `tools`: without it no mention is attached.
    @Optional() private readonly mentions?: MentionService,
    // A group's own photo. Optional like `tools`, so the shared positional constructions do not shift: without it a group shows
    // its one child's photo only, and the photo routes are unavailable.
    @Optional() private readonly avatars?: AvatarService,
    // PD-80: the pinned lesson link. Optional like the rest.
    @Optional() private readonly shield?: ShieldService,
    // The archive's permanent deletion. Optional like the rest.
    @Optional() private readonly archives?: ConversationArchiveService,
  ) {}

  /**
   * The chat list, RBAC-scoped to what this actor may see.
   *
   * Order matters and is load-bearing: `listForActor` establishes the
   * authorization boundary FIRST, and the unread counts are then computed for
   * exactly that set of ids. The count query is never handed an id from the
   * request, so it cannot be asked about a conversation this actor may not see
   * -- and being scoped to their own receipts, it could not answer if it were.
   *
   * One count query for the whole list, not one per row (mobile gap O1).
   */
  @Requires('chat.use')
  @Get()
  async list(@ActorId() actorId: string, @Query('q') q?: string) {
    return this.buildList(actorId, q, false);
  }

  /**
   * The archive (2026-12-21): what the archive rule holds back from the main list, for staff, within the access they already
   * have. Two sections, told apart by `archiveKind`: `dead` (nobody left to answer) and `idle` (two live members, quiet for 30
   * days). `viewerMayDeleteArchived` says whether to offer "delete permanently" (super admin and managers only).
   */
  @Requires('chat.use')
  @Get('archive')
  async archive(@ActorId() actorId: string, @Query('q') q?: string) {
    return this.buildList(actorId, q, true);
  }

  /** Permanent deletion of one ARCHIVED conversation, with all its messages and media. The body must carry `confirm: true`. */
  @Requires('chat.use')
  @RequiresLegal()
  @Post(':id/delete-permanently')
  async deletePermanently(@ActorId() actorId: string, @Param('id') id: string, @Body() body: { confirm?: unknown }) {
    if (!this.archives) throw new Error('the archive is not wired in this build');
    return this.archives.deletePermanently(actorId, id, body?.confirm);
  }

  private async buildList(actorId: string, q: string | undefined, archive: boolean) {
    const actor = await this.conversations.requireActor(actorId);
    const archived = archive ? await this.conversations.listArchiveForActor(actorId) : null;
    const rows = archived ? archived.rows : await this.conversations.listForActor(actorId);
    const mayDelete = archive && mayDeleteArchived(actor.staffRole);
    const ids = rows.map((c) => c.id);
    // Every per-row fact is computed for exactly the ids listForActor
    // authorized, each in one batch: unread counts (the caller's own
    // receipts), members with names, the viewer's own preferences, and the
    // newest message THIS viewer may see.
    const [unread, members, states, last, children, covers, seats, mentions] = await Promise.all([
      this.messages.unreadCountsFor(ids, actorId),
      this.conversations.membersOfMany(ids, actor),
      this.conversations.viewerStates(ids, actor.actorId),
      this.messages.lastVisibleMessages(ids, actor),
      // A group's picture: its one child's photo (one query for the whole list).
      this.conversations.soleChildOf(rows.filter((c) => c.type !== 'direct')),
      // PD-33: which rows are under a live cover (one query for the whole list).
      this.conversations.coversFor(actor, ids),
      // PD-35: the staff viewer's visible seats (the "Joined" filter).
      actor.kind === 'staff' ? this.conversations.viewerSeats(ids, actor.actorId) : Promise.resolve(null),
      // PD-36: the viewer's own open or unseen mention per row (one query).
      this.mentions ? this.mentions.viewerMentions(ids, actor.actorId) : Promise.resolve(new Map<string, ViewerMentionDto>()),
    ]);
    // The viewer's PRIVATE labels (staff only); families never get the field.
    const subjectTags = await this.conversations.subjectTagsFor(rows);
    const labels = actor.kind === 'staff' && this.tools ? await this.tools.labelsFor(actor.actorId, ids) : null;
    const speakAs = actor.kind === 'staff' ? await this.conversations.speakAsOptions(actor, ids) : new Map<string, { supervisorId: string; supervisorName: string }>();
    const supervisors = actor.kind === 'staff' ? await this.conversations.supervisorsOf(ids) : new Map<string, { id: string; name: string }>();
    // PD-80: undecided held messages per chat, for staff only (the red row, chip and tab).
    const shieldHeld = actor.kind === 'staff' && this.shield ? await this.shield.openHoldCounts(actor.organizationId!, ids) : new Map<string, number>();
    // A private chat the staff viewer is not a member of: the server says whether they may write (see ConversationDto).
    const mayWrite = new Map<string, boolean>();
    if (actor.kind === 'staff') {
      const now = new Date();
      // A group or any other non-private conversation is in this list only because the viewer holds access to it
      // (visibleConversationIds), and that access is what lets them write: it can only be closed (archived), so the screen
      // is told that without a query per row. Nothing here widens or narrows who may post: canSend still decides.
      for (const c of rows) if (c.type !== 'direct') mayWrite.set(c.id, c.archivedAt === null);
      await Promise.all(
        rows
          .filter((c) => c.type === 'direct' && !(members.get(c.id) ?? []).some((m: ResolvedMember) => m.actorId === actor.actorId))
          .map(async (c) => void mayWrite.set(c.id, await this.authz.staffMayWrite(actor, c, false, now, (members.get(c.id) ?? []).map((m: ResolvedMember) => m.actorKind)))),
      );
    }

    // PD-80: the pinned lesson link of each lesson chat (one settings read, one query for the overrides).
    const lessonLinks = new Map<string, { url: string; label: string; overridden: boolean } | null>();
    if (this.shield) {
      const found = await this.shield.lessonLinksFor(rows.map((c) => ({ id: c.id, organizationId: c.organizationId, type: c.type, hasTeacher: (members.get(c.id) ?? []).some((m: ResolvedMember) => m.actorKind === 'teacher') })));
      for (const [id, link] of found) lessonLinks.set(id, link);
    }

    // Search narrows the caller's own list -- it never widens it. A row matches
    // on its title, its child's name, or a member's display name.
    const needle = typeof q === 'string' ? q.trim().toLocaleLowerCase().slice(0, 100) : '';
    const matches = (c: (typeof rows)[number]) =>
      !needle ||
      [c.title, c.learner?.name, ...(members.get(c.id) ?? []).map((m: ResolvedMember) => m.displayName)].some(
        (text) => typeof text === 'string' && text.toLocaleLowerCase().includes(needle),
      );

    const hiddenHistory = await this.authz.hiddenHistoryOf(actor, ids);
    return {
      conversations: rows.filter(matches).map((c) =>
        toConversationDto(c, members.get(c.id), {
          unreadCount: hiddenHistory.has(c.id) ? 0 : (unread.get(c.id) ?? 0),
          ...(shieldHeld.get(c.id) ? { shieldHeld: shieldHeld.get(c.id) } : {}),
          // PD-14: nothing is held for approval. Still sent, as false, for
          // clients built before it.
          viewerRequiresApproval: false,
          ...(lessonLinks.has(c.id) ? { lessonLink: lessonLinks.get(c.id) } : {}),
          viewerState: withMention(viewerState(states.get(c.id), c.id, actor.actorId, seats?.get(c.id)), mentions.get(c.id)),
          lastMessage: last.has(c.id) ? toLastMessageDto(last.get(c.id)!, actor.actorId, actor.kind === ActorKind.STAFF) : null,
          learnerAvatarUrl: c.learner
            ? signAvatar('learner', c.learner.id, c.id, actor.actorId, c.learner.avatarObjectKey)
            : null,
          // The group's own photo first, its one child's second (a 1:1 has neither: a client pictures it by the other member).
          avatarUrl: c.type === 'direct' ? null : groupAvatarUrl(c.id, actor.actorId, c.avatarObjectKey, children.get(c.id)),
          ...(subjectTags.has(c.id) ? { subject: subjectTags.get(c.id) } : {}),
          ...(labels ? { labels: labels.get(c.id) ?? [] } : {}),
          cover: covers.get(c.id) ?? null,
          speakAs: speakAs.get(c.id) ?? null,
          ...(mayWrite.has(c.id) ? { viewerMayWrite: mayWrite.get(c.id) } : {}),
          ...(actor.kind === 'staff' ? { supervisor: supervisors.get(c.id) ?? null } : {}),
          ...(archived ? { archiveKind: archived.kinds.get(c.id) ?? null, viewerMayDeleteArchived: mayDelete } : {}),
        }),
      ),
    };
  }

  /**
   * Get or create the 1:1 channel with another actor.
   *
   * BR-1 (PD-7): a teacher/parent pair is refused outright with
   * COMM.BR1_TEACHER_PARENT_DIRECT, whatever their relationship. `withActorId`
   * selects the other party; it asserts nothing about them.
   */
  /** PD-61 part 2: the picker of a live substitute supervisor (empty for everyone else). */
  /** Find people (teachers, parents, colleagues) by name, before any conversation with them exists. */
  @Requires('chat.use')
  @Get('people-search')
  async peopleSearch(@ActorId() actorId: string, @Query('q') q?: string) {
    return { people: await this.conversations.searchPeopleFor(actorId, typeof q === 'string' ? q.slice(0, 200) : '') };
  }

  @Requires('chat.use')
  @Get('direct-candidates')
  async directCandidates(@ActorId() actorId: string) {
    return { people: await this.conversations.directCandidatesFor(actorId) };
  }

  // ---- Staff groups (owner, 2026-12-17). All behind chat.use AND the feature flag, checked in the service. ----

  @Requires('chat.use')
  @Get('staff-groups/access')
  async staffGroupsAccess(@ActorId() actorId: string) {
    return this.conversations.staffGroupsAccess(actorId);
  }

  @Requires('chat.use')
  @Get('staff-groups/candidates')
  async staffGroupCandidates(@ActorId() actorId: string) {
    return this.conversations.staffGroupCandidates(actorId);
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Post('staff-group')
  async staffGroup(@ActorId() actorId: string, @Body() body: Record<string, unknown>) {
    const conv = await this.conversations.createStaffGroup(actorId, body ?? {});
    return toConversationDto(
      conv,
      await this.conversations.membersOf(conv.id, await this.conversations.requireActor(actorId)),
    );
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Post('direct')
  async direct(@ActorId() actorId: string, @Body() body: { withActorId: string }) {
    const conv = await this.conversations.getOrCreateDirect(actorId, body.withActorId);
    // PD-6: members[] so the client can tell a Parent<->Teacher channel from a
    // Parent<->Admin one. The caller was just authorized into this conversation
    // by getOrCreateDirect, so no second read check is needed -- but the viewer is
    // passed so `canOpenDirect` is answered for THIS caller rather than defaulting
    // to false on the one route that returns a freshly opened channel.
    return toConversationDto(
      conv,
      await this.conversations.membersOf(conv.id, await this.conversations.requireActor(actorId)),
    );
  }

  /**
   * PD-8: a supervisor creates a group about one or more of their children in
   * ONE family, with the parents and teachers they choose from that family and
   * those children. Every participant is validated server side and by the
   * database; see ConversationService.createFamilyGroup.
   */
  @Requires('chat.manage')
  @RequiresLegal()
  @Post('family-group')
  async familyGroup(@ActorId() actorId: string, @Body() body: Record<string, unknown>) {
    const conv = await this.conversations.createFamilyGroup(actorId, body ?? {});
    return toConversationDto(
      conv,
      await this.conversations.membersOf(conv.id, await this.conversations.requireActor(actorId)),
    );
  }

  /** The official group for a learner, created from Core relationships. */
  @Requires('chat.manage')
  @RequiresLegal()
  @Post('student-group')
  async studentGroup(@ActorId() actorId: string, @Body() body: { learnerId: string }) {
    const conv = await this.conversations.ensureStudentGroup(body.learnerId, actorId);
    return toConversationDto(conv);
  }

  @Requires('chat.manage')
  @Post('student-group/:learnerId/sync')
  async sync(@ActorId() actorId: string, @Param('learnerId') learnerId: string) {
    const conv = await this.conversations.syncStudentGroup(learnerId, actorId);
    return conv ? toConversationDto(conv) : { synced: false };
  }

  /**
   * One conversation, with its membership.
   *
   * `members[]` is required here by API-CONTRACT section 3.4 and is what lets a
   * client classify a `direct` conversation after PD-6. readWithMembers()
   * authorizes the read explicitly rather than leaving it to the preferences
   * upsert below to throw.
   */
  @Requires('chat.use')
  @Get(':id')
  async get(@ActorId() actorId: string, @Param('id') id: string) {
    // Authorization is EXPLICIT here. It used to ride on setPreferences
    // throwing (API-CONTRACT 3.4 recorded the wart), which meant the route was
    // readable only by tracing a side effect. readWithMembers runs canRead
    // against the actor's membership and refuses before anything is read.
    const { conversation, members } = await this.conversations.readWithMembers(id, actorId);

    // setPreferences stays, for what it is actually for: the per-actor
    // preference/read row. It is no longer this route's access control.
    await this.conversations.setPreferences(id, actorId, {});

    // Members carry display names (mobile gap O3); `readWithMembers` resolves
    // them through the one batch primitive. Only on this route: the LIST
    // endpoint deliberately does not load members, because that would be an
    // identity batch per row for a screen that renders none of them.
    const actor = await this.conversations.requireActor(actorId);
    const [states, last, children, covers, seats, mentions, summoned] = await Promise.all([
      this.conversations.viewerStates([conversation.id], actor.actorId),
      this.messages.lastVisibleMessages([conversation.id], actor),
      conversation.type === 'direct' ? new Map() : this.conversations.soleChildOf([conversation]),
      this.conversations.coversFor(actor, [conversation.id]),
      actor.kind === 'staff' ? this.conversations.viewerSeats([conversation.id], actor.actorId) : Promise.resolve(null),
      this.mentions
        ? this.mentions.viewerMentions([conversation.id], actor.actorId)
        : Promise.resolve(new Map<string, ViewerMentionDto>()),
      // PD-36: who has been asked in and is not a member -- every reader sees
      // them at the top of Group Info (owner: a parent sees name and role).
      this.mentions ? this.mentions.summonedIn(conversation.id, new Set(members.map((m) => m.actorId))) : Promise.resolve([]),
    ]);
    const child = children.get(conversation.id) as { id: string; avatarObjectKey: string | null } | undefined;
    const labels =
      actor.kind === 'staff' && this.tools ? await this.tools.labelsFor(actor.actorId, [conversation.id]) : null;
    const away = await this.conversations.teachersAway(
      members.filter((m) => m.actorKind === 'teacher' && m.actorId !== actor.actorId).map((m) => m.actorId),
      actor.kind === 'staff',
    );
    const paymentLock = await this.paymentLockView(actor, conversation);
    const packageClosure = await this.packageClosureView(actor, conversation);
    const packageExtras = await this.packageExtrasView(actor, conversation);
    const hiddenHistory = await this.authz.historyHiddenFrom(actor, conversation.id);
    const subjectTag = (await this.conversations.subjectTagsFor([conversation])).get(conversation.id);
    const dto = toConversationDto(conversation, members.map((m) => (away.has(m.actorId) ? { ...m, away: away.get(m.actorId) } : m)), {
      ...(subjectTag ? { subject: subjectTag } : {}),
      unreadCount: hiddenHistory ? 0 : await this.messages.unreadCount(id, actorId),
      viewerRequiresApproval: false, // PD-14
      ...(this.shield ? { lessonLink: await this.shield.lessonLinkFor(conversation, members.some((m) => m.actorKind === 'teacher')) } : {}),
      viewerModerates: this.authz.moderatableAuthorKinds(actor, await this.conversations.staffAccess(actor, conversation)),
      viewerState: withMention(
        viewerState(states.get(conversation.id), conversation.id, actor.actorId, seats?.get(conversation.id)),
        mentions.get(conversation.id),
      ),
      lastMessage: last.has(conversation.id) ? toLastMessageDto(last.get(conversation.id)!, actor.actorId, actor.kind === ActorKind.STAFF) : null,
      learnerAvatarUrl: conversation.learner
        ? signAvatar('learner', conversation.learner.id, conversation.id, actor.actorId, conversation.learner.avatarObjectKey)
        : null,
      avatarUrl: conversation.type === 'direct' ? null : groupAvatarUrl(conversation.id, actor.actorId, conversation.avatarObjectKey, child),
      ...(this.avatars && conversation.type !== 'direct' && (await this.avatars.mayChangeGroupPhoto(actor, conversation))
        ? { viewerMayChangePhoto: true, hasOwnPhoto: isCustomGroupPicture(conversation.avatarObjectKey) }
        : this.avatars && conversation.type !== 'direct'
          ? { viewerMayChangePhoto: false }
          : {}),
      ...(conversation.type === 'family_group' && actor.kind === 'staff'
        ? { viewerMayRename: await this.conversations.mayRenameFamilyGroup(actor, conversation) }
        : {}),
      ...(labels ? { labels: labels.get(conversation.id) ?? [] } : {}),
      cover: covers.get(conversation.id) ?? null,
      speakAs: actor.kind === 'staff' ? ((await this.conversations.speakAsOptions(actor, [conversation.id])).get(conversation.id) ?? null) : null,
      ...(actor.kind === 'staff' ? { supervisor: (await this.conversations.supervisorsOf([conversation.id])).get(conversation.id) ?? null } : {}),
      ...(actor.kind === 'staff' && conversation.type === 'direct' && !members.some((m) => m.actorId === actor.actorId)
        ? { viewerMayWrite: await this.authz.staffMayWrite(actor, conversation, false, new Date(), members.map((m) => m.actorKind)) }
        : {}),
      ...(this.mentions ? { summoned } : {}),
      // Archive (2026-12-22): an archived chat says so, and who may delete it for good, INSIDE the chat (not on a list row).
      ...(actor.kind === 'staff' ? await this.archiveFacts(actor, conversation.id) : {}),
    });
    return { ...dto, paymentLock, packageClosure, ...(packageExtras ? { packageExtras } : {}) };
  }

  private async archiveFacts(actor: { staffRole?: string | null }, conversationId: string) {
    const kind = await this.conversations.archiveKindOfOne(conversationId);
    return kind ? { archiveKind: kind, viewerMayDeleteArchived: mayDeleteArchived(actor.staffRole) } : {};
  }

  /**
   * PD-63 stage 4: the package has no lessons left, so a parent reads the group and cannot post (canSend refuses with
   * COMM.PACKAGE_CLOSED). Null when open or when PACKAGE_LOCK_ENFORCED is off. The app shows its renewal screen from
   * this, and the Admin Web its banner. A teacher is told only that it is closed: nothing financial.
   */
  private async packageClosureView(actor: Actor, conversation: { id: string; type: string }) {
    if (!this.locks?.packageEnforced) return null;
    if (conversation.type !== 'family_group' && conversation.type !== 'student_group') return null;
    const closed = await this.locks.closedChildren(conversation.id);
    if (closed.length === 0) return null;
    // The notice, in both languages, written by the server (owner, 2026-12-20): an app build older than this change shows its
    // own panel text, a newer one shows exactly this.
    if (actor.kind === 'teacher') {
      const names = closed.map((c) => c.learnerName);
      return {
        closed: true,
        canWrite: false,
        canRenew: false,
        notice: packageStoppedNoticeForTeacher(names, closed.map((c) => c.subject?.name)),
        children: closed.map((c) => ({ id: c.learnerId, name: c.learnerName, ...(c.subject ? { subject: c.subject } : {}) })),
      };
    }
    // Staff: may they reopen it with exceptional lessons? (supervisor, backup, department manager, super admin)
    let canGrantExtraLessons = false;
    if (actor.kind === 'staff') {
      canGrantExtraLessons = (await Promise.all(closed.map((c) => this.locks!.canGrantExtraLessons(actor.actorId, c.learnerId)))).some(Boolean);
    }
    return {
      closed: true,
      // The viewer's own: a parent cannot write, staff can.
      canWrite: actor.kind !== 'contact',
      canRenew: actor.kind === 'contact',
      ...(actor.kind === 'contact' ? { notice: packageEndedParentNotice(closed.map((c) => c.subject?.name)) } : { canGrantExtraLessons }),
      children: closed.map((c) => ({
        id: c.learnerId,
        name: c.learnerName,
        lessonsIncluded: c.lessonsIncluded,
        startsOn: c.startsOn,
        endsOn: c.endsOn,
        ...(c.subject ? { subject: c.subject } : {}),
      })),
    };
  }

  /** Exceptional lessons running in a group (staff and the teacher read them; a parent does not need them). */
  private async packageExtrasView(actor: Actor, conversation: { id: string; type: string }) {
    if (!this.locks?.packageEnforced || actor.kind === 'contact') return null;
    if (conversation.type !== 'family_group' && conversation.type !== 'student_group') return null;
    const extras = await this.locks.extraChildren(conversation.id);
    return extras.length === 0 ? null : { children: extras.map((e) => ({ id: e.learnerId, name: e.learnerName, lessonsLeft: e.left })) };
  }

  /**
   * PD-30: what the banner of a group with a child locked for payment says, or
   * null. It names each locked child; the parent and staff also read why
   * ("lessons used up", "instalment 2/3 overdue since ..."), the teacher only
   * that the lessons are paused (nothing financial).
   *
   * The chat stays open (owner, 2026-11-06): only new lesson bookings pause, so
   * `readOnly` is false for everyone. It stays in the shape because app builds
   * from before then hide the composer when it is true.
   */
  private async paymentLockView(actor: Actor, conversation: { id: string; type: string }) {
    if (!this.locks?.enforced) return null;
    if (conversation.type !== 'family_group' && conversation.type !== 'student_group') return null;
    const locked = await this.locks.lockedChildren(conversation.id);
    if (locked.length === 0) return null;
    const financial = actor.kind !== 'teacher';
    return {
      readOnly: false,
      canPay: actor.kind === 'contact',
      children: locked.map((c) =>
        financial
          ? {
              id: c.learnerId,
              name: c.learnerName,
              reasons: c.reasons,
              overdue: c.overdueDueOn ? { label: c.instalmentLabel, dueDate: c.overdueDueOn } : null,
            }
          : { id: c.learnerId, name: c.learnerName },
      ),
    };
  }

  /**
   * May the caller start a call in this conversation? ADVISORY.
   *
   * The interface needs this because it may not work it out for itself:
   * `screens/call.md` section 4 requires the call affordance to be ABSENT
   * where the backend does not authorize the pairing, and forbids the client
   * inferring which pairings those are. Since PD-6 that set is data.
   *
   * NOT AN AUTHORIZATION. `canCall: true` is this instant's answer and does not
   * promise that the POST which follows will succeed -- `POST /calls` decides
   * again, from scratch, and is the only thing that authorizes a call. A
   * relationship revoked in between is refused there, as it should be.
   *
   * Read access is established first, so this cannot be used to probe a
   * conversation the caller cannot open: that case returns the read path's own
   * error, not a capability answer.
   *
   * Response: `{ canCall, code, callType? }` -- the code a stable COMM.* value or null;
   * `callType` ('direct' | 'group', present only on a yes) is what pressing the button
   * starts, so the client words it right (PD-69); and nothing else. No ids, no names, no relationship detail.
   */
  @Requires('calls.use')
  @Get(':id/call-capability')
  async callCapability(@ActorId() actorId: string, @Param('id') id: string) {
    return this.calls.callCapability(id, actorId);
  }

  /**
   * A group's own photo (PD-71). Two steps like every profile photo: `upload` returns a signed PUT bound to type and size,
   * `POST avatar { objectKey }` commits it once the stored bytes are checked. Who may -- a supervisor, a manager or a teacher
   * in the group, never a parent or student -- is decided in AvatarService on every call, not here.
   */
  @Requires('chat.use')
  @RequiresLegal()
  @Post(':id/avatar/upload')
  async photoUpload(@ActorId() actorId: string, @Param('id') id: string, @Body() body: { mimeType?: unknown; byteSize?: unknown }) {
    return this.photos().authorizeUpload(actorId, { kind: 'group', conversationId: id }, body ?? {});
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Post(':id/avatar')
  async photoCommit(@ActorId() actorId: string, @Param('id') id: string, @Body() body: { objectKey?: unknown }) {
    return this.photos().commit(actorId, { kind: 'group', conversationId: id }, body ?? {});
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Delete(':id/avatar')
  async photoRemove(@ActorId() actorId: string, @Param('id') id: string) {
    return this.photos().remove(actorId, { kind: 'group', conversationId: id });
  }

  private photos(): AvatarService {
    if (!this.avatars) throw new Error('group photos are not wired in this build');
    return this.avatars;
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Patch(':id/title')
  async renameGroup(@ActorId() actorId: string, @Param('id') id: string, @Body() body: { title?: unknown }) {
    await this.conversations.renameGroup(id, actorId, body?.title);
    return { ok: true };
  }

  /** A staff group's members: its admins and the super admin add and remove; the reason is recorded for them. */
  @Requires('chat.use')
  @RequiresLegal()
  @Post(':id/staff-group-members')
  async setStaffGroupMember(
    @ActorId() actorId: string,
    @Param('id') id: string,
    @Body() body: { action?: unknown; actorId?: unknown; actorKind?: unknown },
  ) {
    await this.conversations.setStaffGroupMember(id, actorId, body ?? {});
    return { ok: true };
  }

  // POST :id/leave lives in SeatController (one route, one owner): a staff group's member leaves, and so does a staff
  // member who was brought into a student or family group.

  /** Staff the caller may bring into this student or family group: every department, minus those already in it. */
  @Requires('chat.manage')
  @Get(':id/staff-candidates')
  async addableStaff(@ActorId() actorId: string, @Param('id') id: string) {
    return this.conversations.addableStaff(id, actorId);
  }

  /** Membership mutations are staff-only, and always carry a reason. */
  @Requires('chat.manage')
  @Post(':id/members')
  async setMember(
    @ActorId() actorId: string,
    @Param('id') id: string,
    @Body()
    body: {
      action: 'add' | 'remove';
      actorId: string;
      actorKind: string;
      memberRole: string;
      isSilent?: boolean;
      reason: string;
    },
  ) {
    // Passed through as received: the service validates every field and judges
    // the member from their own row, so nothing here is trusted.
    await this.conversations.setMembership(
      id,
      actorId,
      {
        actorId: body?.actorId,
        actorKind: body?.actorKind,
        memberRole: body?.memberRole,
        isSilent: body?.isSilent,
      },
      body?.action,
      body?.reason,
    );
    return { ok: true };
  }

  /**
   * PD-91 "Mark as unread" / "Mark as read": personal, for whoever may read this chat (no role check beyond that).
   * `{ unread: true }` sets the mark; `{ unread: false }` takes it off and reads the chat. Touches no receipt, sends no push.
   */
  @Requires('chat.use')
  @Post(':id/unread')
  async markUnread(@ActorId() actorId: string, @Param('id') id: string, @Body() body: { unread?: unknown }) {
    if (typeof body?.unread !== 'boolean') throw new CommError(CommErrorCode.VALIDATION, 'unread must be true or false', 400);
    await this.messages.setMarkedUnread(id, actorId, body.unread);
    return { ok: true };
  }

  /** Archive / mute / pin / favorite are per-user preferences. */
  @Requires('chat.use')
  @Post(':id/preferences')
  async preferences(
    @ActorId() actorId: string,
    @Param('id') id: string,
    @Body() body: { archived?: boolean; pinned?: boolean; mutedUntil?: string | null; favorite?: boolean },
  ) {
    await this.conversations.setPreferences(id, actorId, {
      archived: body.archived,
      pinned: body.pinned,
      favorite: typeof body.favorite === 'boolean' ? body.favorite : undefined,
      mutedUntil: body.mutedUntil === undefined ? undefined : body.mutedUntil ? new Date(body.mutedUntil) : null,
    });
    return { ok: true };
  }
}

/** The viewer's stored preferences, or the defaults when they never set any. */
/** PD-36: the viewer's own mention rides on viewerState only when there is one; otherwise the shape is unchanged. */
function withMention(state: ConversationViewerStateDto, mention: ViewerMentionDto | undefined): ConversationViewerStateDto {
  return mention ? { ...state, mention } : state;
}

function viewerState(
  row:
    | {
        pinnedAt: Date | null
        archivedAt: Date | null
        mutedUntil: Date | null
        favoritedAt: Date | null
        theme: string | null
        wallpaperObjectKey: string | null
        markedUnreadAt?: Date | null
      }
    | undefined,
  conversationId: string,
  viewerId: string,
  /** PD-35: the viewer's open seat here, if any. Absent otherwise, so the shape is unchanged for everyone else. */
  seat?: ConversationViewerStateDto['seat'],
): ConversationViewerStateDto {
  return {
    ...(seat ? { seat } : {}),
    pinned: !!row?.pinnedAt,
    favorite: !!row?.favoritedAt,
    archived: !!row?.archivedAt,
    mutedUntil: row?.mutedUntil?.toISOString() ?? null,
    theme: row?.theme ?? null,
    wallpaperUrl: signWallpaper(conversationId, viewerId, row?.wallpaperObjectKey),
    markedUnread: !!row?.markedUnreadAt,
  };
}

/** A picture management set on this group (an upload), as opposed to the one the system drew. */
function isCustomGroupPicture(key: string | null | undefined): boolean {
  return !!key && !isGeneratedKey(key);
}
