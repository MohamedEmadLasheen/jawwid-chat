import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Badge } from '@/shared/components/Badge'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { Icon } from '@/shared/components/Icon'
import { PageHeader } from '@/shared/components/PageHeader'
import { QueryBoundary } from '@/shared/components/States'
import { formatMoney } from '@/features/instalments/copy'
import { WEEKDAYS, dayLabel, describeScheduleError, studentsCount, useScheduleText } from '@/features/schedule/copy'
import type { GroupDetail, GroupMember } from './api'
import { AddStudentDialog } from './AddStudentDialog'
import { G, KIND_TEXT, PRICE_KIND_TEXT, TRIAL_TEXT } from './copy'
import { GroupForm } from './GroupForm'
import { useGroup, useGroups, useJoinPreview, usePaymentRequest, useRemoveMember, useTeacherRate } from './hooks'
import { hasSingleStudentAlert, minuteLabel, priceMark, sortSlots } from './model'
import { MoveDialog } from './MoveDialog'
import { LESSON_GROUPS_PATH } from './paths'
import { TeacherRatePanel } from './TeacherRatePanel'
import './lesson-groups.css'

/**
 * One group or course: its students with each one's price (a grant or an offer is marked), renewal day and lessons
 * left; add (with the late-join calculation first), remove, ask for a payment, move by value; the one-student alert
 * for the responsible supervisor; and, apart, the teacher's rate for the few people who may set it.
 */
export function GroupPage() {
  const { id = '' } = useParams()
  const q = useGroup(id)
  return (
    <div className="page">
      <div className="page__inner">
        {q.error instanceof ApiError && q.error.status === 403 ? (
          <RateOnly id={id} />
        ) : (
          <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
            {q.data && <GroupBody group={q.data} />}
          </QueryBoundary>
        )}
      </div>
    </div>
  )
}

