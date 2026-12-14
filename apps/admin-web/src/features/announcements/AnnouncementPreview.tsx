import { Icon } from '@/shared/components/Icon'
import { useText } from '@/features/admin/copy'
import { westernDigits } from '@/features/chat/chatView'
import type { Bilingual } from './api'
import { A } from './copy'

/**
 * What the recipient sees, once per language: the lock-screen push and the
 * card in the in-app inbox. Each is laid out in ITS language's direction
 * whatever the operator's, and shows Western digits as the app does (DD-09).
 */
export function AnnouncementPreview({ title, body }: { title: Bilingual; body: Bilingual }) {
  const tx = useText()
  const arOn = Boolean(title.ar.trim() || body.ar.trim())
  const enOn = Boolean(title.en.trim() || body.en.trim())
  return (
    <section className="ann-preview" aria-label={tx(A.previewTitle)}>
      <h3 className="ann-preview__heading">{tx(A.previewTitle)}</h3>
      {(arOn || !enOn) && <PreviewLang lang="ar" label={tx(A.langAr)} title={title.ar} body={body.ar} />}
      {enOn && <PreviewLang lang="en" label={tx(A.langEn)} title={title.en} body={body.en} />}
      {arOn !== enOn && <p className="field__hint">{tx(A.previewOneLanguage)}</p>}
    </section>
  )
}

function PreviewLang({ lang, label, title, body }: { lang: 'ar' | 'en'; label: string; title: string; body: string }) {
  const tx = useText()
  const empty = !title.trim() && !body.trim()
  const t = westernDigits(title.trim())
  const b = westernDigits(body.trim())
  const appName = A.appName[lang]
  const now = A.now[lang]
  return (
    <div className="ann-preview__lang" data-testid={`preview-${lang}`}>
      <span className="ann-preview__label">{label}</span>
      {empty ? (
        <p className="field__hint">{tx(A.previewEmpty)}</p>
      ) : (
        <div className="ann-preview__cards" lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
          <div className="ann-push" aria-label={`${tx(A.previewPush)} ${label}`}>
            <span className="ann-push__app">
              <Icon name="notifications" size={13} /> {appName} · {now}
            </span>
            <strong className="ann-push__title">{t}</strong>
            <span className="ann-push__body">{b}</span>
          </div>
          <div className="ann-inbox" aria-label={`${tx(A.previewInbox)} ${label}`}>
            <span className="ann-inbox__dot" aria-hidden="true" />
            <div>
              <strong className="ann-inbox__title">{t}</strong>
              <p className="ann-inbox__body">{b}</p>
              <span className="ann-inbox__when">{now}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
