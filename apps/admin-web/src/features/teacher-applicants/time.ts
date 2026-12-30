/**
 * Wall-clock time in a named zone <-> an instant. The interview is typed in the zone chosen beside it (not the browser's),
 * and shown in that same zone, as the applicant's page and e-mail show it.
 */
function offsetMs(utcMs: number, timeZone: string): number {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs))
  const g = (t: string) => Number(p.find((x) => x.type === t)?.value)
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second'))
  return asUtc - Math.floor(utcMs / 1000) * 1000
}

/** "2027-01-03T20:00" typed in `timeZone` -> an ISO instant; null when it is not a date. */
export function zonedLocalToIso(local: string, timeZone: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local)
  if (!m) return null
  const guess = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]))
  let t = guess - offsetMs(guess, timeZone)
  t = guess - offsetMs(t, timeZone) // once more: the offset at the real instant (daylight-saving edges)
  const d = new Date(t)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** The zone's name: Cairo is the academy's clock ("بتوقيت القاهرة"), never the system's "توقيت شرق أوروبا الرسمي". */
export function zoneLabel(iso: string, timeZone: string): string {
  if (timeZone === 'Africa/Cairo' || timeZone === 'Egypt') return 'بتوقيت القاهرة'
  return new Intl.DateTimeFormat('ar-u-nu-latn', { timeZone, timeZoneName: 'long' }).formatToParts(new Date(iso)).find((x) => x.type === 'timeZoneName')?.value ?? timeZone
}

/** Same words as the server's message ("الأحد، 3 يناير 2027 في 8:00 م بتوقيت القاهرة"), Latin digits. */
export function formatInterview(iso: string, timeZone: string): string {
  const when = new Intl.DateTimeFormat('ar-u-nu-latn', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }).format(new Date(iso))
  return `${when} ${zoneLabel(iso, timeZone)}`
}

/** A short form for a list row: "3 يناير، 8:00 م (Africa/Cairo)". */
export function formatInterviewShort(iso: string, timeZone: string): string {
  const when = new Intl.DateTimeFormat('ar-u-nu-latn', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone }).format(new Date(iso))
  return `${when} (${zoneLabel(iso, timeZone)})`
}
