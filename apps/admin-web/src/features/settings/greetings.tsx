import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/core/api/client'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { QueryBoundary } from '@/shared/components/States'
import { useText, type Bilingual } from '@/features/admin/copy'

/**
 * Settings > Greetings: the switch for the automatic birthday and join-anniversary greetings, and their four texts.
 * The server already does all of it (PD-74 phase 2: GET/PATCH /occasions/settings, PUT /occasions/templates/:key/:locale;
 * only the super admin edits). This page only READS what is live and writes when someone presses a button: opening it,
 * and leaving it, change nothing. The switch is never reset, and a text is sent only when it was edited.
 */
export type GreetingKey = 'occasion_birthday' | 'occasion_anniversary'
export type GreetingLocale = 'ar' | 'en'
export interface GreetingTemplate {
  key: GreetingKey
  locale: GreetingLocale
  title: string
  body: string
  version: number
  placeholders: string[]
}
export interface GreetingSettings {
  enabled: boolean
  canEdit: boolean
  templates: GreetingTemplate[]
}

export const greetingsKey = ['occasions', 'settings'] as const

export const greetingsApi = {
  get: () => api.get<GreetingSettings>('/occasions/settings'),
  setEnabled: (enabled: boolean) => api.patch<{ enabled: boolean }>('/occasions/settings', { enabled }),
  saveTemplate: (key: GreetingKey, locale: GreetingLocale, text: { title: string; body: string }) =>
    api.put<GreetingTemplate>(`/occasions/templates/${key}/${locale}`, text),
}

const TITLE_MAX = 80
const BODY_MAX = 400

const G = {
  intro: {
    en: 'Jawwid sends a greeting by itself on a person’s birthday and on the anniversary of the day they joined.',
    ar: 'جَوِّد بتبعت تهنئة لوحدها في عيد ميلاد الشخص وفي ذكرى انضمامه.',
  },
  switchTitle: { en: 'Automatic greetings', ar: 'التهاني التلقائية' },
  on: { en: 'On: greetings are being sent.', ar: 'شغّالة: التهاني بتتبعت.' },
  off: { en: 'Off: no greeting is sent.', ar: 'مقفولة: مفيش تهاني بتتبعت.' },
  turnOff: { en: 'Turn off', ar: 'إيقاف' },
  turnOn: { en: 'Turn on', ar: 'تشغيل' },
  confirmOffTitle: { en: 'Turn greetings off?', ar: 'إيقاف التهاني؟' },
  confirmOffBody: { en: 'Nobody will get a birthday or join greeting until you turn it on again. The texts below are kept.', ar: 'محدش هيوصله تهنئة ميلاد أو انضمام لحد ما تشغّلها تاني. النصوص تحت بتفضل زي ما هي.' },
  confirmOn: { en: 'Turn on', ar: 'تشغيل' },
  confirmOff: { en: 'Yes, turn off', ar: 'أيوه، إيقاف' },
  textsTitle: { en: 'Greeting texts', ar: 'نصوص التهاني' },
  textsHelp: {
    en: 'What people read. Each text can use the marks shown under it, which are replaced by the real name, sender, and so on.',
    ar: 'اللي بيقراه الناس. كل نص ينفع يستخدم العلامات اللي تحته، وبتتبدّل بالاسم الحقيقي واسم المرسل وغيره.',
  },
  birthday: { en: 'Birthday', ar: 'عيد الميلاد' },
  anniversary: { en: 'Join anniversary', ar: 'ذكرى الانضمام' },
  arabic: { en: 'Arabic', ar: 'العربي' },
  english: { en: 'English', ar: 'الإنجليزي' },
  titleLabel: { en: 'Title', ar: 'العنوان' },
  bodyLabel: { en: 'Message', ar: 'الرسالة' },
  marks: { en: 'Marks you can use:', ar: 'علامات تقدر تستخدمها:' },
  save: { en: 'Save text', ar: 'حفظ النص' },
  saving: { en: 'Saving…', ar: 'جارٍ الحفظ…' },
  saved: { en: 'Saved.', ar: 'تم الحفظ.' },
  viewOnly: { en: 'You can see this but only the super admin can change it.', ar: 'تقدر تشوف بس، والتغيير للمدير العام فقط.' },
  loadFailed: { en: 'Could not load the greeting settings.', ar: 'تعذّر تحميل إعدادات التهاني.' },
  failed: { en: 'Could not save. Check the text and try again.', ar: 'تعذّر الحفظ. راجع النص وجرّب تاني.' },
} satisfies Record<string, Bilingual>

const MARK_HELP: Record<string, Bilingual> = {
  name: { en: 'name', ar: 'الاسم' },
  sender: { en: 'sender', ar: 'اسم المرسل' },
  duration: { en: 'duration', ar: 'المدة' },
  years: { en: 'years', ar: 'عدد السنين' },
}

export function GreetingsPanel() {
  const tx = useText()
  const q = useQuery({ queryKey: greetingsKey, queryFn: greetingsApi.get })
  return (
    <QueryBoundary isLoading={q.isLoading} error={q.error} isEmpty={!q.data} emptyTitle={tx(G.loadFailed)} onRetry={() => void q.refetch()}>
      {q.data && <Greetings data={q.data} />}
    </QueryBoundary>
  )
}

