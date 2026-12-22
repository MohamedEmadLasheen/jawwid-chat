import { randomUUID } from 'node:crypto';
import { PrismaService } from '@platform/prisma.service';
import { AuthorizationService } from '@platform/authorization.service';
import { AppConfigService } from '@platform/app-config.service';
import { PrismaIdentityService } from '@platform/identity.service';
import type { IdentityService } from '@platform/identity.service';
import { PrismaAuditService } from '@platform/audit.service';
import type { CoverageService } from '@platform/coverage.service';
import { ConversationService } from '@communication/conversations/conversation.service';
import { MessageService } from '@communication/messages/message.service';
import { ApprovalService } from '@communication/approvals/approval.service';
import { AttachmentService } from '@communication/attachments/attachment.service';
import { SignedLocalObjectStorage } from '@communication/attachments/object-storage';
import { OutboxService } from '@communication/outbox/outbox.service';
import { NotificationService } from '@communication/notifications/notification.service';
import { ReminderService } from '@communication/notifications/reminder.service';
import { TemplateService } from '@communication/notifications/template.service';
import { QuietHoursService } from '@communication/notifications/quiet-hours.service';
import { NotificationPipeline } from '@communication/notifications/notification-pipeline.service';
import { NotificationInboxService } from '@communication/notifications/notification-inbox.service';
import { LoggingPushProvider } from '@communication/notifications/push.provider';
import { CallService } from '@communication/calls/call.service';
import { StoryService } from '@communication/stories/story.service';
import { TeacherPayTypesReader } from '../../src/teacher-file/teacher-pay-types.reader';
import { AnnouncementService } from '@communication/announcements/announcement.service';
import { TeacherProfileService } from '@communication/teacher-profile/teacher-profile.service';
import { StoryAudienceResolver } from '@communication/stories/story-audience.resolver';
import { StorySweeper } from '@communication/stories/story-sweeper.service';
import { OutboxWorker } from '@communication/outbox/outbox.worker';
import { LiveKitTokenIssuer } from '@communication/calls/media-token';
import { PrismaRelationshipService } from '@platform/relationship.service';
import { SqlStaffScope } from '@platform/staff-scope';
import { SqlStaffGroupFlag } from '@platform/staff-group-flag';
import { ContentFilterService, type ContentFilterWordList } from '@platform/content-filter/content-filter.service';

process.env.DATABASE_URL ??= 'postgres://postgres:postgres@localhost:55433/jawwid_chat_int';

/** on_duty() is AI #1's engine; tests pin it so they assert OUR behaviour. */
export class PinnedCoverage implements CoverageService {
  constructor(public onDutyId: string | null = null) {}
  async onDuty(): Promise<string | null> {
    return this.onDutyId;
  }
}

/**
 * @param wrapIdentity Wraps the real identity service before the graph is built,
 *   so a suite can OBSERVE identity resolution without stubbing its answers. Used
 *   by `message-author-identity.spec.ts` to assert that a page costs one batch
 *   rather than one lookup per row — a property no assertion on the response
 *   shape can see. Default is identity, so every existing caller is unaffected.
 */
