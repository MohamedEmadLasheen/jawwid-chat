import { Link, Navigate, useParams } from 'react-router-dom'
import { useMediaQuery } from '@/shared/hooks/useMediaQuery'
import { Icon } from '@/shared/components/Icon'
import { PageHeader } from '@/shared/components/PageHeader'
import { LoadingState } from '@/shared/components/States'
import { ForbiddenPage } from '@/app/ForbiddenPage'
import { useDocumentTitle } from '@/features/admin/common'
import { useText, type Bilingual } from '@/features/admin/copy'
import { AppUpdateCard } from '@/features/app-update/AppUpdateCard'
import { HiringStageBarCard } from '@/features/hiring-stage-bar/HiringStageBarCard'
import { FinanceSettingsPanel } from '@/features/finance-settings/FinanceSettingsPage'
import { SettingsTab } from '@/features/payments/SettingsTab'
import { ContactShieldPanel } from '@/features/contact-shield/ContactShieldSettings'
import { GreetingsPanel } from './greetings'
import { useAllowedSettingsSections } from './hooks'
import { SETTINGS_PATH, settingsSectionPath, type SettingsSection, type SettingsSectionKey } from './sections'
import './settings.css'

const S = {
  title: { en: 'Settings', ar: 'الإعدادات' },
  subtitle: { en: 'Pick a section. Each one is for one thing.', ar: 'اختار القسم اللي عايز تعدّله. كل قسم لحاجة واحدة.' },
  sections: { en: 'Settings sections', ar: 'أقسام الإعدادات' },
  back: { en: 'All settings', ar: 'كل الإعدادات' },
} satisfies Record<string, Bilingual>

/** What each section shows. Every one reuses the screen that already changes that setting, so permissions and saved values are untouched. */
function SectionBody({ sectionKey }: { sectionKey: SettingsSectionKey }) {
  switch (sectionKey) {
    case 'app-update':
      return <div className="fin"><AppUpdateCard /></div>
    case 'app-top-bars':
      return <div className="fin"><HiringStageBarCard /></div>
    case 'finance':
      return <FinanceSettingsPanel />
    case 'payments':
      return <SettingsTab />
    case 'contact-shield':
      return <ContactShieldPanel />
    case 'greetings':
      return <GreetingsPanel />
  }
}

/**
 * الإعدادات: a phone shows a simple list of sections and a tap opens one; a laptop shows the sections on the side with the
 * open one beside them. The address says which section is open (`/settings/finance`); an address that is not one of THIS
 * person's sections goes back to their list.
 */
export function SettingsPage() {
  const tx = useText()
  const { section } = useParams()
  const { sections, ready } = useAllowedSettingsSections()
  const wide = useMediaQuery('(min-width: 1024px)')
  const current = sections.find((s) => s.key === section)
  useDocumentTitle(tx(current?.label ?? S.title))

  if (!ready) return <div className="page"><div className="page__inner"><LoadingState /></div></div>
  if (sections.length === 0) {
    return <ForbiddenPage />
  }
  if (section && !current) return <Navigate to={SETTINGS_PATH} replace />
  if (!section && wide) return <Navigate to={settingsSectionPath(sections[0]!.key)} replace />

  const showList = wide || !current
  return (
    <div className="page set-page">
      <div className="page__inner">
        <PageHeader
          title={tx(current && !wide ? current.label : S.title)}
          back={current && !wide ? { to: SETTINGS_PATH, label: tx(S.back) } : undefined}
          subtitle={current && !wide ? tx(current.purpose) : tx(S.subtitle)}
        />
        <div className={`set-layout${wide ? ' set-layout--wide' : ''}`}>
          {showList && <SectionList sections={sections} current={current?.key} />}
          {current && (
            <section className="set-content" aria-labelledby="set-content-title" data-section={current.key}>
              {wide && (
                <header className="set-content__head">
                  <h2 id="set-content-title" className="set-content__title">{tx(current.label)}</h2>
                  <p className="set-content__purpose">{tx(current.purpose)}</p>
                </header>
              )}
              <SectionBody sectionKey={current.key} />
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

function SectionList({ sections, current }: { sections: SettingsSection[]; current: SettingsSectionKey | undefined }) {
  const tx = useText()
  return (
    <nav className="set-nav" aria-label={tx(S.sections)}>
      <ul className="set-nav__list">
        {sections.map((s) => (
          <li key={s.key}>
            <Link to={settingsSectionPath(s.key)} className={`set-item${s.key === current ? ' set-item--on' : ''}`} aria-current={s.key === current ? 'page' : undefined}>
              <span className="set-item__icon" aria-hidden="true"><Icon name={s.icon} size={20} /></span>
              <span className="set-item__text">
                <span className="set-item__name">{tx(s.label)}</span>
                <span className="set-item__purpose">{tx(s.purpose)}</span>
              </span>
              <span className="set-item__go" aria-hidden="true"><Icon name="caretLeft" size={18} /></span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
