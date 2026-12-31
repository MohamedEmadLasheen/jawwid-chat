import { useId, useState } from 'react'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { QueryBoundary } from '@/shared/components/States'
import { fill, useText } from '@/features/admin/copy'
import {
  AUDIENCES,
  BAR_STAGES,
  TEXT_MAX,
  type Audience,
  type AudienceSettings,
  type BarStage,
  type BarType,
  type StageBarPayload,
  type StageBarSettings,
} from './api'
import { useHiringStageBar, useSaveHiringStageBar } from './hooks'
import { AUDIENCE_LABEL, ERROR_BY_CODE, H, STAGE_LABEL, TYPE_LABEL } from './copy'
import './hiring-stage-bar.css'

/**
 * Settings > the bars at the top of the app (super admin only: the route is wrapped in SuperAdminOnly and the server answers 403
 * COMM.HIRING_STAGE_FORBIDDEN regardless). One main switch, then per audience (teachers / employees) a switch, a type and the
 * wording for each bar, and the celebration. Everything is a draft until Save; each block previews what the app will show.
 */
export function HiringStageBarCard() {
  const tx = useText()
  const q = useHiringStageBar()
  return (
    <section className="sheet fin-card" aria-label={tx(H.title)} data-testid="hiring-stage-bar-card">
      <h2 className="fin-card__title">{tx(H.title)}</h2>
      <p className="fin-help">{tx(H.help)}</p>
      <p className="fin-hint" role="note">{tx(H.safe)}</p>
      <QueryBoundary isLoading={q.isLoading} error={q.error} isEmpty={!q.data} emptyTitle={tx(H.loadFailed)} onRetry={() => void q.refetch()}>
        {q.data && <Editor payload={q.data} />}
      </QueryBoundary>
    </section>
  )
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const tooLong = (v: string) => [...v.trim()].length > TEXT_MAX

function Editor({ payload }: { payload: StageBarPayload }) {
  const tx = useText()
  const { locale, t } = useI18n()
  const save = useSaveHiringStageBar()
  const [draft, setDraft] = useState<StageBarSettings>(payload.settings)
  const [audience, setAudience] = useState<Audience>('teacher')
  const dirty = !same(draft, payload.settings)

  const edit = (apply: (a: AudienceSettings) => void) =>
    setDraft((d) => {
      const next = structuredClone(d)
      apply(next[audience])
      return next
    })

  const problem = (() => {
    for (const a of AUDIENCES) {
      const s = draft[a]
      const texts = [s.training.textAr, s.training.textEn, s.probation.textAr, s.probation.textEn, s.celebration.titleAr, s.celebration.titleEn]
      if (texts.some((x) => x.trim() === '' || tooLong(x))) return true
    }
    return false
  })()

  const errorText = (() => {
    const err = save.error
    if (err == null) return null
    if (!(err instanceof ApiError)) return t('common.offline')
    const known = ERROR_BY_CODE[err.code]
    return known ? tx(known) : err.localized(locale)
  })()

  const a = draft[audience]
  const d = payload.defaults[audience]
  return (
    <form
      className="fin-form"
      aria-label={tx(H.title)}
      onSubmit={(e) => {
        e.preventDefault()
        if (dirty && !problem) save.mutate(draft)
      }}
    >
      <div className="hsb-block" data-testid="hsb-master">
        <h3 className="fin-line__name">{tx(H.masterTitle)}</h3>
        <label className="fin-switch">
          <input
            type="checkbox"
            role="switch"
            checked={draft.master}
            aria-label={tx(H.masterTitle)}
            onChange={(e) => setDraft((x) => ({ ...x, master: e.target.checked }))}
          />
          <span data-testid="hsb-master-state" className={draft.master ? 'fin-ok' : 'fin-muted'}>{tx(draft.master ? H.masterOn : H.masterOff)}</span>
        </label>
        <p className="fin-muted">{tx(H.masterNote)}</p>
      </div>

      <hr className="hsb-sep" />

      <div className="hsb-block">
        <h3 className="fin-line__name" id="hsb-audience-label">{tx(H.audiences)}</h3>
        <div className="hsb-tabs" role="tablist" aria-labelledby="hsb-audience-label">
          {AUDIENCES.map((k) => (
            <button key={k} type="button" role="tab" className="hsb-tab" aria-selected={audience === k} onClick={() => setAudience(k)}>
              {tx(AUDIENCE_LABEL[k])}
            </button>
          ))}
        </div>
        {audience === 'employee' && <p className="fin-hint" role="note">{tx(H.employeeNote)}</p>}
      </div>

      {BAR_STAGES.map((stage) => (
        <BarBlock
          key={`${audience}-${stage}`}
          audience={audience}
          stage={stage}
          value={a[stage]}
          original={d[stage]}
          onChange={(patch) => edit((x) => Object.assign(x[stage], patch))}
        />
      ))}

      <CelebrationBlock
        audience={audience}
        value={a.celebration}
        original={d.celebration}
        onChange={(patch) => edit((x) => Object.assign(x.celebration, patch))}
      />

      <div className="fin-actions">
        <button type="submit" className="btn btn--primary" disabled={!dirty || problem || save.isPending}>
          {save.isPending ? tx(H.saving) : tx(H.save)}
        </button>
        {dirty && (
          <button type="button" className="btn" onClick={() => setDraft(payload.settings)} disabled={save.isPending}>
            {tx(H.discard)}
          </button>
        )}
      </div>
      {dirty && !save.isPending && <p className="fin-muted" role="status">{tx(H.unsaved)}</p>}
      {errorText && <p className="fin-error" role="alert">{errorText}</p>}
      {save.isSuccess && !dirty && !errorText && <p className="fin-ok" role="status">{tx(H.saved)}</p>}
    </form>
  )
}

function TextField({ label, value, dir, onChange }: { label: string; value: string; dir: 'rtl' | 'ltr'; onChange: (v: string) => void }) {
  const tx = useText()
  const id = useId()
  const empty = value.trim() === ''
  const long = tooLong(value)
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      <input
        id={id}
        className="input"
        dir={dir}
        lang={dir === 'rtl' ? 'ar' : 'en'}
        value={value}
        aria-invalid={empty || long}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="hsb-count" dir="ltr">{[...value].length}/{TEXT_MAX}</span>
      {empty && <p className="fin-error" role="alert">{tx(H.textEmpty)}</p>}
      {long && <p className="fin-error" role="alert">{fill(tx(H.textLong), { max: TEXT_MAX })}</p>}
    </div>
  )
}