function Greetings({ data }: { data: GreetingSettings }) {
  const tx = useText()
  const client = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => greetingsApi.setEnabled(enabled),
    onSuccess: ({ enabled }) => {
      client.setQueryData<GreetingSettings>(greetingsKey, (old) => (old ? { ...old, enabled } : old))
      setConfirming(false)
    },
  })
  const next = !data.enabled
  return (
    <div className="fin" data-testid="greetings-panel">
      <section className="sheet fin-card" aria-label={tx(G.switchTitle)}>
        <h2 className="fin-card__title">{tx(G.switchTitle)}</h2>
        <p className="fin-help">{tx(G.intro)}</p>
        <p data-testid="greetings-state" className={data.enabled ? 'fin-ok' : 'fin-muted'}>{tx(data.enabled ? G.on : G.off)}</p>
        {data.canEdit ? (
          <div className="fin-actions">
            <button type="button" className="btn btn--primary" onClick={() => (next ? toggle.mutate(true) : setConfirming(true))} disabled={toggle.isPending}>
              {tx(data.enabled ? G.turnOff : G.turnOn)}
            </button>
          </div>
        ) : (
          <p className="fin-muted">{tx(G.viewOnly)}</p>
        )}
        {toggle.isError && <p className="fin-error" role="alert">{tx(G.failed)}</p>}
        {confirming && (
          <Dialog
            title={tx(G.confirmOffTitle)}
            onClose={() => setConfirming(false)}
            footer={
              <>
                <DialogCancelButton onClick={() => setConfirming(false)} />
                <button type="button" className="btn btn--primary" onClick={() => toggle.mutate(false)} disabled={toggle.isPending}>{tx(G.confirmOff)}</button>
              </>
            }
          >
            <p>{tx(G.confirmOffBody)}</p>
          </Dialog>
        )}
      </section>
      <section className="sheet fin-card" aria-label={tx(G.textsTitle)}>
        <h2 className="fin-card__title">{tx(G.textsTitle)}</h2>
        <p className="fin-help">{tx(G.textsHelp)}</p>
        <ul className="fin-list">
          {(['occasion_birthday', 'occasion_anniversary'] as const).flatMap((key) =>
            (['ar', 'en'] as const).map((locale) => {
              const t = data.templates.find((x) => x.key === key && x.locale === locale)
              return t ? (
                <li key={`${key}.${locale}`}>
                  <TemplateEditor template={t} canEdit={data.canEdit} />
                </li>
              ) : null
            }),
          )}
        </ul>
      </section>
    </div>
  )
}

function TemplateEditor({ template, canEdit }: { template: GreetingTemplate; canEdit: boolean }) {
  const tx = useText()
  const { locale: ui } = useI18n()
  const client = useQueryClient()
  const [title, setTitle] = useState(template.title)
  const [body, setBody] = useState(template.body)
  const dirty = title !== template.title || body !== template.body
  const valid = title.trim() !== '' && body.trim() !== '' && title.length <= TITLE_MAX && body.length <= BODY_MAX
  const save = useMutation({
    mutationFn: () => greetingsApi.saveTemplate(template.key, template.locale, { title: title.trim(), body: body.trim() }),
    onSuccess: (saved) => {
      client.setQueryData<GreetingSettings>(greetingsKey, (old) =>
        old ? { ...old, templates: old.templates.map((x) => (x.key === saved.key && x.locale === saved.locale ? saved : x)) } : old,
      )
      setTitle(saved.title)
      setBody(saved.body)
    },
  })
  const which = `${tx(template.key === 'occasion_birthday' ? G.birthday : G.anniversary)} · ${tx(template.locale === 'ar' ? G.arabic : G.english)}`
  const dir = template.locale === 'ar' ? 'rtl' : 'ltr'
  const marks = template.placeholders.map((m) => `{${m}}`).join('  ')
  const markNames = template.placeholders.map((m) => `{${m}} ${MARK_HELP[m] ? (ui === 'ar' ? MARK_HELP[m]!.ar : MARK_HELP[m]!.en) : ''}`).join('، ')
  return (
    <form
      className="fin-form"
      aria-label={which}
      onSubmit={(e) => {
        e.preventDefault()
        if (canEdit && dirty && valid) save.mutate()
      }}
    >
      <h3 className="fin-line__name">{which}</h3>
      <label className="field__label">
        {tx(G.titleLabel)}
        <input className="input" dir={dir} lang={template.locale} value={title} maxLength={TITLE_MAX} readOnly={!canEdit} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="field__label">
        {tx(G.bodyLabel)}
        <textarea className="input" dir={dir} lang={template.locale} rows={3} value={body} maxLength={BODY_MAX} readOnly={!canEdit} onChange={(e) => setBody(e.target.value)} />
      </label>
      <p className="fin-help" dir="ltr" aria-label={tx(G.marks)} title={markNames}>{tx(G.marks)} <bdi>{marks}</bdi></p>
      {canEdit && (
        <div className="fin-actions">
          <button type="submit" className="btn btn--primary" disabled={!dirty || !valid || save.isPending}>{save.isPending ? tx(G.saving) : tx(G.save)}</button>
        </div>
      )}
      {save.isSuccess && !dirty && <p className="fin-ok" role="status">{tx(G.saved)}</p>}
      {save.error && <p className="fin-error" role="alert">{save.error instanceof ApiError ? save.error.localized(ui) : tx(G.failed)}</p>}
    </form>
  )
}
