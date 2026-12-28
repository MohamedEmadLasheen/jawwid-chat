import type { TeacherMonthStats } from '@/features/payroll-engine/api'
import { P, useCopy } from './copy'
import { useMoneyText } from './format'

const hours = (minutes: number) => {
  const h = minutes / 60
  return Number.isInteger(h) ? String(h) : h.toFixed(1)
}

/**
 * PD-86: a teacher's month beside the pay (Teachers Supervision): lessons with reports, hours, trials (subscribed / not), absences, lateness,
 * apologies and the deductions of the lateness page. A definition list: two columns on a phone, never a sideways scroll.
 */
export function TeacherStats({ stats, currency }: { stats: TeacherMonthStats; currency: string }) {
  const tx = useCopy()
  const money = useMoneyText()
  const unpriced = stats.disciplineUnpriced ?? 0
  const rows: Array<[string, string]> = [
    [tx(P.stLessons), String(stats.lessonsWithReport)],
    [tx(P.stHours), hours(stats.minutesWithReport)],
    [tx(P.stTrialYes), String(stats.trialsSubscribed)],
    [tx(P.stTrialNo), String(stats.trialsNotSubscribed)],
    [tx(P.stAbsences), String(stats.absences)],
    [tx(P.stLateness), String(stats.lateness)],
    [tx(P.stApologies), String(stats.apologies)],
    [tx(P.stDeductions), stats.disciplineDeductions === 0 ? '0' : `${stats.disciplineDeductions} · ${money(stats.disciplineDeductionMinor, currency)}`],
  ]
  return (
    <>
    <dl className="fh-stats" aria-label={tx(P.statsLabel)} data-testid="fh-stats">
      {rows.map(([k, v]) => (
        <div key={k} className="fh-stats__row">
          <dt>{k}</dt>
          <dd><bdi>{v}</bdi></dd>
        </div>
      ))}
    </dl>
    {unpriced > 0 && <p className="fh-alert" role="alert" data-testid="fh-unpriced">{tx(P.stUnpriced, { n: unpriced })}</p>}
    </>
  )
}
