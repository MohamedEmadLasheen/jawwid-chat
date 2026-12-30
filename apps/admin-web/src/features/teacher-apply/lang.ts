import { useSyncExternalStore } from 'react'

/** The public application pages: Arabic (default, RTL) or English (LTR). The choice is remembered on this device. */
export type ApplyLang = 'ar' | 'en'
const KEY = 'jawwid.apply.lang'
const listeners = new Set<() => void>()

function read(): ApplyLang {
  try {
    const q = new URLSearchParams(window.location.search).get('lang')
    if (q === 'en' || q === 'ar') return q
    const v = window.localStorage.getItem(KEY)
    if (v === 'en' || v === 'ar') return v
  } catch {
    /* private mode */
  }
  return 'ar'
}

let current: ApplyLang = typeof window === 'undefined' ? 'ar' : read()

export const getApplyLang = (): ApplyLang => current

export function setApplyLang(next: ApplyLang): void {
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

/** Test helper: back to what the device remembers. */
export function resetApplyLang(): void {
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
