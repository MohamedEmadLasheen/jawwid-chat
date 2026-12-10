/**
 * The server's reason table as a test fixture (GET /lesson-reasons): the five absence reasons of each side, as the table
 * seeds them, and the supervisor's counting reasons. Synthetic labels; a test that needs another list builds its own.
 */
export interface ReasonFixture { code: string; labelAr: string; labelEn: string; requiresText: boolean; isActive?: boolean }

export const ABSENCE_REASONS: ReasonFixture[] = [
  { code: 'travel', labelEn: 'Travel', labelAr: 'سفر', requiresText: false },
  { code: 'illness', labelEn: 'Illness', labelAr: 'مرض', requiresText: false },
  { code: 'exams', labelEn: 'Exams', labelAr: 'امتحانات', requiresText: false },
  { code: 'emergency', labelEn: 'An emergency', labelAr: 'ظرف طارئ', requiresText: false },
  { code: 'other', labelEn: 'Other', labelAr: 'أخرى', requiresText: true },
]

export const COUNTING_REASONS: ReasonFixture[] = [
  { code: 'agreed_with_family', labelEn: 'Agreed with the family', labelAr: 'اتفاق مع الأسرة', requiresText: false },
  { code: 'technical_fault', labelEn: 'A technical fault', labelAr: 'عطل تقني', requiresText: false },
  { code: 'other_counting', labelEn: 'Another reason', labelAr: 'سبب آخر', requiresText: true },
]

/** The JSON the route answers with for a request URL, or null when it is not the reasons route. */
export function reasonsAnswer(url: string): unknown | null {
  if (!/\/lesson-reasons(\?|$)/.test(url)) return null
  if (/kind=counting/.test(url)) return { kind: 'counting', reasons: COUNTING_REASONS }
  return { side: /side=teacher/.test(url) ? 'teacher' : 'student', reasons: ABSENCE_REASONS }
}
