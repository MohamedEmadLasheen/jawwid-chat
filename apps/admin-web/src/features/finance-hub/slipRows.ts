import type { SlipLine, SlipView } from '@/features/payroll-engine/api'
import { A } from '@/features/payroll-engine/copy'
import { I, S, type Pair } from './copy'
import { T } from './studentTierCopy'

type Tx = (pair: Pair, params?: Record<string, string | number>) => string
/** minor units → "1,234.50 EGP" text. */
export type MoneyText = (minor: number, currency: string) => string

export interface SlipRow {
  key: string
  /** What the line is. */
  label: string
  /** Its arithmetic (rate × hours...), the number the manager would otherwise have to work out. */
  calc: string | null
  amountMinor: number
  sign: 1 | -1
  /** A manual bonus or deduction the manager entered: it can be removed before approval. */
  removableId: string | null
}

const n = (v: unknown) => Number(v ?? 0)
/** Minutes as hours with up to two decimals: 90 → "1.5". */
export const hoursText = (minutes: number): string => String(Math.round((minutes / 60) * 100) / 100)

/** PD-87: an ad-hoc line's reason, and its own currency beside the EGP value when they differ. */
function adhocCalc(d: SlipLine['detail'], amountMinor: number, currency: string, tx: Tx, money: MoneyText): string | null {
  const own = String(d.currency ?? currency)
  const reason = String(d.reason ?? '')
  const conv = own === currency ? '' : tx(S.originalAmount, { original: money(n(d.originalMinor), own), egp: money(amountMinor, currency) })
  const text = [conv, reason !== String(d.name ?? '') ? reason : ''].filter((x) => x !== '').join(' · ')
  return text === '' ? null : text
}