function BarBlock({ audience, stage, value, original, onChange }: {
  audience: Audience
  stage: BarStage
  value: AudienceSettings[BarStage]
  original: AudienceSettings[BarStage]
  onChange: (patch: Partial<AudienceSettings[BarStage]>) => void
}) {
  const tx = useText()
  const name = tx(STAGE_LABEL[stage])
  const group = `${audience}-${stage}-type`
  const isOriginal = value.textAr === original.textAr && value.textEn === original.textEn
  return (
    <div className="hsb-block" data-testid={`hsb-${audience}-${stage}`} role="group" aria-label={name}>
      <hr className="hsb-sep" />
      <h3 className="fin-line__name">{name}</h3>
      <label className="fin-switch">
        <input type="checkbox" role="switch" checked={value.enabled} aria-label={`${name}: ${tx(H.show)}`} onChange={(e) => onChange({ enabled: e.target.checked })} />
        <span>{tx(H.show)}</span>
      </label>
      <fieldset className="hsb-row" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="field__label">{tx(H.type)}</legend>
        {(['normal', 'important'] as const satisfies readonly BarType[]).map((k) => (
          <label key={k} className="hsb-radio">
            <input type="radio" name={group} value={k} checked={value.type === k} onChange={() => onChange({ type: k })} />
            <span>{tx(TYPE_LABEL[k])}</span>
          </label>
        ))}
      </fieldset>
      <p className="fin-muted">{tx(value.type === 'normal' ? H.typeNormalHelp : H.typeImportantHelp)}</p>
      <div className="hsb-grid">
        <TextField label={tx(H.textAr)} value={value.textAr} dir="rtl" onChange={(v) => onChange({ textAr: v })} />
        <TextField label={tx(H.textEn)} value={value.textEn} dir="ltr" onChange={(v) => onChange({ textEn: v })} />
      </div>
      <div className="fin-actions">
        <button type="button" className="btn" disabled={isOriginal} onClick={() => onChange({ textAr: original.textAr, textEn: original.textEn })}>
          {tx(H.restore)}
        </button>
      </div>
      <div className="hsb-previews" aria-label={tx(H.preview)}>
        <span className="field__label">{tx(H.preview)}</span>
        {(['ar', 'en'] as const).map((lng) => (
          <div key={lng} className={`hsb-preview-bar hsb-preview-bar--${stage}`} dir={lng === 'ar' ? 'rtl' : 'ltr'} lang={lng} data-testid={`hsb-preview-${audience}-${stage}-${lng}`}>
            <span>{lng === 'ar' ? value.textAr : value.textEn}</span>
            {value.type === 'normal' && <span className="hsb-preview-bar__x" aria-hidden="true">✕</span>}
          </div>
        ))}
      </div>
    </div>
  )
}

function CelebrationBlock({ audience, value, original, onChange }: {
  audience: Audience
  value: AudienceSettings['celebration']
  original: AudienceSettings['celebration']
  onChange: (patch: Partial<AudienceSettings['celebration']>) => void
}) {
  const tx = useText()
  const name = tx(H.celebration)
  const isOriginal = value.titleAr === original.titleAr && value.titleEn === original.titleEn
  return (
    <div className="hsb-block" data-testid={`hsb-${audience}-celebration`} role="group" aria-label={name}>
      <hr className="hsb-sep" />
      <h3 className="fin-line__name">{name}</h3>
      <p className="fin-muted">{tx(H.celebrationHelp)}</p>
      <label className="fin-switch">
        <input type="checkbox" role="switch" checked={value.enabled} aria-label={`${name}: ${tx(H.show)}`} onChange={(e) => onChange({ enabled: e.target.checked })} />
        <span>{tx(H.show)}</span>
      </label>
      <div className="hsb-grid">
        <TextField label={tx(H.titleAr)} value={value.titleAr} dir="rtl" onChange={(v) => onChange({ titleAr: v })} />
        <TextField label={tx(H.titleEn)} value={value.titleEn} dir="ltr" onChange={(v) => onChange({ titleEn: v })} />
      </div>
      <div className="fin-actions">
        <button type="button" className="btn" disabled={isOriginal} onClick={() => onChange({ titleAr: original.titleAr, titleEn: original.titleEn })}>
          {tx(H.restore)}
        </button>
      </div>
      <div className="hsb-previews" aria-label={tx(H.preview)}>
        <span className="field__label">{tx(H.preview)}</span>
        {(['ar', 'en'] as const).map((lng) => (
          <div key={lng} className="hsb-preview-celebration" dir={lng === 'ar' ? 'rtl' : 'ltr'} lang={lng} data-testid={`hsb-preview-${audience}-celebration-${lng}`}>
            <span aria-hidden="true" style={{ fontSize: 32 }}>🎉</span>
            <span className="hsb-preview-celebration__title">{lng === 'ar' ? value.titleAr : value.titleEn}</span>
            <span className="btn btn--primary" aria-hidden="true">{lng === 'ar' ? 'متابعة' : 'Continue'}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