export function GroupBody({ group }: { group: GroupDetail }) {
  const { locale, number } = useI18n()
  const tx = useScheduleText()
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(false)
  const [moving, setMoving] = useState<GroupMember | null>(null)
  const [removing, setRemoving] = useState<GroupMember | null>(null)
  const others = useGroups().data?.groups.filter((g) => g.id !== group.id && !g.closed) ?? []
  const [paying, setPaying] = useState<GroupMember | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const money = (m: number) => formatMoney(m, group.currency, locale)
  const alone = hasSingleStudentAlert(group)
  const only = group.members[0]

  return (
    <>
      <PageHeader
        back={{ to: LESSON_GROUPS_PATH, label: tx(G.backToList) }}
        title={group.name}
        status={<Badge tone="gold">{tx(KIND_TEXT[group.kind])}</Badge>}
        subtitle={
          (group.subjects?.length ?? 1) > 1
            ? `${group.subjects?.map((x) => x.subject).join(' · ')} · ${tx(G.supervisorsTitle)}: ${(group.supervisors ?? []).map((x) => x.name).join('، ')}`
            : `${group.subject} · ${group.teacher.name} · ${tx(G.supervisor)}: ${group.supervisor.name}`
        }
        actions={
          <>
            <button type="button" className="btn" onClick={() => setEditing(true)}>{tx(G.editGroup)}</button>
            <button type="button" className="btn btn--primary" onClick={() => setAdding(true)}>
              <Icon name="plus" size={16} />
              {tx(G.addStudent)}
            </button>
          </>
        }
      />
      {alone && (
        <div className="lg-alert" role="alert" data-testid="lg-single-alert">
          <Icon name="alert" size={18} />
          <div>
            <strong>{tx(G.aloneTitle)}</strong>
            <p>{tx(G.aloneBody)}</p>
            <div className="sc-group__actions">
              <button type="button" className="btn btn--sm" onClick={() => setAdding(true)}>{tx(G.aloneAdd)}</button>
              {only && <button type="button" className="btn btn--sm" onClick={() => setMoving(only)}>{tx(G.aloneMove)}</button>}
            </div>
          </div>
        </div>
      )}
      {notice && <p className="lg-notice" role="status">{notice}</p>}
      <div className="lg-grid">
        <section className="card" aria-label={tx(G.figures)}>
          <h2 className="card__title">{tx(G.figures)}</h2>
          <dl className="sc-details">
            <div className="kv"><dt className="kv__k">{tx(G.students)}</dt><dd className="kv__v">{group.maxStudents != null ? tx(G.studentsOf, { n: number(group.members.length), max: number(group.maxStudents) }) : studentsCount(group.members.length, locale)}</dd></div>
            <div className="kv"><dt className="kv__k">{tx(G.price)}</dt><dd className="kv__v">{money(group.priceMinor)}</dd></div>
            <div className="kv"><dt className="kv__k">{tx(G.trial)}</dt><dd className="kv__v">{tx(TRIAL_TEXT[group.trialMode])}</dd></div>
            {group.kind === 'course' && group.startsOn && group.endsOn && (
              <div className="kv"><dt className="kv__k">{tx(G.courseDates)}</dt><dd className="kv__v">{dayLabel(group.startsOn, locale, { day: 'numeric', month: 'short' })} – {dayLabel(group.endsOn, locale, { day: 'numeric', month: 'short', year: 'numeric' })}{group.lessonsTotal ? ` · ${tx(G.lessonsOfTotal, { n: number(group.lessonsTotal) })}` : ''}</dd></div>
            )}
            {(group.subjects?.length ?? 1) > 1 && (
              <div className="kv" data-testid="lg-subjects">
                <dt className="kv__k">{tx(G.subjectsTitle)}</dt>
                <dd className="kv__v">
                  {group.subjects?.map((x) => (
                    <span key={x.id ?? 'first'} className="lg-time" data-testid="lg-subject">
                      <strong dir="auto">{x.subject}</strong> · {x.teacher.name}{x.substitute ? ` (${tx(G.substituteOf, { name: x.substitute.name })})` : ''} ·{' '}
                      {sortSlots(x.slots).map((t) => `${tx(WEEKDAYS.find((d) => d.iso === t.weekday)!.label)} ${minuteLabel(t.startMinute, locale)}`).join('، ')}
                    </span>
                  ))}
                </dd>
              </div>
            )}
            {(group.supervisors?.length ?? 1) > 1 && (
              <div className="kv" data-testid="lg-supervisors">
                <dt className="kv__k">{tx(G.supervisorsTitle)}</dt>
                <dd className="kv__v">
                  {group.supervisors?.map((x) => (
                    <span key={x.staffId} className="lg-time" data-testid="lg-supervisor">
                      <strong dir="auto">{x.name}</strong>{x.responsibility ? ` — ${x.responsibility}` : ''}
                    </span>
                  ))}
                </dd>
              </div>
            )}
            <div className="kv">
              <dt className="kv__k">{tx(G.weeklyTimes)}</dt>
              <dd className="kv__v">
                {sortSlots((group.subjects ?? []).flatMap((x) => x.slots).concat(group.subjects ? [] : group.slots)).map((s, i) => (
                  <span key={i} className="lg-time">{tx(WEEKDAYS.find((d) => d.iso === s.weekday)!.label)} {minuteLabel(s.startMinute, locale)}</span>
                ))}
              </dd>
            </div>
          </dl>
        </section>
        {/* A separate panel, drawn only when the server says this viewer may set the rate. */}
        <TeacherRatePanel groupId={group.id} />
      </div>
      <section className="card card--flush" aria-label={tx(G.studentsList)}>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{tx(G.student)}</th>
                <th scope="col" className="num">{tx(G.studentPrice)}</th>
                {group.kind === 'monthly' && <th scope="col">{tx(G.renewal)}</th>}
                <th scope="col" className="num">{tx(G.lessonsLeft)}</th>
                <th scope="col"><span className="sr-only">{tx(G.open)}</span></th>
              </tr>
            </thead>
            <tbody>
              {group.members.length === 0 && (
                <tr><td colSpan={5}>{tx(G.noStudents)}</td></tr>
              )}
              {group.members.map((m) => {
                const mark = priceMark(m, group.priceMinor)
                return (
                  <tr key={m.learnerId}>
                    <th scope="row"><span dir="auto">{m.name}</span>{m.familyName && <span className="lg-sub" dir="auto">{m.familyName}</span>}</th>
                    <td className="num">
                      {money(m.priceMinor)}
                      {mark && <span className="lg-mark"><Badge tone={mark === 'grant' ? 'ok' : 'info'}>{tx(PRICE_KIND_TEXT[mark])}</Badge></span>}
                    </td>
                    {group.kind === 'monthly' && <td>{m.renewalOn ? dayLabel(m.renewalOn, locale, { day: 'numeric', month: 'short' }) : '—'}</td>}
                    <td className="num">
                      {number(m.lessonsLeft)}
                      {m.lessonsLeft <= 0 && <span className="lg-mark"><Badge tone="warn">{tx(G.needsRenewal)}</Badge></span>}
                    </td>
                    <td>
                      <div className="sc-group__actions">
                        <button type="button" className="btn btn--sm" onClick={() => setPaying(m)}>{tx(G.paymentRequest)}</button>
                        <button type="button" className="btn btn--sm" onClick={() => setMoving(m)}>{tx(G.move)}</button>
                        <button type="button" className="btn btn--sm btn--ghost" onClick={() => setRemoving(m)}>{tx(G.removeStudent)}</button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
      {adding && <AddStudentDialog group={group} onClose={() => setAdding(false)} />}
      {editing && <GroupForm group={group} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
      {moving && (
        <MoveDialog learner={{ id: moving.learnerId, name: moving.name }} from={{ type: 'group', groupId: group.id }} groups={others} onClose={() => setMoving(null)} onDone={() => setMoving(null)} />
      )}
      {paying && <PayDialog group={group} member={paying} onClose={() => setPaying(null)} onSent={() => { setPaying(null); setNotice(tx(G.paymentSent)) }} />}
      {removing && <RemoveDialog group={group} member={removing} onClose={() => setRemoving(null)} />}
    </>
  )
}

function RemoveDialog({ group, member, onClose }: { group: GroupDetail; member: GroupMember; onClose: () => void }) {
  const tx = useScheduleText()
  const { locale } = useI18n()
  const remove = useRemoveMember(group.id)
  return (
    <Dialog
      title={tx(G.removeTitle, { name: member.name })}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button type="button" className="btn btn--danger" disabled={remove.isPending} onClick={() => remove.mutate(member.learnerId, { onSuccess: onClose })}>{tx(G.removeStudent)}</button>
        </>
      }
    >
      <p>{tx(G.removeHint)}</p>
      {member.lessonsLeft > 0 && <p className="field__error" role="alert">{tx(G.removeLeft, { n: member.lessonsLeft })}</p>}
      {remove.error != null && <p className="field__error" role="alert">{describeScheduleError(remove.error, locale)}</p>}
    </Dialog>
  )
}

/** Ask a family to pay for a number of lessons. The count starts at a full month (a renewal), or at what is left of this one. */
function PayDialog({ group, member, onClose, onSent }: { group: GroupDetail; member: GroupMember; onClose: () => void; onSent: () => void }) {
  const tx = useScheduleText()
  const { locale, number } = useI18n()
  const pay = usePaymentRequest(group.id)
  const preview = useJoinPreview(group.id, member.learnerId, '')
  const [typed, setTyped] = useState('')
  const p = preview.data
  const suggested = p ? (p.lessonsLeft > 0 ? p.lessonsLeft : (p.lessonsInFull ?? 0)) : 0
  const lessons = typed === '' ? suggested : Number(typed)
  const per = member.priceKind === 'grant' ? 0 : p?.pricePerLessonMinor ?? 0
  const ok = Number.isInteger(lessons) && lessons >= 1 && lessons <= 200
  return (
    <Dialog
      title={tx(G.payTitle, { name: member.name })}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button type="button" className="btn btn--primary" disabled={!ok || pay.isPending} onClick={() => pay.mutate({ learnerId: member.learnerId, lessons }, { onSuccess: onSent })}>{tx(G.paymentRequest)}</button>
        </>
      }
    >
      <label className="field">
        <span className="field__label">{tx(G.payLessons)}</span>
        <input className="input" type="number" min={1} max={200} dir="ltr" value={typed === '' ? (suggested || '') : typed} onChange={(e) => setTyped(e.target.value)} />
      </label>
      {p && <p>{tx(G.payAmount)}: {formatMoney(lessons * per, group.currency, locale)} ({number(lessons)} × {formatMoney(per, group.currency, locale)})</p>}
      {pay.error != null && <p className="field__error" role="alert">{describeScheduleError(pay.error, locale)}</p>}
    </Dialog>
  )
}

/**
 * The Teachers department manager may set the group's pay but not run the group, so the server refuses the group itself
 * (403). Such a viewer gets the rate panel alone; anyone else who is refused the group gets the refusal.
 */
function RateOnly({ id }: { id: string }) {
  const tx = useScheduleText()
  const rate = useTeacherRate(id)
  return (
    <>
      <PageHeader back={{ to: LESSON_GROUPS_PATH, label: tx(G.backToList) }} title={tx(G.rateTitle)} />
      {rate.isLoading ? null : rate.isError ? <p className="field__error" role="alert">{tx(G.noAccess)}</p> : <TeacherRatePanel groupId={id} />}
    </>
  )
}