/** One payslip line as words and numbers; the screen and the image both read this, so they cannot disagree. */
export function describeLine(l: SlipLine, currency: string, tx: Tx, money: MoneyText): Omit<SlipRow, 'key'> {
  const d = l.detail
  const out = (label: string, calc: string | null = null, removableId: string | null = null) => ({ label, calc, amountMinor: l.amountMinor, sign: l.sign, removableId })
  switch (l.key) {
    case 'base':
      return out(tx(S.base), d.originalCurrency ? tx(S.baseOriginal, { original: money(n(d.originalMinor), String(d.originalCurrency)) }) : tx(S.baseCalc))
    case 'item': {
      // PD-87: a department item, by its own name: "3 × $1.00 = EGP 150.00" (the count, the unit in its own currency, then EGP)
      const own = String(d.currency ?? currency)
      const conv = own === currency ? '' : tx(I.convTo, { egp: money(l.amountMinor, currency) })
      return out(String(d.name ?? ''), tx(I.itemCalc, { count: n(d.count), unit: money(n(d.unitMinor), own), conv }))
    }
    case 'hours':
      return out(
        tx(S.hours),
        tx(S.hoursCalc, {
          rate: money(n(d.hourlyMinor), currency), hours: hoursText(n(d.minutes)), lessons: n(d.lessons),
          trials: n(d.trialLessons) > 0 ? tx(S.hoursTrials, { n: n(d.trialLessons) }) : '',
        }),
      )
    case 'group_hours': {
      // PD-94: its own line with its own rate; several groups at different rates show no single rate.
      const trials = n(d.trialLessons) > 0 ? tx(S.hoursTrials, { n: n(d.trialLessons) }) : ''
      const common = { hours: hoursText(n(d.minutes)), lessons: n(d.lessons), trials }
      return out(tx(S.groupHours), d.hourlyMinor === null || d.hourlyMinor === undefined ? tx(S.groupHoursMixed, common) : tx(S.groupHoursCalc, { ...common, rate: money(n(d.hourlyMinor), currency) }))
    }
    case 'tier_hours': {
      // "28 طالب، الساعة بـ 90 جنيه": the reason of the rate, then the hours it was paid on.
      const reason = tx(T.reason, { students: n(d.students), price: money(n(d.hourlyMinor), currency) })
      return out(tx(T.hoursLabel), tx(T.reasonHours, { reason, hours: hoursText(n(d.minutes)), lessons: n(d.lessons) }))
    }
    case 'kpi':
      return out(
        tx(S.kpi),
        d.perHourMinor !== undefined
          ? tx(S.kpiHourly, { rate: money(n(d.perHourMinor), currency), hours: hoursText(n(d.minutes)) })
          : tx(d.timeKind === 'full' ? S.kpiFull : S.kpiPart),
      )
    case 'name_request':
      return out(tx(S.nameRequest), tx(S.nameRequestCalc, { rate: money(n(d.perLessonMinor), currency), lessons: n(d.lessons) }))
    case 'sales_commission':
    case 'renewal_3m':
    case 'renewal_6m':
    case 'cross_sell': {
      const label = tx({ sales_commission: S.salesCommission, renewal_3m: S.renewal3m, renewal_6m: S.renewal6m, cross_sell: S.crossSell }[l.key])
      if (d.rateSet === false) return out(label, tx(S.awardUnset, { count: n(d.count) }))
      return out(label, tx(S.awardCalcUsd, { count: n(d.count), rate: money(n(d.perMinor), currency), usd: money(n(d.usdMinor), 'USD') }))
    }
    case 'bonus':
      if (d.name) return out(String(d.name), adhocCalc(d, l.amountMinor, currency, tx, money), String(d.id))
      return out(`${tx(S.bonus)}: ${String(d.reason ?? '')}`, d.source === 'manual' ? null : d.source === 'discipline' ? tx(S.fromDiscipline) : tx(S.fromFile), d.source === 'manual' ? String(d.id) : null)
    case 'deduction':
      if (d.name) return out(String(d.name), adhocCalc(d, l.amountMinor, currency, tx, money), String(d.id))
      return out(`${tx(S.deduction)}: ${String(d.reason ?? '')}`, d.source === 'manual' ? null : d.source === 'discipline' ? tx(S.fromDiscipline) : tx(S.fromFile), d.source === 'manual' ? String(d.id) : null)
    case 'advance':
      // "سلفة 5000، اتخصم 1000، باقي 4000"
      // The advance's amounts are in EGP (or, for an older one, the slip's currency); the line itself is in the slip's.
      return out(tx(S.advance), tx(A.summary, { amount: money(n(d.advanceMinor), advCur(d, currency)), taken: money(n(d.takenMinor), advCur(d, currency)), remaining: money(n(d.remainingMinor), advCur(d, currency)) }))
  }
}

const advCur = (d: Record<string, unknown>, slipCurrency: string) => (typeof d.advanceCurrency === 'string' ? d.advanceCurrency : slipCurrency)

export function slipRows(s: SlipView, tx: Tx, money: MoneyText): SlipRow[] {
  return s.lines.map((l, i) => ({ key: `${l.key}-${i}`, ...describeLine(l, s.currency, tx, money) }))
}

/** A separate, highlighted line on the payslip: the KPI added, and the grant (bonus) added. Only when such a line exists; the amount is the sum of those lines. */
export interface SlipHighlight { key: 'kpi' | 'grant'; label: string; amountMinor: number }
export function slipHighlights(s: Pick<SlipView, 'lines'>, tx: Tx): SlipHighlight[] {
  const sum = (key: SlipLine['key']) => s.lines.filter((l) => l.key === key).reduce((t, l) => t + l.amountMinor, 0)
  const has = (key: SlipLine['key']) => s.lines.some((l) => l.key === key)
  return [
    ...(has('kpi') ? [{ key: 'kpi' as const, label: tx(S.kpiAdded), amountMinor: sum('kpi') }] : []),
    ...(has('bonus') ? [{ key: 'grant' as const, label: tx(S.grantAdded), amountMinor: sum('bonus') }] : []),
  ]
}
