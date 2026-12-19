/**
 * PD-19 second amendment (2026-10-22): which conversations' calls are GROUP
 * calls, and so where the super admin may take a seat without membership.
 *
 * The integration half (call-staff-group-chats.spec.ts) proves the database
 * accepts these calls; this file pins the pure rule, and that C-4's set did not
 * grow with it.
 */
import { CommErrorCode } from '@platform/errors';
import {
  ConversationType,
  GROUP_CALL_CONVERSATION_TYPES,
  GROUP_CONVERSATION_TYPES,
} from '@communication/contracts/vocab';
import { admin, authzWithOnDuty, manager, teacher } from '../../support/fixtures';

const authz = authzWithOnDuty();
const superAdmin = admin('super-1', 'super_admin');
const others = [{ actorId: 'teacher-1' }, { actorId: 'admin-1' }, { actorId: 'manager-9' }];

describe('GROUP_CALL_CONVERSATION_TYPES', () => {
  it('is the family-facing groups plus the trial group, the supervision conversation, the department room and the staff group -- nothing else', () => {
    expect([...GROUP_CALL_CONVERSATION_TYPES].sort()).toEqual(
      [
        ConversationType.STUDENT_GROUP,
        ConversationType.CLASS_GROUP,
        ConversationType.FAMILY_GROUP,
        ConversationType.TRIAL_GROUP,
        ConversationType.TEACHER_SUPERVISION,
        ConversationType.DEPARTMENT_ROOM,
        ConversationType.STAFF_GROUP,
      ].sort(),
    );
  });

  it('did not widen C-4: admin presence is still keyed on the family-facing groups only', () => {
    expect([...GROUP_CONVERSATION_TYPES].sort()).toEqual(
      [ConversationType.STUDENT_GROUP, ConversationType.CLASS_GROUP, ConversationType.FAMILY_GROUP].sort(),
    );
  });
});

describe('canStartCallAsParticipant -- a staff actor who may open the conversation is seated (PD-69)', () => {
  it.each([
    ConversationType.TRIAL_GROUP,
    ConversationType.TEACHER_SUPERVISION,
    ConversationType.STUDENT_GROUP,
    ConversationType.DEPARTMENT_ROOM,
    ConversationType.DIRECT,
    ConversationType.OFFICIAL,
  ])('ALLOWS the super admin, a manager and a supervisor in %s without being a participant', (type) => {
    for (const actor of [superAdmin, manager('manager-2'), admin('admin-2', 'admin')]) {
      expect(authz.canStartCallAsParticipant(actor, others, { type }).allowed).toBe(true);
    }
  });

  it('a participant is always allowed', () => {
    expect(authz.canStartCallAsParticipant(teacher('teacher-1'), others, { type: ConversationType.DIRECT }).allowed).toBe(true);
  });

  it('a teacher or a parent who is not a participant is never seated: they call only where they are a member', () => {
    for (const actor of [teacher('teacher-2'), { actorId: 'parent-2', kind: 'contact' as const }]) {
      const d = authz.canStartCallAsParticipant(actor, others, { type: ConversationType.TRIAL_GROUP });
      expect(d).toEqual(expect.objectContaining({ allowed: false, code: CommErrorCode.NOT_CONVERSATION_MEMBER }));
    }
  });
});