export function buildGraph(
  wrapIdentity: (inner: IdentityService) => IdentityService = (inner) => inner,
  // PD-44: a suite that counts statements passes a client built with query
  // events on; every service below then shares it, as they share this one.
  prisma: PrismaService = new PrismaService(),
  // LD-12: a suite that tests the content filter injects its own neutral list;
  // every other suite gets the draft list, as production does.
  options: { contentWords?: ContentFilterWordList } = {},
) {
  const coverage = new PinnedCoverage();
  const identity = wrapIdentity(new PrismaIdentityService(prisma));
  const audit = new PrismaAuditService();
  // PD-8: the real SQL scope, against the same database -- the rule under test.
  const scope = new SqlStaffScope(prisma);
  const authz = new AuthorizationService(coverage, scope, undefined, new SqlStaffGroupFlag(prisma));
  const outbox = new OutboxService();
  const config = new AppConfigService(prisma);
  const storage = new SignedLocalObjectStorage();
  // The real relationship implementation, against the same database. Since
  // PD-7 it opens no channel, but it is still wired as production wires it.
  const relationships = new PrismaRelationshipService(prisma);

  const conversations = new ConversationService(
    prisma, authz, outbox, identity, coverage, audit, relationships,
  );
  const attachments = new AttachmentService(prisma, authz, conversations, storage);
  const templates = new TemplateService(prisma);
  const quietHours = new QuietHoursService(prisma);
  const notifications = new NotificationService(prisma, templates, quietHours, config, new LoggingPushProvider());
  // A realtime publisher that is a no-op: these suites assert on what reaches
  // the DATABASE (notifications, outbox status), and a socket server in a jest
  // process would be a second thing to tear down.
  // PD-37: with toThreadAudience too -- without it the worker (rightly) fails a
  // receipts.advanced row rather than widen it to the room, and every suite
  // that reads a message and drains the outbox would see that row retried.
  const silentRealtime = {
    toThread: async () => undefined,
    toUsers: async () => undefined,
    toThreadAudience: async () => undefined,
  };
  // PD-34: wired as production wires it (reminders, reads, message pushes).
  const pipeline = new NotificationPipeline(prisma, notifications, quietHours, config, identity, silentRealtime as never);
  const inbox = new NotificationInboxService(prisma, templates, config, pipeline, conversations);
  const contentFilter = new ContentFilterService(config, options.contentWords);
  const messages = new MessageService(
    prisma, authz, conversations, outbox, config, attachments, audit, identity, undefined, contentFilter,
  );
  const approvals = new ApprovalService(
    prisma, authz, conversations, attachments, outbox, audit, identity,
  );
  const reminders = new ReminderService(prisma, notifications, pipeline);
  const calls = new CallService(
    prisma, authz, conversations, outbox, config, identity, audit, new LiveKitTokenIssuer(),
  );
  const storyAudience = new StoryAudienceResolver(prisma);
  const stories = new StoryService(
    prisma, authz, storyAudience, outbox, config, identity, storage, audit, undefined, conversations,
  );
  // PD-41: a story's media must be a stories/ key Stories granted to its author.
  // Specs that make media stories from a synthetic key get the grant POST
  // /stories/media would have recorded; a key Stories never issued (any other
  // prefix, or already granted to someone) is left to be refused.
  const createStory = stories.create.bind(stories);
  stories.create = async (actorId, input, trusted) => {
    const key = input.mediaObjectKey;
    if (key && /^stories\/[^/]+$/.test(key)) {
      await prisma.$executeRaw`
        INSERT INTO chat.story_media_grant (object_key, organization_id, issued_to, mime_type, byte_size)
        SELECT ${key}, s.organization_id, s.id, ${input.mediaMime ?? 'image/png'}, 1 FROM chat.staff s WHERE s.id = ${actorId}::uuid
        ON CONFLICT (object_key) DO NOTHING`.catch(() => undefined);
    }
    return createStory(actorId, input, trusted);
  };
  const storySweeper = new StorySweeper(prisma, config, outbox, storage);
  // PD-72: the announcements service over the same pipeline, resolver and audit writer.
  const announcements = new AnnouncementService(prisma, authz, storyAudience, pipeline, config, identity, audit, new TeacherPayTypesReader(prisma));
  const teacherProfiles = new TeacherProfileService(prisma, authz, identity, storage, audit, undefined, undefined, contentFilter);

  const outboxWorker = new OutboxWorker(prisma, notifications, silentRealtime as never, identity, pipeline);

  return {
    prisma, coverage, scope, identity, authz, conversations, messages, approvals,
    attachments, notifications, reminders, templates, quietHours, calls, pipeline, inbox,
    stories, storyAudience, storySweeper, storage, outboxWorker, announcements,
    teacherProfiles,
    relationships,
    // Exposed so a suite can drive the outbox itself: config for a worker it
    // builds, outbox to enqueue inside its own transaction.
    config, outbox, contentFilter,
    // The same PrismaAuditService the services above were handed, so a suite can
    // assert the audit write's TRANSACTIONAL behaviour against the real writer
    // rather than against a stand-in that cannot roll back.
    audit,
  };
}

