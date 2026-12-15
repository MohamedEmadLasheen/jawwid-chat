import { useId, useRef, useState } from 'react'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { useText } from '@/features/admin/copy'
import { TEMPLATE_KEYS, TEMPLATE_LOCALES, type OccasionTemplate } from './api'
import { useOccasionSettings, useSaveTemplate, useSetGreetingsEnabled } from './hooks'
import { O, TEMPLATE_LABEL, fillPlaceholders } from './copy'

/**
 * The automatic-greetings switch and the four texts (birthday and anniversary,
 * Arabic and English). Readable by the super admin and managers; only the super
 * admin edits (`canEdit`). The server decides; this only hides what would be refused.
 */
export function GreetingsSection() {
  const tx = useText()
  const { locale } = useI18n()
  const settings = useOccasionSettings()
  const setEnabled = useSetGreetingsEnabled()
  const [open, setOpen] = useState(true)
  const [confirming, setConfirming] = useState(false)
  const [switchError, setSwitchError] = useState<string | null>(null)
  const bodyId = useId()

  const data = settings.data
  const errorText = (e: unknown) => (e instanceof ApiError ? e.localized(locale) : tx(O.failed))

  const toggle = (next: boolean) => {
    setSwitchError(null)
    if (next) {
      setConfirming(true)
      return
    }
    setEnabled.mutate(false, { onError: (e) => setSwitchError(errorText(e)) })
  }

  return (
    <section className="sheet occ-greet" aria-labelledby={`${bodyId}-h`}>
      <div className="occ-greet__head">
        <h2 className="occ-greet__title" id={`${bodyId}-h`}>{tx(O.gTitle)}</h2>
        <button
          type="button"
          className="btn occ-greet__toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? tx(O.gCollapse) : tx(O.gExpand)}
        </button>
      </div>
      <div id={bodyId} className="occ-greet__body" hidden={!open}>
        <p className="occ-muted">{tx(O.gIntro)}</p>
        {settings.isLoading && <p className="occ-muted">{tx(O.loading)}</p>}
        {settings.error && !data && <p className="field__error" role="alert">{tx(O.gLoadFailed)}</p>}
        {data && (
          <>
            <div className="occ-greet__switchrow">
              <label className="cw-switch occ-switch occ-greet__switch">
                <input
                  type="checkbox"
                  role="switch"
                  checked={data.enabled}
                  disabled={!data.canEdit || setEnabled.isPending}
                  onChange={(e) => toggle(e.target.checked)}
                />
                <span>{tx(O.gSwitch)}</span>
              </label>
              <strong className={data.enabled ? 'occ-greet__state occ-greet__state--on' : 'occ-greet__state'}>
                {data.enabled ? tx(O.gStateOn) : tx(O.gStateOff)}
              </strong>
            </div>
            {!data.enabled && <p className="occ-note" role="status">{tx(O.gOffNote)}</p>}
            {!data.canEdit && <p className="occ-note" role="note">{tx(O.gReadOnly)}</p>}
            {switchError && <p className="field__error" role="alert">{switchError}</p>}

            <h3 className="occ-group__title">{tx(O.gTexts)}</h3>
            <div className="occ-tpls">
              {TEMPLATE_KEYS.flatMap((key) =>
                TEMPLATE_LOCALES.map((loc) => {
                  const t = data.templates.find((x) => x.key === key && x.locale === loc)
                  return t ? <TemplateEditor key={`${key}:${loc}`} template={t} canEdit={data.canEdit} /> : null
                }),
              )}
            </div>
          </>
        )}
      </div>
      {confirming && (
        <Dialog
          title={tx(O.gConfirmTitle)}
          onClose={() => setConfirming(false)}
          footer={
            <>
              <DialogCancelButton onClick={() => setConfirming(false)} />
              <button
                type="button"
                className="btn btn--primary"
                disabled={setEnabled.isPending}
                onClick={() =>
                  setEnabled.mutate(true, {
                    onSuccess: () => setConfirming(false),
                    onError: (e) => {
                      setConfirming(false)
                      setSwitchError(errorText(e))
                    },
                  })
                }
              >
                {tx(O.gConfirmYes)}
              </button>
            </>
          }
        >
          <p>{tx(O.gConfirmBody)}</p>
        </Dialog>
      )}
    </section>
  )
}

