/**
 * PD-92: the stages of a teacher application and who may make each move. Pure: the service and the tests share it.
 *
 *   received -> first_interview -> second_interview (may be skipped) -> training (only if needed) -> probation -> contract
 *   rejected: from any stage that is not already final (contract, rejected).
 *
 * "Accepting" (the move after the interviews into training or probation), confirming the contract and rejecting are the
 * Teachers manager's (and the super admin's). Everything else is also open to the members of the Teachers department.
 */
export const STAGES = ['received', 'first_interview', 'second_interview', 'training', 'probation', 'contract', 'rejected'] as const;
export type Stage = (typeof STAGES)[number];

export const SUBJECTS = ['quran', 'arabic', 'math', 'english', 'science'] as const;
export type Subject = (typeof SUBJECTS)[number];

export const STAGE_LABEL_AR: Record<Stage, string> = {
  received: 'في انتظار المراجعة',
  first_interview: 'في انتظار الانترفيو الأول',
  second_interview: 'الانترفيو الثاني',
  training: 'تحت التدريب',
  probation: 'تحت الاختبار',
  contract: 'تم التعاقد',
  rejected: 'لم يتم القبول',
};

/** The stages the applicant sees as a line (rejected is shown on its own). */
export const TRACK: readonly Stage[] = ['received', 'first_interview', 'second_interview', 'training', 'probation', 'contract'];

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
      return to === 'training' || to === 'probation' ? 'manager' : null;
    case 'second_interview':
      return to === 'training' || to === 'probation' ? 'manager' : null;
    case 'training':
      return to === 'probation' ? 'member' : null;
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
