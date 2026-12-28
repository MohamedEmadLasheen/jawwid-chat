import type { Stage, SubjectKey } from './api'
import { formatInterview } from './time'

/**
 * The message the applicant will get, drawn from the saved texts the way the server does it (application-messages.ts).
 * It is a preview: the server renders and stores the real text. `internalReason` is never an input here.
 */
export type Texts = Record<string, string>

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

export function renderStagePreview(o: {
  stage: Stage
  name: string
  texts: Texts
  interviewAtIso?: string | null
  timeZone?: string | null
  visibleReason?: string | null
}): string {
  const template = o.texts[`stage.${o.stage}`] ?? ''
  const when = o.interviewAtIso && o.timeZone ? formatInterview(o.interviewAtIso, o.timeZone) : ''
  const reason = (o.visibleReason ?? '').trim()
  const note = reason ? (o.texts['stage.rejected.note'] ?? '').replaceAll('{السبب}', reason) : ''
  return template.replaceAll('{الاسم}', firstName(o.name)).replaceAll('{الموعد}', when).replaceAll('{الملاحظة}', note)
}

/** Message + (first interview) trial instructions + meeting link, as e-mail and WhatsApp carry it. */
export function renderOutgoingPreview(o: { message: string; stage: Stage; subject: SubjectKey; texts: Texts; meetingLink?: string | null }): string {
  const out = [o.message]
  if (o.stage === 'first_interview') {
    const parts = [o.texts[`trial.${o.subject}`], o.texts['trial.all'], o.subject === 'english' ? '' : o.texts['trial.dialect']]
    const t = parts.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).join('\n')
    if (t) out.push(t)
  }
  if ((o.stage === 'first_interview' || o.stage === 'second_interview') && o.meetingLink) out.push(o.meetingLink)
  return out.join('\n\n')
}
