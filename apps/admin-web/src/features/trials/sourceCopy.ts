import type { Pair } from '../teachers/copy'

/** Where a new student came from, as the records say (never guessed). Shared by the board, the entered list and the statistics. */
export type StudentSource = 'trial' | 'transferred' | 'trial_unpaid' | 'entered'

export const SRC = {
  /** On the trial board: every card there came from a trial lesson, paid or not. */
  trialAny: {
    label: { en: 'From a trial lesson', ar: 'من حصة تجريبية' },
    hint: { en: 'A trial lesson that succeeded; the family subscribed through Sales.', ar: 'حصة تجريبية نجحت واشترك أهلها عن طريق المبيعات.' },
  },
  /** In the statistics: the headline kind. */
  trial: {
    label: { en: 'From a trial lesson, paid', ar: 'من حصة تجريبية ودفعوا' },
    hint: { en: 'A trial lesson that succeeded, subscribed through Sales, and a payment is recorded.', ar: 'حصة تجريبية نجحت واشتركوا عن طريق المبيعات ومسجّل لهم دفع.' },
  },
  trial_unpaid: {
    label: { en: 'From a trial lesson, not paid yet', ar: 'من حصة تجريبية ولم يدفعوا بعد' },
    hint: { en: 'Subscribed through Sales but no payment is recorded yet. Not in the main number.', ar: 'اشتركوا عن طريق المبيعات ولا يوجد دفع مسجّل. غير محسوبين في الرقم الأساسي.' },
  },
  transferred: {
    label: { en: 'Transferred', ar: 'منقول من النظام القديم' },
    hint: { en: 'Already a student with lessons in the old system, moved over with the package they had left.', ar: 'طالب كان عنده حصص في النظام القديم، اتنقل ومعاه باقته المتبقية.' },
  },
  entered: {
    label: { en: 'Entered by hand, source not recorded', ar: 'أُدخل يدويًا، المصدر غير مسجّل' },
    hint: { en: 'Entered by a supervisor with no carried-over package: the record cannot say whether moved or new.', ar: 'أدخله مشرف يدويًا بدون باقة منقولة: السجل لا يقول هل هو منقول أم جديد.' },
  },
  mixed: {
    label: { en: 'Transferred and entered', ar: 'منقول ومُدخل يدويًا' },
    hint: { en: 'Some children carry a package from the old system, some do not.', ar: 'بعض الأطفال معهم باقة من النظام القديم وبعضهم لا.' },
  },
} satisfies Record<string, { label: Pair; hint: Pair }>

export const SOURCE_TONE = { trial: 'ok', trial_unpaid: 'waiting', transferred: 'info', entered: 'neutral', mixed: 'info' } as const
