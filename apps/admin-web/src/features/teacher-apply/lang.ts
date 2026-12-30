import { useSyncExternalStore } from 'react'

/** The public application pages: Arabic (default, RTL) or English (LTR). The choice is remembered on this device. */
export type ApplyLang = 'ar' | 'en'
const KEY = 'jawwid.apply.lang'
const listeners = new Set<() => void>()

/**
 * PD-101: the forms of teachers who work with non-Arabs (Quran, Arabic, Islamic Studies) and of English teachers are in English.
 * The language is chosen for the applicant (not remembered on the device); one they pick by hand always wins.
 */
const AUDIENCE_SUBJECTS = ['quran', 'arabic', 'islamic_studies']
export const formWantsEnglish = (subject?: string | null, audience?: string | null): boolean =>
  subject === 'english' || (!!subject && AUDIENCE_SUBJECTS.includes(subject) && audience === 'non_arabs')
const linkWantsEnglish = (path: string): boolean => {
  const m = /^\/apply\/subjects\/([a-z0-9_]+)(?:\/(arabs|non-arabs))?\/?$/.exec(path)
  return !!m && formWantsEnglish(m[1], m[2] === 'non-arabs' ? 'non_arabs' : null)
}

let manual = false // the applicant used the language button (or the address says ?lang=): nothing switches it for them any more
let autoBefore: ApplyLang | null = null // set while the page is in English only because of the form; the language to go back to

function remembered(): ApplyLang {
  try {
    const v = window.localStorage.getItem(KEY)
    if (v === 'en' || v === 'ar') return v
  } catch {
    /* private mode */
  }
  return 'ar'
}

function read(): ApplyLang {
  try {
    const q = new URLSearchParams(window.location.search).get('lang')
    if (q === 'en' || q === 'ar') {
      manual = true
      return q
    }
  } catch {
    /* private mode */
  }
  if (linkWantsEnglish(window.location.pathname)) {
    autoBefore = remembered()
    return 'en'
  }
  return remembered()
}

let current: ApplyLang = typeof window === 'undefined' ? 'ar' : read()

export const getApplyLang = (): ApplyLang => current

/** The applicant's own choice (the language button): remembered on this device, and never overridden by the form again. */
export function setApplyLang(next: ApplyLang): void {
  manual = true
  autoBefore = null
  if (next === current) return
  current = next
  try {
    window.localStorage.setItem(KEY, next)
  } catch {
    /* private mode */
  }
  applyDocument()
  listeners.forEach((l) => l())
}

/** The form asks for English (not remembered). Does nothing once the applicant chose a language themselves. */
export function autoApplyLang(): void {
  if (manual || current === 'en') return
  autoBefore = current
  current = 'en'
  applyDocument()
  listeners.forEach((l) => l())
}

/** The form no longer asks for English: back to the language the page was in, but only if it was switched for the applicant. */
export function revertAutoApplyLang(): void {
  if (manual || autoBefore === null) return
  const back = autoBefore
  autoBefore = null
  if (back === current) return
  current = back
  applyDocument()
  listeners.forEach((l) => l())
}

/** Test helper: back to what the device remembers. */
export function resetApplyLang(): void {
  manual = false
  autoBefore = null
  current = read()
  applyDocument()
  listeners.forEach((l) => l())
}

export function applyDocument(): void {
  if (typeof document === 'undefined') return
  document.documentElement.lang = current
  document.documentElement.dir = current === 'ar' ? 'rtl' : 'ltr'
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useApplyLang(): ApplyLang {
  return useSyncExternalStore(subscribe, getApplyLang, () => 'ar')
}

export const isEn = (): boolean => current === 'en'

/** The locale the dates are written in (Latin digits either way). */
export const dateLocale = (): string => (current === 'en' ? 'en-GB-u-nu-latn' : 'ar-u-nu-latn')
