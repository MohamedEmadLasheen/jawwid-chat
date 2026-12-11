import { useQuery } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { lessonPanelApi, lessonPanelKeys, type CountingAction, type ReasonWords } from './api'

/**
 * The reasons are the server's table (chat.lesson_reason, GET /lesson-reasons); no screen keeps a list or a label of its own.
 * A reason is shown in the reader's language from the words the table carries, and a code never reaches the screen.
 */
const FIVE_MINUTES = 5 * 60_000

export function useAbsenceReasons(side: 'student' | 'teacher', enabled = true) {
  return useQuery({
    queryKey: lessonPanelKeys.absenceReasons(side, false),
    queryFn: () => lessonPanelApi.absenceReasons(side),
    staleTime: FIVE_MINUTES,
    enabled,
  })
}

export function useCountingReasons(action: CountingAction) {
  return useQuery({
    queryKey: lessonPanelKeys.countingReasons(action),
    queryFn: () => lessonPanelApi.countingReasons(action),
    staleTime: FIVE_MINUTES,
  })
}

/** The words of a reason in the reader's language. */
export function reasonWords(r: ReasonWords | null | undefined, locale: string): string {
  if (!r) return ''
  return locale === 'ar' ? r.labelAr : r.labelEn
}

/** The words of a recorded absence reason from either side (a record names its own side only by who filed it). */
export function useAnyReasonLookup(): (code: string | null | undefined) => string {
  const student = useReasonLookup('student')
  const teacher = useReasonLookup('teacher')
  return (code) => student(code) || teacher(code)
}

/**
 * The words of a RECORDED reason code -- a retired one too -- for a screen that names old records. Empty until the table has
 * loaded and for a code it does not know: a raw code is never shown.
 */
export function useReasonLookup(side: 'student' | 'teacher'): (code: string | null | undefined) => string {
  const { locale } = useI18n()
  const q = useQuery({
    queryKey: lessonPanelKeys.absenceReasons(side, true),
    queryFn: () => lessonPanelApi.absenceReasons(side, true),
    staleTime: FIVE_MINUTES,
  })
  const byCode = new Map((q.data?.reasons ?? []).map((r) => [r.code, r]))
  return (code) => (code ? reasonWords(byCode.get(code), locale) : '')
}
