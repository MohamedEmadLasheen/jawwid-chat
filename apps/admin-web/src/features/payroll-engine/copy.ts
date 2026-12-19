export { useCopy, type Pair } from '@/features/organization/copy'

/** Payroll engine (PD-82): the advances tab of the teacher file. Arabic first; every string in both languages. */
export const A = {
  tab: { ar: 'السلف', en: 'Advances' },
  title: { ar: 'السلف', en: 'Advances' },
  hint: { ar: 'سلفة بمبلغ وقسط شهري. يُخصم القسط تلقائيًا من قسيمة كل شهر عند اعتمادها، ويُحسب الباقي لك.', en: 'An advance has an amount and a monthly installment. The installment is taken from each month\'s payslip when it is approved, and the balance is worked out for you.' },
  empty: { ar: 'لا توجد سلف لهذا المعلم.', en: 'No advances for this teacher.' },
  add: { ar: 'إضافة سلفة', en: 'Add an advance' },
  amount: { ar: 'مبلغ السلفة', en: 'Advance amount' },
  installment: { ar: 'القسط الشهري', en: 'Monthly installment' },
  startMonth: { ar: 'أول شهر للخصم', en: 'First month to take it' },
  note: { ar: 'ملاحظة', en: 'Note' },
  save: { ar: 'حفظ', en: 'Save' },
  saving: { ar: 'جارٍ الحفظ…', en: 'Saving…' },
  remove: { ar: 'حذف السلفة', en: 'Delete the advance' },
  removing: { ar: 'جارٍ الحذف…', en: 'Deleting…' },
  amountHint: { ar: 'أرقام حتى خانتين عشريتين. القسط لا يزيد على السلفة.', en: 'Numbers with up to two decimals. The installment is not more than the advance.' },
  amountBad: { ar: 'اكتب مبلغًا أكبر من صفر بخانتين عشريتين كحد أقصى.', en: 'Type an amount above zero with at most two decimals.' },
  installmentBad: { ar: 'القسط لا يزيد على مبلغ السلفة.', en: 'The installment cannot be more than the advance.' },
  noTerms: { ar: 'سجّل شروط مرتب المعلم أولًا: السلفة بعملة المرتب.', en: 'Record the teacher\'s pay terms first: the advance is in the salary currency.' },
  // "سلفة 5000، اتخصم 1000، باقي 4000"
  summary: { ar: 'سلفة {amount}، اتخصم {taken}، باقي {remaining}', en: 'Advance {amount}, taken {taken}, remaining {remaining}' },
  installmentLine: { ar: 'القسط {amount} شهريًا من {month}', en: 'Installment {amount} a month from {month}' },
  paidOff: { ar: 'سُدّدت بالكامل', en: 'Paid off' },
  takenIn: { ar: 'خُصم في {month}: {amount}', en: 'Taken in {month}: {amount}' },
  total: { ar: 'الباقي على المعلم', en: 'Still owed by the teacher' },
} as const