/**
 * A super admin (the organization owner). Announcement / story broadcasts to teachers, to everyone and to class groups are
 * the super admin's (owner 2026-12-14): the seeded Operations manager now reaches families only, so a suite that needs
 * an organization-wide publisher uses this one.
 */
export async function seedSuperAdmin(prisma: PrismaService, name = 'sa_seed'): Promise<string> {
  const id = randomUUID();
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`),
    prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, $2, 'super_admin', true)`, id, name),
  ]);
  return id;
}

/**
 * The manager of a department of the given kind ('sales' by default; 'teachers' when the Operations department is already
 * the seed's). Managers of Sales (or any department other than Operations / Teachers) never send announcements.
 */
export async function seedManagerOf(prisma: PrismaService, kind: 'sales' | 'teachers' | 'operations' = 'sales', name = `manager_${kind}`): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, $2, 'manager', true)`, id, name);
  await prisma.$executeRawUnsafe(`insert into chat.department (id, kind, display_name, manager_id) values (gen_random_uuid(), $1, $1, $2::uuid)`, kind, id);
  return id;
}

export interface Scenario {
  ownerId: string;
  otherAdminId: string;
  managerId: string;
  familyId: string;
  parentId: string;
  otherParentId: string;
  teacherId: string;
  newTeacherId: string;
  /** A real, active teacher who teaches NOBODY in this family, so the pair
   *  (unrelatedTeacherId, parentId) has no authorized relationship, and who is
   *  a member of nothing -- the outsider every isolation case needs. Under
   *  PD-7 the relationship no longer opens a direct channel, but it is still
   *  the academy's fact (chat.teacher_parent_authorized) and is still asserted
   *  on its own. A nonexistent id would prove only that unknown ids are denied. */
  unrelatedTeacherId: string;
  learnerId: string;
  /** PD-8: the family's second child (learner_m), also supervised by ownerId. */
  secondLearnerId: string;
  /** PD-8: the Operations department; managerId manages it. */
  departmentId: string;
}

/**
 * Write a teacher <-> learner assignment the way ingestion will.
 *
 * `chat.learner.teacher_id` is the academy's fact and is trigger-guarded
 * (`learner_assignment_is_guarded`, PD-6/OD-04): Chat-side edits are refused.
 * Fixtures are not a Chat-side edit -- they stand in for assignment state that
 * arrives from the academy -- so they open the same gate the future ingestion
 * opens. The setting is transaction-local, which is why the gate and the write
 * have to travel together in one `$transaction`.
 */
export async function withAssignmentGate(
  prisma: PrismaService,
  sql: string,
): Promise<void> {
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`select set_config('chat.syncing_assignment', 'on', true)`),
    prisma.$executeRawUnsafe(sql),
  ]);
}

/**
 * Synthetic fixtures only. Real staff names and schedules must never enter test
 * data (QA gate G-16), so everyone here is admin_a / parent_b / teacher_c.
 */
export async function seed(prisma: PrismaService): Promise<Scenario> {
  const ids = {
    ownerId: randomUUID(),
    otherAdminId: randomUUID(),
    managerId: randomUUID(),
    familyId: randomUUID(),
    parentId: randomUUID(),
    otherParentId: randomUUID(),
    teacherId: randomUUID(),
    newTeacherId: randomUUID(),
    unrelatedTeacherId: randomUUID(),
    learnerId: randomUUID(),
    secondLearnerId: randomUUID(),
    departmentId: randomUUID(),
  };

  await prisma.$executeRawUnsafe(
    `insert into chat.staff (id, name, role, is_active) values
       ('${ids.ownerId}'::uuid, 'admin_a', 'admin', true),
       ('${ids.otherAdminId}'::uuid, 'admin_b', 'admin', true),
       ('${ids.managerId}'::uuid, 'manager_c', 'manager', true)`,
  );
  // chat.learner.teacher_id is a foreign key to chat.teacher since the PR-A
  // identity foundation, so the teachers must exist before the learners do.
  // Active, because these two stand in for provisioned teachers.
  await prisma.$executeRawUnsafe(
    `insert into chat.teacher (id, name, is_active) values
       ('${ids.teacherId}'::uuid, 'teacher_c', true),
       ('${ids.newTeacherId}'::uuid, 'teacher_d', true),
       ('${ids.unrelatedTeacherId}'::uuid, 'teacher_e', true)`,
  );
  await prisma.$executeRawUnsafe(
    `insert into chat.family (id, display_name, owner_id, language)
     values ('${ids.familyId}'::uuid, 'family_x', '${ids.ownerId}'::uuid, 'ar')`,
  );
  await prisma.$executeRawUnsafe(
    `insert into chat.contact (id, family_id, name, role_preset, can_message, is_active) values
       ('${ids.parentId}'::uuid, '${ids.familyId}'::uuid, 'parent_p', 'primary_guardian', true, true),
       ('${ids.otherParentId}'::uuid, '${ids.familyId}'::uuid, 'parent_q', 'authorized_contact', true, true)`,
  );
  await withAssignmentGate(
    prisma,
    `insert into chat.learner (id, family_id, name, teacher_id)
     values ('${ids.learnerId}'::uuid, '${ids.familyId}'::uuid, 'learner_l', '${ids.teacherId}'::uuid)`,
  );
  // A second learner for the reassignment cases. Since PR-A both teachers are
  // resolvable from chat.teacher in their own right, not by appearing here.
  await withAssignmentGate(
    prisma,
    `insert into chat.learner (id, family_id, name, teacher_id)
     values ('${ids.secondLearnerId}'::uuid, '${ids.familyId}'::uuid, 'learner_m', '${ids.newTeacherId}'::uuid)`,
  );
  // PD-8: the organization structure the scope is computed from. manager_c runs
  // Operations; admin_a and admin_b are its supervisors; admin_a supervises
  // both of family_x's children. admin_b is therefore an Operations supervisor
  // with NO charge over this family -- the in-department outsider.
  await prisma.$executeRawUnsafe(
    `insert into chat.department (id, kind, display_name, manager_id)
     values ('${ids.departmentId}'::uuid, 'operations', 'operations', '${ids.managerId}'::uuid)`,
  );
  await prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position) values
       ('${ids.ownerId}'::uuid, chat.default_organization_id(), '${ids.departmentId}'::uuid, 'supervisor'),
       ('${ids.otherAdminId}'::uuid, chat.default_organization_id(), '${ids.departmentId}'::uuid, 'supervisor')`,
  );
  await prisma.$executeRawUnsafe(
    `insert into chat.learner_supervision (learner_id, organization_id, supervisor_id, assigned_by) values
       ('${ids.learnerId}'::uuid, chat.default_organization_id(), '${ids.ownerId}'::uuid, '${ids.managerId}'::uuid),
       ('${ids.secondLearnerId}'::uuid, chat.default_organization_id(), '${ids.ownerId}'::uuid, '${ids.managerId}'::uuid)`,
  );
  return ids;
}

