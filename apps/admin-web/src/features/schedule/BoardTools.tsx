import { useI18n } from '@/core/i18n/I18nProvider'
import { DISPLAY_ZONES } from '@/core/time/academyTime'
import { Icon } from '@/shared/components/Icon'
import { S, useScheduleText } from './copy'
import { DaySummaryButton } from './DaySummary'

/**
 * The day board's tools (owner, 2026-12-19): hide teachers with no lessons, zoom (compact or detailed), the clock's
 * zone (display only) and the day summary. The lesson-count strip is part of the board itself; finding a free teacher
 * is the page's own "Find a free teacher" button.
 */

export function BoardTools({
  hideEmpty,
  onHideEmpty,
  detailed,
  onDetailed,
  zone,
  onZone,
  onSummary,
}: {
  hideEmpty: boolean
  onHideEmpty: (v: boolean) => void
  detailed: boolean
  onDetailed: (v: boolean) => void
  zone: string
  onZone: (zone: string) => void
  onSummary: () => void
}) {
  const tx = useScheduleText()
  const { locale } = useI18n()
  return (
    <div className="sc-db-tools" role="toolbar" aria-label={tx(S.boardTools)}>
      <button type="button" className="btn btn--sm sc-db-tool" aria-pressed={hideEmpty} title={tx(S.hideEmpty)} onClick={() => onHideEmpty(!hideEmpty)}>
        <Icon name="rows" size={16} />
        {tx(S.hideEmptyShort)}
      </button>
      <div className="switch sc-views sc-db-zoom" role="group" aria-label={tx(S.zoom)}>
        <button type="button" className="sc-view" aria-pressed={!detailed} onClick={() => onDetailed(false)}>{tx(S.zoomCompact)}</button>
        <button type="button" className="sc-view" aria-pressed={detailed} onClick={() => onDetailed(true)}>{tx(S.zoomDetailed)}</button>
      </div>
      <label className="sc-db-zone" title={tx(S.zoneDisplayOnly)}>
        <span className="sr-only">{tx(S.zoneLabel)}</span>
        <Icon name="clock" size={16} />
        <select className="input sc-db-zone__select" aria-label={tx(S.zoneLabel)} value={zone} onChange={(e) => onZone(e.target.value)}>
          {DISPLAY_ZONES.map((z) => (
            <option key={z.zone} value={z.zone}>{locale === 'ar' ? z.ar : z.en}</option>
          ))}
        </select>
      </label>
      <DaySummaryButton onClick={onSummary} />
    </div>
  )
}
