import { useI18n } from '@/core/i18n/I18nProvider'
import { THEME_CHOICES, useTheme, type ThemeChoice } from '@/core/theme/theme'
import { Icon, type IconName } from './Icon'

const WORDS: Record<ThemeChoice, { en: string; ar: string }> = {
  light: { en: 'Light', ar: 'فاتح' },
  dark: { en: 'Dark', ar: 'داكن' },
  auto: { en: 'Auto', ar: 'تلقائي' },
}
const TITLE = { en: 'Appearance', ar: 'المظهر' }
const ICON: Record<ThemeChoice, IconName> = { light: 'sun', dark: 'moon', auto: 'screen' }

/**
 * Light, Dark or Auto in one icon button at the top of the sidebar: each tap moves to the next
 * (فاتح ← داكن ← تلقائي). The tooltip and the accessible name say the current choice.
 */
export function ThemeToggle({ className = 'tool-btn' }: { className?: string }) {
  const { locale } = useI18n()
  const [choice, setChoice] = useTheme()
  const next = THEME_CHOICES[(THEME_CHOICES.indexOf(choice) + 1) % THEME_CHOICES.length]!
  const label = `${TITLE[locale]}: ${WORDS[choice][locale]}`
  return (
    <button type="button" className={className} onClick={() => setChoice(next)} title={label} aria-label={label} data-choice={choice}>
      <Icon name={ICON[choice]} size={18} />
    </button>
  )
}
