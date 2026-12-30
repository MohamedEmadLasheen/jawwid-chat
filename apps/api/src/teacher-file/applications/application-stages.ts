/**
 * PD-92: the stages of a teacher application and who may make each move. Pure: the service and the tests share it.
 *
 *   received -> first_interview -> second_interview (may be skipped) -> training (only if needed) -> probation -> contract
 *   rejected: from any stage that is not already final (contract, rejected).
 *
 * "Accepting" (the move after the interviews into training or probation), confirming the contract and rejecting are the
 * Teachers manager's (and the super admin's). Everything else is also open to the members of the Teachers department.
 */
export const STAGES = ['received', 'practical_task', 'first_interview', 'second_interview', 'training', 'management_meeting', 'probation', 'contract', 'rejected'] as const;
export type Stage = (typeof STAGES)[number];

/** PD-99: a subject is a key of chat.teacher_subject (the twelve built-in ones, plus the ones staff add); see application-subjects.ts. */
export type Subject = string;

export const STAGE_LABEL_AR: Record<Stage, string> = {
  received: 'في انتظار المراجعة',
  practical_task: 'المهمة العملية',
  first_interview: 'في انتظار الانترفيو الأول',
  second_interview: 'الانترفيو الثاني',
  training: 'تحت التدريب',
  management_meeting: 'لقاء الإدارة',
  probation: 'تحت الاختبار',
  contract: 'تم التعاقد',
  rejected: 'لم يتم القبول',
};

/** PD-95: the staff-hiring circle's own wording for two stages; the rest is shared. */
export const HIRING_STAGE_LABEL_AR: Record<Stage, string> = {
  ...STAGE_LABEL_AR,
  practical_task: 'المهمة العملية',
  first_interview: 'الانترفيو الأول',
  contract: 'العقد',
};

/** The stages the applicant sees as a line (rejected is shown on its own). */
export const TRACK: readonly Stage[] = ['received', 'first_interview', 'second_interview', 'training', 'probation', 'contract'];

/** PD-95: every stage in order, with the management meeting (لقاء الإدارة) before the test period. */
export const TRACK_ALL: readonly Stage[] = ['received', 'first_interview', 'second_interview', 'training', 'management_meeting', 'probation', 'contract'];

/**
 * The line one applicant sees. A hiring EMPLOYEE sees every stage; a hiring MANAGER has no management meeting (it is for
 * employees only). A teacher sees it only when their application has reached it (it is chosen per teacher).
 */
/**
 * PD-96 (2026-12-29): staff hiring has its own line. The practical task is a stage of its own BEFORE the first interview, and the
 * second interview is not a default step: it is on the line only for an applicant it was added for (reached or current).
 */
export function hiringTrack(level: HiringLevel | null, withSecondInterview: boolean): readonly Stage[] {
  const all: Stage[] = ['received', 'practical_task', 'first_interview'];
  if (withSecondInterview) all.push('second_interview');
  all.push('training');
  if (level !== 'manager') all.push('management_meeting');
  all.push('probation', 'contract');
  return all;
}

export function trackFor(circle: 'teacher' | 'hiring', level: HiringLevel | null, reachedMeeting: boolean, withSecondInterview = false): readonly Stage[] {
  if (circle === 'hiring') return hiringTrack(level, withSecondInterview);
  return reachedMeeting ? TRACK_ALL : TRACK;
}

/** Stages whose entry creates the teacher account (the first one reached). */
export const ACCOUNT_STAGES: readonly Stage[] = ['training', 'probation'];

export type MoveWho = 'member' | 'manager';

/** Who may move from `from` to `to`; null when the move does not exist. */
export function moveRule(from: Stage, to: Stage): MoveWho | null {
  if (from === 'contract' || from === 'rejected') return null;
  if (to === 'rejected') return 'manager';
  switch (from) {
    case 'received':
      return to === 'first_interview' ? 'member' : null;
    case 'first_interview':
      if (to === 'second_interview') return 'member';
      return to === 'training' || to === 'probation' || to === 'management_meeting' ? 'manager' : null;
    case 'second_interview':
      return to === 'training' || to === 'probation' || to === 'management_meeting' ? 'manager' : null;
    case 'training':
      // PD-95: the owner's meeting is optional and chosen per teacher; asking for it is as open as moving on to probation.
      return to === 'probation' || to === 'management_meeting' ? 'member' : null;
    case 'management_meeting':
      // Held (or skipped) by the owner; the way on to the test period is an acceptance, so the Teachers manager's.
      return to === 'probation' ? 'manager' : null;
    case 'probation':
      return to === 'contract' ? 'manager' : null;
    default:
      return null;
  }
}

/** The moves open to someone (manager = also the manager's), for the buttons. */
export function movesFrom(from: Stage, manager: boolean): Stage[] {
  return STAGES.filter((to) => {
    const who = moveRule(from, to);
    return who !== null && (who === 'member' || manager);
  });
}

export const INTERVIEW_STAGES: readonly Stage[] = ['first_interview', 'second_interview'];


// ---------------------------------------------------------------------------------------------------------------------
// PD-95: staff hiring ("وظائف جَوِّد"). Same stages, different authority.
//
//   received > first_interview (with the practical task) > second_interview (may be skipped) > training (only if needed)
//   > management_meeting (employees only) > probation (starts work, no fixed length) > contract
//
//   'dept'  the manager of the job's department (the super admin too)
//   'owner' the super admin alone: final acceptance (entering probation, the contract) and any rejection after the meeting.
//
// An EMPLOYEE always passes through the management meeting (the owner may skip it, which is a move from it to probation);
// a department MANAGER applicant has none and goes from the interviews/training straight to probation, which only the owner does.
// ---------------------------------------------------------------------------------------------------------------------
export type HiringLevel = 'employee' | 'manager';
export type HiringWho = 'dept' | 'owner';

export function hiringMoveRule(from: Stage, to: Stage, level: HiringLevel): HiringWho | null {
  if (from === 'contract' || from === 'rejected') return null;
  if (to === 'rejected') return from === 'management_meeting' || from === 'probation' ? 'owner' : 'dept';
  const employee = level === 'employee';
  switch (from) {
    case 'received':
      // The practical task comes first; going straight to the interview stays possible (the way it was before 2026-12-29).
      return to === 'practical_task' || to === 'first_interview' ? 'dept' : null;
    case 'practical_task':
      // Once the answer is approved the first interview is set right away. Rejection is handled above.
      return to === 'first_interview' ? 'dept' : null;
    case 'first_interview':
      if (to === 'second_interview' || to === 'training') return 'dept';
      if (to === 'management_meeting') return employee ? 'dept' : null;
      return to === 'probation' && !employee ? 'owner' : null;
    case 'second_interview':
      if (to === 'training') return 'dept';
      if (to === 'management_meeting') return employee ? 'dept' : null;
      return to === 'probation' && !employee ? 'owner' : null;
    case 'training':
      if (to === 'management_meeting') return employee ? 'dept' : null;
      return to === 'probation' && !employee ? 'owner' : null;
    case 'management_meeting':
      return to === 'probation' && employee ? 'owner' : null;
    case 'probation':
      return to === 'contract' ? 'owner' : null;
    default:
      return null;
  }
}

export function hiringMovesFrom(from: Stage, level: HiringLevel, owner: boolean): Stage[] {
  return STAGES.filter((to) => {
    const who = hiringMoveRule(from, to, level);
    return who !== null && (who === 'dept' || owner);
  });
}
