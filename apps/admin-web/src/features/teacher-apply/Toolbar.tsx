import { useEffect, useState } from 'react'
import { applyTheme, readTheme } from '@/core/theme/theme'
import { setApplyLang, useApplyLang } from './lang'

const THEME_KEY = 'jawwid.theme'
const prefersDark = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches

/** Light or dark as it shows right now: the saved choice, else what the phone is set to. */
function effectiveDark(): boolean {
  const c = readTheme()
  return c === 'dark' || (c === 'auto' && prefersDark())
}

/** Language (Arabic/English) and light/dark for every public application page. The choices are kept on this device. */
export function Toolbar() {
  const lang = useApplyLang()
  const [dark, setDark] = useState(effectiveDark)
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    const on = () => setDark(effectiveDark())
    mq?.addEventListener?.('change', on)
    return () => mq?.removeEventListener?.('change', on)
  }, [])
  const en = lang === 'en'
  const toggleTheme = () => {
    const next = dark ? 'light' : 'dark'
    applyTheme(next)
    try {
      window.localStorage.setItem(THEME_KEY, next)
    } catch {
      /* private mode: the choice lasts for this visit */
    }
    setDark(!dark)
  }
  return (
    <div className="ap-tools" role="group" aria-label={en ? 'Display settings' : 'إعدادات العرض'}>
      <button type="button" className="ap-tool" lang={en ? 'ar' : 'en'} onClick={() => setApplyLang(en ? 'ar' : 'en')} aria-label={en ? 'العربية' : 'English'}>
        {en ? 'العربية' : 'English'}
      </button>
      <button type="button" className="ap-tool" aria-pressed={dark} onClick={toggleTheme} aria-label={en ? (dark ? 'Switch to light mode' : 'Switch to dark mode') : dark ? 'الوضع الفاتح' : 'الوضع الغامق'}>
        <span aria-hidden="true">{dark ? '☀' : '☾'}</span> {en ? (dark ? 'Light' : 'Dark') : dark ? 'فاتح' : 'غامق'}
      </button>
    </div>
  )
}
