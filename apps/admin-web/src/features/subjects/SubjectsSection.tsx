import { useI18n } from '@/core/i18n/I18nProvider'
import { WEEKDAY } from '@/features/trials/copy'
import { useState } from 'react'
import { Badge, type Tone } from '@/shared/components/Badge'
import { useSubscription } from '@/features/subscriptions/hooks'
import type { StudentSubject, SubjectPackageState } from './api'
import { B, courseName, useCopy, type Pair } from './copy'
import { useSubjects } from './hooks'
import { AddSubjectDialog, AddSubjectPackageDialog, ChangeSubjectDialog, GrantSubjectExtraDialog } from './SubjectDialogs'
import './subjects.css'

const STATE: Record<SubjectPackageState, { tone: Tone; label: Pair }> = {
  open: { tone: 'ok', label: B.stateOpen },
  closed: { tone: 'danger', label: B.stateClosed },
  none: { tone: 'neutral', label: B.stateNone },
}

type Acting = { kind: 'package' | 'extra' | 'change'; subject: StudentSubject } | null

/**
 * PD-97 on the Student Profile: the student's subjects (main first), each with its course, teacher, supervisor, package
 * counter, state and extra lessons, and the actions. Who may act is the existing package permission (`canAddSubscription`)
 * and the extra-lessons one; the server decides again on every request. A reader the server refuses sees nothing.
 */
export function SubjectsSection({ learnerId, studentTeacherId }: { learnerId: string; studentTeacherId: string | null }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const q = useSubjects(learnerId)
  const sub = useSubscription(learnerId)
  const [adding, setAdding] = useState(false)
  const [acting, setActing] = useState<Acting>(null)
  if (!q.data) return null
  const canManage = sub.data?.canAddSubscription === true
  const canExtra = sub.data?.packageLock?.canGrantExtraLessons === true
  const subjects = [...q.data].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))

  // The dialogs sit BESIDE the card, not inside it: a card is the containing block of a fixed element (its backdrop-filter), so a
  // dialog inside it dimmed only the card and left strips of the page undimmed at the sides (reported 2026-12-31).
  return (
    <>
    <section className="card panel tf-section" aria-labelledby="st-subjects" data-testid="subjects-section">
      <div className="tf-section__head">
        <h2 id="st-subjects" className="tf-section__title">{tx(B.title)}</h2>
        {canManage && (
          <button type="button" className="btn btn--sm" onClick={() => setAdding(true)}>{tx(B.add)}</button>
        )}
      </div>
      <p className="field__hint">{tx(B.hint)}</p>
      <ul className="subj-list">
        {subjects.map((s) => {
          const st = STATE[s.package.state]
          const p = s.package
          return (
            <li key={s.id} className="subj-card" data-testid={`subject-${s.id}`}>
              <div className="subj-card__head">
                <strong dir="auto">{courseName(s, tx(B.noCourse))}</strong>
                {s.isPrimary && <Badge tone="gold">{tx(B.primary)}</Badge>}
                <Badge tone={st.tone} dot>{tx(st.label)}</Badge>
              </div>
              <dl className="tf-kv subj-kv">
                <dt>{tx(B.teacher)}</dt>
                <dd dir="auto">{s.teacher.name}</dd>
                <dt>{tx(B.supervisor)}</dt>
                <dd dir="auto">{s.supervisor ? s.supervisor.name : <span className="tf-muted">{tx(B.noSupervisor)}</span>}</dd>
                <dt>{tx(B.package)}</dt>
                <dd>
                  {p.included === null ? (
                    <span className="tf-muted">{tx(B.noPackage)}</span>
                  ) : (
                    tx(B.packageCounter, { used: p.used ?? 0, included: p.included, left: p.left ?? 0 })
                  )}
                </dd>
                <dt>{tx(B.weeklyTimes)}</dt>
                <dd>
                  {(s.times ?? []).length === 0 ? (
                    <span className="tf-muted" data-testid={`subject-no-times-${s.id}`}>{s.isPrimary ? '—' : tx(B.noTimes)}</span>
                  ) : (
                    <bdi dir="ltr">{s.times.map((x) => `${locale === 'ar' ? WEEKDAY[x.weekday]!.ar : WEEKDAY[x.weekday]!.en} ${x.time}`).join(' · ')}</bdi>
                  )}
                </dd>
              </dl>
              {s.extrasLeft > 0 && <p className="field__hint">{tx(B.extrasLeft, { n: s.extrasLeft })}</p>}
              {!s.isPrimary && (canManage || canExtra) && (
              <div className="subj-actions">
                {canManage && !s.isPrimary && (
                  <button type="button" className="btn btn--sm" onClick={() => setActing({ kind: 'package', subject: s })}>
                    {(s.times ?? []).length === 0 ? tx(B.setTimes) : tx(B.addPackage)}
                  </button>
                )}
                {canExtra && !s.isPrimary && (
                  <button type="button" className="btn btn--sm" onClick={() => setActing({ kind: 'extra', subject: s })}>{tx(B.grantExtra)}</button>
                )}
                {canManage && !s.isPrimary && (
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => setActing({ kind: 'change', subject: s })}>{tx(B.change)}</button>
                )}
              </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
      {adding && <AddSubjectDialog learnerId={learnerId} studentTeacherId={studentTeacherId} onClose={() => setAdding(false)} />}
      {acting?.kind === 'package' && <AddSubjectPackageDialog learnerId={learnerId} subject={acting.subject} onClose={() => setActing(null)} />}
      {acting?.kind === 'extra' && <GrantSubjectExtraDialog learnerId={learnerId} subject={acting.subject} onClose={() => setActing(null)} />}
      {acting?.kind === 'change' && <ChangeSubjectDialog learnerId={learnerId} subject={acting.subject} onClose={() => setActing(null)} />}
    </>
  )
}