/**
 * PD-8: `supervisorId` supervises `learnerIds`, as the Operations Manager would
 * assign them. Puts the supervisor in their organization's Operations
 * department (created on first use, run by `managerId` when given) and writes
 * chat.learner_supervision -- the facts the staff scope is computed from.
 * For suites that build their own families instead of using `seed()`.
 */
export async function supervise(
  prisma: PrismaService,
  supervisorId: string,
  learnerIds: readonly string[],
  opts: { managerId?: string } = {},
): Promise<string> {
  const [{ organization_id: org }] = await prisma.$queryRawUnsafe<Array<{ organization_id: string }>>(
    `select organization_id::text from chat.staff where id = $1::uuid`,
    supervisorId,
  );
  await prisma.$executeRawUnsafe(
    `insert into chat.department (organization_id, kind, display_name, manager_id)
     values ($1::uuid, 'operations', 'operations', $2::uuid)
     on conflict (organization_id, kind) do nothing`,
    org,
    opts.managerId ?? null,
  );
  if (opts.managerId) {
    await prisma.$executeRawUnsafe(
      `update chat.department set manager_id = $2::uuid where organization_id = $1::uuid and kind = 'operations'`,
      org,
      opts.managerId,
    );
  }
  const [{ id: departmentId }] = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `select id::text from chat.department where organization_id = $1::uuid and kind = 'operations'`,
    org,
  );
  await prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position)
     values ($1::uuid, $2::uuid, $3::uuid, 'supervisor')
     on conflict (staff_id) do nothing`,
    supervisorId,
    org,
    departmentId,
  );
  // Stands in for the Operations Manager's assignment, which these suites
  // never name: the academy's own import gate (PD-42's assigner backstop).
  for (const learnerId of learnerIds) {
    await prisma.$transaction([
      prisma.$executeRawUnsafe(`select set_config('chat.syncing_supervision', 'on', true)`),
      prisma.$executeRawUnsafe(`select set_config('chat.syncing_supervision_source', 'test harness: supervise()', true)`),
      prisma.$executeRawUnsafe(
        `insert into chat.learner_supervision (learner_id, organization_id, supervisor_id)
         values ($1::uuid, $2::uuid, $3::uuid)
         on conflict (learner_id) do update set supervisor_id = excluded.supervisor_id`,
        learnerId,
        org,
        supervisorId,
      ),
    ]);
  }
  return departmentId;
}

/**
 * PD-8 scenario: family_x's second child (learner_m) moves to admin_b, so the
 * family has TWO supervisors, each reaching it through their own child -- and
 * each blind to the other's conversations.
 */
export async function splitFamily(prisma: PrismaService, s: Scenario): Promise<void> {
  await prisma.$executeRawUnsafe(
    `update chat.learner_supervision set supervisor_id = $2::uuid where learner_id = $1::uuid`,
    s.secondLearnerId,
    s.otherAdminId,
  );
}

/**
 * PD-8: every child of family_x moves to `supervisorId` -- what "coverage moved
 * away" used to model. The previous supervisor no longer reaches the family.
 */
export async function moveFamily(prisma: PrismaService, s: Scenario, supervisorId: string): Promise<void> {
  await prisma.$executeRawUnsafe(
    `update chat.learner_supervision set supervisor_id = $2::uuid where learner_id in ($1::uuid, $3::uuid)`,
    s.learnerId,
    supervisorId,
    s.secondLearnerId,
  );
}

/**
 * PD-8: make `backupId` an ACTIVE backup of `primaryId` (both must already be
 * in the same Operations department). Returns the link id. Stands in for the
 * Operations Manager's activation, for suites that used to pin on_duty().
 */
export async function activateBackup(
  prisma: PrismaService,
  primaryId: string,
  backupId: string,
  until: Date | null = null,
): Promise<string> {
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
    // created_at is back-dated too: the rule is "created_at <= the moment asked", and the moment asked comes from the
    // test process's clock, which can trail the database's by a few milliseconds (a race that made suites flaky).
    `insert into chat.supervisor_backup (organization_id, primary_id, backup_id, created_at, activated_at, active_until)
     values (chat.default_organization_id(), $1::uuid, $2::uuid, now() - interval '1 minute', now() - interval '1 second', $3::timestamptz)
     returning id::text as id`,
    primaryId,
    backupId,
    until,
  );
  return rows[0].id;
}

/**
 * A direct teacher <-> parent conversation as the PD-6 window left it.
 *
 * PD-7 (2026-10-14) restored BR-1: neither the API nor the database will
 * create this conversation any more (canOpenDirect refuses, and
 * chat.enforce_direct_conversation_rules raises check_violation on the member
 * INSERT). But the rows PD-6 created still exist in a real database, and the
 * rule for them -- readable history, nothing new accepted -- can only be
 * proven against such a row. So the fixture writes it the one way that
 * bypasses every trigger: `session_replication_role = replica`, LOCAL to one
 * transaction so it cannot leak into a pooled connection. Exactly what the
 * PD-6 code wrote: a direct conversation keyed like getOrCreateDirect, filed
 * under the parent's family, with a parent and a teacher member.
 */
export async function legacyTeacherParentDirect(
  prisma: PrismaService,
  teacherId: string,
  parentId: string,
  familyId: string,
): Promise<string> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`set local session_replication_role = replica`);
    const conv = await tx.conversation.create({
      data: {
        type: 'direct',
        directKey: ConversationService.directKey(teacherId, parentId),
        familyId,
        title: null,
      },
    });
    await tx.conversationMember.createMany({
      data: [
        { conversationId: conv.id, actorId: parentId, actorKind: 'contact', memberRole: 'parent' },
        { conversationId: conv.id, actorId: teacherId, actorKind: 'teacher', memberRole: 'teacher' },
      ],
    });
    return conv.id;
  });
}

/**
 * A direct call still RINGING in a PD-6-era teacher <-> parent conversation
 * (see legacyTeacherParentDirect). chat.enforce_call_participant_rules refuses
 * the participant INSERT under PD-7, so it is written with triggers bypassed
 * for the same reason and in the same transaction-local way. What it proves
 * is the PD-7 rule for a call that was already ringing when the policy
 * changed: it can be ended, never answered.
 */
export async function legacyTeacherParentCall(
  prisma: PrismaService,
  conversationId: string,
  initiatorId: string,
  participants: { teacherId: string; parentId: string },
  familyId: string,
): Promise<string> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`set local session_replication_role = replica`);
    const call = await tx.call.create({
      data: {
        conversationId,
        familyId,
        initiatorId,
        type: 'direct',
        roomName: `jawwid-${conversationId}-${randomUUID()}`,
        status: 'ringing',
      },
    });
    await tx.callParticipant.createMany({
      data: [
        { callId: call.id, actorId: participants.parentId, actorKind: 'contact' },
        { callId: call.id, actorId: participants.teacherId, actorKind: 'teacher' },
      ],
    });
    return call.id;
  });
}

/**
 * PD-14 (2026-10-20): a send never holds a message any more, but the approval
 * queue still decides the messages held BEFORE it. This recreates one: the
 * message is sent, then put back into exactly the state a pre-PD-14 send left
 * it in -- moderation pending, no receipts, never announced as message.created,
 * and a PENDING chat.message_approval row requested by its author.
 */
export async function legacyHeldMessage(
  g: { prisma: PrismaService; messages: MessageService },
  input: { conversationId: string; senderId: string; body?: string },
): Promise<{ id: string; moderation: string; approvalId: string }> {
  const sent = await g.messages.send({
    conversationId: input.conversationId,
    senderId: input.senderId,
    body: input.body ?? `held ${randomUUID()}`,
    clientMessageId: randomUUID(),
  });
  return g.prisma.$transaction(async (tx) => {
    const row = await tx.message.update({ where: { id: sent.id }, data: { moderation: 'pending' } });
    await tx.messageReceipt.deleteMany({ where: { messageId: sent.id } });
    await tx.$executeRaw`
      DELETE FROM chat.outbox_event WHERE type = 'message.created' AND payload->>'messageId' = ${sent.id}`;
    const approval = await tx.messageApproval.create({
      data: {
        organizationId: row.organizationId,
        messageId: sent.id,
        conversationId: input.conversationId,
        requestedBy: input.senderId,
        decision: 'pending',
      },
    });
    return { id: sent.id, moderation: row.moderation, approvalId: approval.id };
  });
}

/**
 * Order matters: children before parents.
 *
 * PD-58: chat.terms_acceptance and chat.legal_document_version are here
 * because their rows are immutable (no DELETE, ever) and the acceptance's
 * account foreign key is ON DELETE RESTRICT: a spec that recorded acceptances
 * could not delete its accounts afterwards, and one that published fixture
 * versions could not remove them. The truncate runs under chat.test_truncate,
 * the only way their guards let it go. The `legal.current.*` configuration
 * rows go in the same transaction: left behind, they would name versions that
 * no longer exist, and every later suite's gated route would answer 503.
 */
export async function truncate(prisma: PrismaService): Promise<void> {
  const sql = `
    truncate chat.story_cta_click, chat.story_view, chat.story_recipient, chat.story_audience, chat.story,
             chat.message_receipt, chat.message_reaction, chat.message_attachment,
             chat.message_hidden_for, chat.message_approval, chat.call_participant,
             chat.call, chat.notification, chat.outbox_event,
             chat.conversation_participant_state, chat.conversation_member,
             chat.message, chat.conversation, chat.learner,
             chat.contact, chat.family, chat.staff, chat.teacher,
             chat.event_log, chat.audit_log, chat.principal_revocation,
             chat.parent_signup_code, chat.parent_signup_failure, chat.student_enrolment,
             chat.payment_refund, chat.invoice, chat.invoice_counter, chat.payment_checkout,
             chat.payment_receipt, chat.payment, chat.payment_request, chat.stripe_event,
             chat.family_instalment, chat.family_billing, chat.parent_file,
             chat.actor_time_zone,
             chat.terms_acceptance, chat.legal_document_version
    restart identity cascade`;
  // A truncate that cannot get its locks is a session another suite left open
  // in a transaction. Waiting for it hangs every later suite at its hook (seen
  // in CI, 2026-10-26); failing after a bounded wait names the blocker instead.
  //
  // A DEADLOCK (40P01) is different: a suite that boots the app starts its
  // background passes at once -- the realtime gateway's revocation confirmer
  // reads chat.principal_revocation, chat.call and chat.call_participant the
  // moment it starts -- and the first beforeEach's truncate takes those tables
  // in another order (super-admin-message-route.spec, G-19 2026-10-29).
  // Postgres rolls the victim back whole, so trying again is safe: a few
  // times, briefly. Nothing else is retried.
  for (let attempt = 1; ; attempt++) {
    try {
      await truncateOnce(prisma, sql);
      // Migration 20261117100000 seeds billing.card_paused = true so that the first deploy with live Stripe
      // keys starts with cards paused. chat.config is not truncated (it holds seeded thresholds), so the row
      // would carry into every suite; the card specs expect the app default (no row = not paused). Remove
      // just that one key; the pause specs set and clear it themselves.
      await prisma.$executeRaw`delete from chat.config where key = 'billing.card_paused'`;
      return;
    } catch (e) {
      if (attempt < TRUNCATE_DEADLOCK_TRIES && /\b40P01\b|deadlock detected/i.test(String((e as Error).message))) {
        await new Promise((r) => setTimeout(r, 100 * attempt));
        continue;
      }
      throw e;
    }
  }
}

const TRUNCATE_DEADLOCK_TRIES = 5;

async function truncateOnce(prisma: PrismaService, sql: string): Promise<void> {
  try {
    await prisma.$transaction([
      prisma.$executeRawUnsafe(`set local lock_timeout = '60s'`),
      // PD-47: chat.work_task and its history refuse TRUNCATE; the CASCADE from
      // chat.staff reaches them, so the harness says it is the harness.
      prisma.$executeRawUnsafe(`select set_config('chat.test_truncate', 'on', true)`),
      prisma.$executeRawUnsafe(sql),
      prisma.$executeRawUnsafe(`delete from chat.config where key like 'legal.current.%'`),
    ]);
  } catch (e) {
    if (!/lock timeout/i.test(String((e as Error).message))) throw e;
    const blockers = await prisma.$queryRawUnsafe<Array<{ pid: number; state: string; age: string; query: string }>>(
      `select pid, state, (now() - xact_start)::text as age, left(query, 300) as query
         from pg_stat_activity
        where datname = current_database() and pid <> pg_backend_pid() and xact_start is not null
        order by xact_start`,
    );
    throw new Error(`truncate could not lock its tables within 60 s; open transactions: ${JSON.stringify(blockers)}`);
  }
}
