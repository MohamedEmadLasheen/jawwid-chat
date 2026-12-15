import { useId } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Icon } from '@/shared/components/Icon'
import { fill, usePlural, useText } from '@/features/admin/copy'
import type { AudienceEstimate, ScheduleMode } from './api'
import { A, COUNT_PEOPLE } from './copy'
import { browserZone, inQuietHours, useMomentFormat, zoneName, type ScheduleDraft, type Timing } from './schedule'

const MODES: ReadonlyArray<{ key: ScheduleMode; label: typeof A.whenNow }> = [
  { key: 'now', label: A.whenNow },
  { key: 'at', label: A.whenAt },
  { key: 'local', label: A.whenLocal },
]

/** The "When" step: now / one moment / each recipient's own local time, with the live delivery plan. */
export function ScheduleSection({
  value, onChange, timing, preview, previewing, previewError, previewErrorText, serverShift, showIncomplete, shiftNeeded,
}: {
  value: ScheduleDraft
  onChange: (next: ScheduleDraft) => void
  timing: Timing
  preview: AudienceEstimate['schedule'] | undefined
  previewing: boolean
  previewError: boolean
  previewErrorText: string | null
  /** From a 409: recipients that would be moved to 08:00 (shown even when the plan is not loaded). */
  serverShift: number | null
  showIncomplete: boolean
  /** The plan on screen answers the current inputs and says the 08:00 shift needs accepting. */
  shiftNeeded: boolean
}) {
  const tx = useText()
  const plural = usePlural()
  const { number, locale } = useI18n()
  const moment = useMomentFormat()
  const id = useId()
  const scheduled = value.mode !== 'now'
  const quiet = value.mode === 'local' && inQuietHours(value.time)
  const valid = value.mode === 'at' && Boolean(value.date && value.time) && timing === 'ok' && !previewError
  const shifted = valid ? (shiftNeeded ? preview?.quietShifted ?? 0 : serverShift ?? 0) : 0
  const needAccept = valid && (shiftNeeded || serverShift !== null)
  const incomplete = scheduled && (!value.date || !value.time)
  const set = (patch: Partial<ScheduleDraft>) => onChange({ ...value, ...patch })

  return (
    <div className="ann-when">
      <div className="seg ann-when__modes" role="radiogroup" aria-label={tx(A.whenGroup)}>
        {MODES.map((m) => (
          <button key={m.key} type="button" role="radio" className="seg__item" aria-checked={value.mode === m.key} onClick={() => set({ mode: m.key, accept: false })}>
            {tx(m.label)}
          </button>
        ))}
      </div>

      {scheduled && (
        <div className="ann-when__inputs">
          <div className="field">
            <label className="field__label" htmlFor={`${id}-date`}>{tx(A.dateField)}</label>
            <input id={`${id}-date`} className="input ann-when__input" type="date" value={value.date} onChange={(e) => set({ date: e.target.value, accept: false })} />
          </div>
          <div className="field">
            <label className="field__label" htmlFor={`${id}-time`}>{tx(value.mode === 'local' ? A.hourField : A.timeField)}</label>
            <input
              id={`${id}-time`}
              className="input ann-when__input"
              type="time"
              value={value.time}
              aria-invalid={quiet}
              onChange={(e) => set({ time: e.target.value, accept: false })}
            />
          </div>
        </div>
      )}
      {value.mode === 'at' && <p className="field__hint" data-testid="zone-note">{fill(tx(A.zoneNote), { zone: browserZone() })}</p>}
      {value.mode === 'local' && <p className="field__hint">{tx(A.localHint)}</p>}
      {showIncomplete && incomplete && <p className="field__error" role="alert">{tx(A.needDateTime)}</p>}
      {quiet && <p className="field__error" role="alert" data-testid="quiet-error">{tx(A.quietHoursError)}</p>}
      {value.mode === 'at' && timing !== 'ok' && (
        <p className="field__error" role="alert">{tx(timing === 'soon' ? A.errScheduleSoon : A.errScheduleFar)}</p>
      )}

      {scheduled && !incomplete && !quiet && timing === 'ok' && (
        <div className="ann-plan" role="region" aria-label={tx(A.previewScheduleTitle)}>
          <h3 className="ann-plan__title">{tx(A.previewScheduleTitle)}</h3>
          {previewError ? (
            <p className="field__error" role="alert">{previewErrorText ?? tx(A.previewFailed)}</p>
          ) : !preview ? (
            <p className="field__hint">{previewing ? tx(A.previewLoading) : tx(A.previewFailed)}</p>
          ) : (
            <>
              {preview.firstDeliveryAt && (
                <p className="ann-plan__row"><span>{tx(A.firstDelivery)}</span><strong>{moment(preview.firstDeliveryAt)}</strong></p>
              )}
              {preview.lastDeliveryAt && (
                <p className="ann-plan__row"><span>{tx(A.lastDelivery)}</span><strong>{moment(preview.lastDeliveryAt)}</strong></p>
              )}
              {preview.perZone.length > 0 && (
                <>
                  <p className="field__label">{tx(A.perZoneTitle)}</p>
                  <ul className="ann-plan__zones">
                    {preview.perZone.map((z) => (
                      <li key={z.zone} className="ann-plan__zone">
                        <span>{zoneName(z.zone, locale === 'ar' ? 'ar' : 'en')}</span>
                        <strong>{number(z.recipients)}</strong>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {preview.fallbackToCairo > 0 && (
                <p className="ann-count__skipped" role="note">
                  <Icon name="info" size={14} /> {fill(tx(preview.fallbackToCairo === 1 ? A.fallbackCairoOne : preview.fallbackToCairo === 2 ? A.fallbackCairoTwo : A.fallbackCairo), { people: plural(COUNT_PEOPLE, preview.fallbackToCairo) })}
                </p>
              )}
              <p className="field__hint">{tx(A.quietNote)}</p>
            </>
          )}
        </div>
      )}

      {needAccept && (
        <div className="ann-shift" role="alert" data-testid="quiet-shift">
          <p className="ann-shift__text">
            <Icon name="info" size={14} /> {shifted > 0 ? fill(tx(shifted === 1 ? A.quietShiftWarningOne : shifted === 2 ? A.quietShiftWarningTwo : A.quietShiftWarning), { people: plural(COUNT_PEOPLE, shifted) }) : tx(A.quietShiftNotAccepted)}
          </p>
          <label className="ann-shift__accept">
            <input type="checkbox" checked={value.accept} onChange={(e) => set({ accept: e.target.checked })} />
            <span>{tx(A.acceptShift)}</span>
          </label>
        </div>
      )}
    </div>
  )
}