const bare = (p: string) => p.replace(/^\{|\}$/g, '')

function TemplateEditor({ template, canEdit }: { template: OccasionTemplate; canEdit: boolean }) {
  const tx = useText()
  const { locale: ui } = useI18n()
  const save = useSaveTemplate()
  const ids = useId()
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const [title, setTitle] = useState(template.title)
  const [body, setBody] = useState(template.body)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const dir = template.locale === 'ar' ? 'rtl' : 'ltr'
  const heading = `${tx(TEMPLATE_LABEL[template.key]!)} · ${tx(template.locale === 'ar' ? O.gArabic : O.gEnglish)}`
  const dirty = title !== template.title || body !== template.body

  const insert = (name: string) => {
    const token = `{${name}}`
    const el = bodyRef.current
    const start = el?.selectionStart ?? body.length
    const end = el?.selectionEnd ?? body.length
    const next = body.slice(0, start) + token + body.slice(end)
    setBody(next)
    setSaved(false)
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + token.length, start + token.length)
    })
  }

  const onSave = () => {
    setError(null)
    setSaved(false)
    save.mutate(
      { key: template.key, locale: template.locale, title, body },
      {
        onSuccess: () => setSaved(true),
        onError: (e) => setError(e instanceof ApiError ? e.localized(ui) : tx(O.failed)),
      },
    )
  }

  return (
    <fieldset className="occ-tpl">
      <legend className="occ-group__title">{heading}</legend>
      <label className="field">
        <span className="field__label">{tx(O.gFieldTitle)}</span>
        <input
          className="input"
          dir={dir}
          lang={template.locale}
          value={title}
          readOnly={!canEdit}
          onChange={(e) => { setTitle(e.target.value); setSaved(false) }}
          aria-label={`${heading}: ${tx(O.gFieldTitle)}`}
        />
      </label>
      <label className="field">
        <span className="field__label">{tx(O.gFieldBody)}</span>
        <textarea
          ref={bodyRef}
          className="input occ-tpl__body"
          dir={dir}
          lang={template.locale}
          rows={4}
          value={body}
          readOnly={!canEdit}
          onChange={(e) => { setBody(e.target.value); setSaved(false) }}
          aria-label={`${heading}: ${tx(O.gFieldBody)}`}
        />
      </label>
      {canEdit && template.placeholders.length > 0 && (
        <div className="occ-chips" role="group" aria-label={tx(O.gPlaceholders)}>
          <span className="occ-muted">{tx(O.gPlaceholders)}</span>
          {template.placeholders.map((p) => (
            <button
              key={p}
              type="button"
              className="occ-chip"
              dir="ltr"
              aria-label={tx(O.gInsert).replace('{placeholder}', `{${bare(p)}}`)}
              onClick={() => insert(bare(p))}
            >
              {`{${bare(p)}}`}
            </button>
          ))}
        </div>
      )}
      <div className="occ-preview" aria-labelledby={`${ids}-p`}>
        <span className="occ-muted" id={`${ids}-p`}>{tx(O.gPreview)}</span>
        <p className="occ-preview__title" dir={dir} data-testid={`preview-title-${template.key}-${template.locale}`}>
          {fillPlaceholders(title, template.locale)}
        </p>
        <p className="occ-preview__text" dir={dir} data-testid={`preview-body-${template.key}-${template.locale}`}>
          {fillPlaceholders(body, template.locale)}
        </p>
      </div>
      <div className="occ-tpl__foot">
        <span className="occ-muted">{tx(O.gVersion).replace('{n}', String(template.version))}</span>
        {saved && !dirty && <span className="occ-muted" role="status">{tx(O.gSaved)}</span>}
        {canEdit && (
          <button
            type="button"
            className="btn btn--primary"
            disabled={!dirty || save.isPending}
            aria-label={tx(O.gSaveFor).replace('{which}', heading)}
            onClick={onSave}
          >
            {save.isPending ? tx(O.saving) : tx(O.save)}
          </button>
        )}
      </div>
      {error && <p className="field__error" role="alert">{error}</p>}
    </fieldset>
  )
}
