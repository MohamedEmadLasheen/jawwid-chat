import { useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Badge } from '@/shared/components/Badge'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { FilterChips } from '@/shared/components/FilterChips'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { EmptyState, QueryBoundary } from '@/shared/components/States'
import { ErrorLine } from '@/features/money-out/Forms'
import { currentMonth } from '@/features/money-in/format'
import { parseAmount } from '@/features/money-out/format'
import { Money } from '@/features/payments/Money'
import type { ApproveDeptResult, DeptSubmission, PayDept, PayrollEngineAccess, SlipView, TimeKind } from '@/features/payroll-engine/api'
import { useApproveDept, useDeptSlips, useReturnDept, useSetPayee, useSubmitDept, useWithdrawDept } from '@/features/payroll-engine/hooks'
import { H, I, M, P, useCopy } from './copy'
import { RateBar } from './RateBar'
import { StudentTiersPanel } from './StudentTiers'
import { ReasonDialog } from '@/shared/components/ReasonDialog'
import { SUBJECT_LABEL, TEACHER_SUBJECTS, type TeacherSubject } from '@/features/teacher-files/subjects'
import { TEACHER_TYPES, countBy, firstType, isSent, isTeacherType, subjectOf, typeOf, type SubjectFilter, type TeacherType } from './teacherGroups'
import { itemsPath, payslipPath } from './paths'
import { TeacherStats } from './TeacherStats'
import { AcademyTotal, DeptSummaryView } from './SummaryParts'
import './finance-hub.css'

const DEPT_LABEL = { teaching: P.teaching, sales: P.sales, operations: P.operations, supervision: P.supervision, marketing: P.marketing } as const
export const deptLabel = (d: PayDept) => DEPT_LABEL[d]
const TYPE_LABEL = { hourly: P.typeHourly, part: P.typePart, full: P.typeFull, setup: P.typeSetup } as const

/** Pay settings: for a person not yet in the department (add), or one already in it (edit). A teacher's pay terms live in the teacher file; here only the working time. */
export function PayeeDialog({
  dept, kind, person, candidates, current, month, onClose,
}: {
  month?: string
  dept: PayDept
  kind: 'teacher' | 'staff'
  person?: { id: string; name: string }
  candidates?: Array<{ id: string; name: string }>
  current?: { timeKind: TimeKind | null }
  onClose: () => void
}) {
  const tx = useCopy()
  const save = useSetPayee()
  const ids = { who: useId(), time: useId(), base: useId(), cur: useId() }
  const [who, setWho] = useState(person?.id ?? '')
  const [time, setTime] = useState<string>(current?.timeKind ?? '')
  const [base, setBase] = useState('')
  const [currency, setCurrency] = useState('EGP')
  const amount = parseAmount(base)
  const staff = kind === 'staff'
  const ok = who !== '' && (!staff || amount !== null)
  const submit = () =>
    save.mutate(
      {
        kind, id: who, timeKind: time === 'full' || time === 'part' ? time : null,
        ...(staff ? { dept, currency, base: amount ?? undefined, ...(month ? { month } : {}) } : {}),
      },
      { onSuccess: onClose },
    )
  return (
    <Dialog
      title={tx(P.setupTitle)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={save.isPending} />
          <button type="button" className="btn btn--primary" disabled={!ok || save.isPending} onClick={submit}>
            {save.isPending ? tx(P.saving) : tx(P.save)}
          </button>
        </>
      }
    >
      {person ? (
        <p className="fh-strong">{person.name}</p>
      ) : (
        <div className="field">
          <label className="field__label" htmlFor={ids.who}>{tx(P.setupPerson)}</label>
          <SearchableSelect id={ids.who} className="input" value={who} onValueChange={setWho}>
            <option value="">{tx(P.setupPick)}</option>
            {(candidates ?? []).map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </SearchableSelect>
        </div>
      )}
      <div className="field">
        <label className="field__label" htmlFor={ids.time}>{tx(P.setupTime)}</label>
        <SearchableSelect id={ids.time} className="input" value={time} onValueChange={setTime} clearable={false}>
          <option value="">{tx(P.setupTimeNone)}</option>
          <option value="full">{tx(P.full)}</option>
          <option value="part">{tx(P.part)}</option>
        </SearchableSelect>
        <span className="field__hint">{tx(P.setupTimeHint)}</span>
      </div>
      {staff && (
        <>
          <div className="field">
            <label className="field__label" htmlFor={ids.base}>{tx(P.setupBase)}</label>
            <input id={ids.base} className="input" dir="ltr" inputMode="decimal" autoComplete="off" value={base} onChange={(e) => setBase(e.target.value)} />
            <span className="field__hint">{amount ? '' : tx(P.setupBad)}</span>
            {person && <span className="field__hint">{tx(I.baseHint)}</span>}
          </div>
          <div className="field">
            <label className="field__label" htmlFor={ids.cur}>{tx(P.setupCurrency)}</label>
            <SearchableSelect id={ids.cur} className="input" value={currency} onValueChange={setCurrency} clearable={false}>
              <option value="EGP">EGP</option>
              <option value="USD">USD</option>
              <option value="AED">AED</option>
            </SearchableSelect>
          </div>
        </>
      )}
      <ErrorLine error={save.error} />
    </Dialog>
  )
}

export function StatusBadge({ status }: { status: SlipView['status'] }) {
  const tx = useCopy()
  return status === 'paid' ? <Badge tone="ok" dot>{tx(P.paid)}</Badge>
    : status === 'approved' ? <Badge tone="info" dot>{tx(P.approved)}</Badge>
    : status === 'submitted' ? <Badge tone="warn" dot>{tx(P.submitted)}</Badge>
    : <Badge tone="waiting" dot>{tx(P.draft)}</Badge>
}

const SUB_LABEL = { open: P.subOpen, submitted: P.subSubmitted, approved: P.subApproved } as const

/**
 * PD-86: where each department's month stands. The manager enters, then SUBMITS to the owner (and may take it back until the owner approves);
 * the owner approves the submitted department in one action, or returns it. A Teachers member only sees the state. The server decides every step.
 */
function SubmissionPanel({ dept, month, access, rows, locked }: { dept: PayDept; month: string; access: PayrollEngineAccess; rows: DeptSubmission[]; locked: boolean }) {
  const tx = useCopy()
  const submit = useSubmitDept()
  const withdraw = useWithdrawDept()
  const approve = useApproveDept()
  const giveBack = useReturnDept()
  const [result, setResult] = useState<ApproveDeptResult | null>(null)
  const [returning, setReturning] = useState<DeptSubmission | null>(null)
  if (rows.length === 0 || dept === 'marketing') return null
  const busy = submit.isPending || withdraw.isPending || approve.isPending || giveBack.isPending
  const error = submit.error ?? withdraw.error ?? approve.error
  return (
    <section className="fh-section" aria-label={tx(P.subTitle)} data-testid="fh-submission">
      {rows.map((d) => (
        <div key={d.id} className="fh-sub">
          <div className="fh-sub__head">
            <span className="fh-sub__name">{d.name}</span>
            <Badge tone={d.status === 'approved' ? 'info' : d.status === 'submitted' ? 'warn' : 'waiting'} dot>{tx(SUB_LABEL[d.status])}</Badge>
          </div>
          {d.returnNote && d.status === 'open' && (
            <p className="fh-note fh-returned" role="status" data-testid="fh-return-note">
              {tx(I.returnedBanner, { note: d.returnNote.note })} <span className="fh-block fh-hint">{tx(I.returnedHint)}</span>
            </p>
          )}
          {d.status === 'open' && d.canSubmit && <p className="fh-hint">{tx(P.submitHint)}</p>}
          {d.status === 'submitted' && !access.isOwner && <p className="fh-note" role="status">{tx(P.submittedNote)}</p>}
          {d.status === 'submitted' && access.isOwner && <p className="fh-note" role="status">{tx(P.submittedOwnerNote, { name: d.submittedByName ?? '—' })}</p>}
          <div className="fh-sub__actions">
            {d.canSubmit && (
              <button type="button" className="btn btn--primary" disabled={busy || locked} onClick={() => { setResult(null); submit.mutate({ month, departmentId: d.id }) }}>
                {submit.isPending ? tx(P.submitting) : tx(P.submitToOwner)}
              </button>
            )}
            {d.canWithdraw && !access.isOwner && (
              <button type="button" className="btn" disabled={busy || locked} onClick={() => { setResult(null); withdraw.mutate({ month, departmentId: d.id }) }}>
                {withdraw.isPending ? tx(P.withdrawing) : tx(P.withdrawSub)}
              </button>
            )}
            {access.isOwner && d.status === 'submitted' && !locked && (
              <button type="button" className="btn" disabled={busy} onClick={() => { setResult(null); setReturning(d) }}>{tx(I.returnDept)}</button>
            )}
            {d.canManageItems && (
              <Link className="btn" to={itemsPath(d.id, month, dept)}>{tx(I.open)}</Link>
            )}
            {access.isOwner && d.status === 'submitted' && !locked && (
              <button type="button" className="btn btn--primary" disabled={busy} onClick={() => approve.mutate({ dept, month, departmentId: d.id }, { onSuccess: (r) => setResult(r as ApproveDeptResult) })}>
                {approve.isPending ? tx(P.approvingDept) : tx(P.approveDept)}
              </button>
            )}
          </div>
        </div>
      ))}
      {result && (
        <p className="fh-ok" role="status">
          {tx(P.deptApproved, { n: result.approved })}
          {result.skipped.length > 0 && <> {tx(P.deptSkipped, { names: result.skipped.map((x) => x.name).join('، ') })}</>}
        </p>
      )}
      <ErrorLine error={error} />
      {returning && (
        <ReasonDialog
          title={tx(I.returnDeptTitle)} label={tx(I.returnLabel)} confirmLabel={tx(I.returnConfirm)} isPending={giveBack.isPending} error={giveBack.error}
          onClose={() => setReturning(null)}
          onConfirm={(note) => giveBack.mutate({ dept, month, departmentId: returning.id, note }, { onSuccess: () => setReturning(null) })}
        />
      )}
    </section>
  )
}

/**
 * المرتبات: every department's payslips of a month. One department at a time (chips), one card per person: tap it to open the payslip.
 * The department and the month live in the address, so a link or a refresh lands in the same place.
 */
export function PayrollTab({ access }: { access: PayrollEngineAccess }) {
  const tx = useCopy()
  const [params, setParams] = useSearchParams()
  const depts = access.departments.map((d) => d.dept)
  const asked = params.get('dept') as PayDept | null
  const dept: PayDept = asked && depts.includes(asked) ? asked : depts[0]!
  const month = /^\d{4}-\d{2}$/.test(params.get('month') ?? '') ? params.get('month')! : currentMonth()
  const set = (k: string, v: string, clear: readonly string[] = []) => {
    const p = new URLSearchParams(params)
    p.set(k, v)
    for (const c of clear) p.delete(c)
    setParams(p, { replace: true })
  }
  // PD-88: the owner's summaries (the academy total, the ملخص sub-tab of a department and the compare-with month). Nobody else gets them.
  const owner = access.isOwner
  const summaryView = owner && params.get('view') === 'summary'
  const askedCompare = params.get('compare')
  const compare = owner && askedCompare && /^\d{4}-\d{2}$/.test(askedCompare) && askedCompare !== month ? askedCompare : null
  const list = useDeptSlips(dept, month, !summaryView)
  const [adding, setAdding] = useState(false)
  const monthId = useId()
  const data = list.data
  // PD-85: two lists (not sent / sent) for every department; the teachers are further split by type, then filtered by subject.
  const sentView = params.get('sent') === '1'
  const slips = data?.slips ?? []
  const inView = slips.filter((s) => isSent(s) === sentView)
  const teaching = dept === 'teaching'
  const askedType = params.get('type')
  const type: TeacherType = isTeacherType(askedType) ? askedType : firstType(inView)
  const typeCounts = countBy(inView, typeOf)
  const ofType = teaching ? inView.filter((s) => typeOf(s) === type) : inView
  const askedSubject = params.get('subject')
  const subject: SubjectFilter = askedSubject && (TEACHER_SUBJECTS as readonly string[]).includes(askedSubject) ? (askedSubject as TeacherSubject) : 'all'
  const subjectCounts = countBy(ofType, subjectOf)
  const shown = teaching && subject !== 'all' ? ofType.filter((s) => subjectOf(s) === subject) : ofType
  const canAdd = dept !== 'teaching' && (data?.candidates.length ?? 0) > 0
  return (
    <section className="fh-section" aria-label={tx(H.payrollTab)}>
      <div className="fh-filters">
        <div className="field fh-month">
          <label className="field__label" htmlFor={monthId}>{tx(P.month)}</label>
          <input id={monthId} className="input" type="month" dir="ltr" value={month} onChange={(e) => e.target.value && set('month', e.target.value)} />
        </div>
        {dept !== 'teaching' && !summaryView && (
          <button type="button" className="btn btn--primary fh-add" disabled={!canAdd} onClick={() => setAdding(true)}>
            {tx(P.addPerson)}
          </button>
        )}
      </div>
      {owner && (
        <AcademyTotal month={month} compare={compare} onCompare={(v) => { const p = new URLSearchParams(params); if (v) p.set('compare', v); else p.delete('compare'); setParams(p, { replace: true }) }} />
      )}
      {depts.length > 1 && (
        <FilterChips<PayDept> variant="tabs" label={tx(P.depts)} value={dept} onChange={(v) => set('dept', v)} options={depts.map((d) => ({ value: d, label: tx(DEPT_LABEL[d]) }))} />
      )}
      {owner && (
        <FilterChips<'slips' | 'summary'>
          variant="tabs"
          label={tx(M.views)}
          value={summaryView ? 'summary' : 'slips'}
          onChange={(v) => { const p = new URLSearchParams(params); if (v === 'summary') p.set('view', 'summary'); else p.delete('view'); setParams(p, { replace: true }) }}
          options={[{ value: 'slips', label: tx(M.slipsTab) }, { value: 'summary', label: tx(M.summaryTab) }]}
        />
      )}
      {summaryView && <DeptSummaryView dept={dept} month={month} compare={compare} />}
      {!summaryView && <QueryBoundary isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
        {data && (
          <>
            {data.locked && <p className="fh-note" role="status">{tx(P.locked)}</p>}
            <p className="fh-counts" data-testid="fh-counts">
              {(data.totals.submittedCount ?? 0) > 0
                ? tx(P.countsFull, { draft: data.totals.draftCount, submitted: data.totals.submittedCount ?? 0, approved: data.totals.approvedCount, paid: data.totals.paidCount })
                : tx(P.counts, { draft: data.totals.draftCount, approved: data.totals.approvedCount, paid: data.totals.paidCount })}
            </p>
            {dept !== 'teaching' && <RateBar month={month} />}
            {dept === 'teaching' && <StudentTiersPanel />}
            <SubmissionPanel dept={dept} month={month} access={access} rows={data.departments ?? []} locked={data.locked} />
            {slips.length > 0 && (
              <FilterChips<'0' | '1'>
                variant="tabs"
                label={tx(P.sentLists)}
                value={sentView ? '1' : '0'}
                onChange={(v) => set('sent', v, ['type', 'subject'])}
                options={[
                  { value: '0', label: tx(P.notSent), count: slips.filter((s) => !isSent(s)).length },
                  { value: '1', label: tx(P.sent), count: slips.filter(isSent).length },
                ]}
              />
            )}
            {teaching && slips.length > 0 && (
              <>
                <FilterChips<TeacherType>
                  variant="tabs"
                  label={tx(P.teacherTypes)}
                  value={type}
                  onChange={(v) => set('type', v, ['subject'])}
                  options={TEACHER_TYPES.filter((t) => t !== 'setup' || (typeCounts.setup ?? 0) > 0 || type === 'setup').map((t) => ({ value: t, label: tx(TYPE_LABEL[t]), count: typeCounts[t] ?? 0 }))}
                />
                <FilterChips<SubjectFilter>
                  label={tx(P.subjects)}
                  value={subject}
                  onChange={(v) => set('subject', v)}
                  options={[
                    { value: 'all', label: tx(P.subjectAll), count: ofType.length },
                    ...TEACHER_SUBJECTS.map((k) => ({ value: k, label: tx(SUBJECT_LABEL[k]), count: subjectCounts[k] ?? 0 })),
                  ]}
                />
              </>
            )}
            {slips.length === 0 ? (
              <EmptyState title={tx(P.empty)} hint={dept === 'teaching' ? undefined : tx(P.emptyAdd)} />
            ) : shown.length === 0 ? (
              <EmptyState title={tx(sentView ? P.sentEmpty : teaching ? P.emptyFilter : P.allSentEmpty)} />
            ) : (
              <ul className="fh-list">
                {shown.map((s) => (
                  <li key={s.key}>
                    <Link className={s.stats ? 'fh-card fh-card--stack' : 'fh-card'} to={payslipPath(s.payee.kind, s.payee.id, month, dept)} aria-label={`${tx(P.open)}: ${s.payee.name}`}>
                      <span className="fh-card__top">
                        <span className="fh-card__main">
                          <span className="fh-card__name">{s.payee.name}</span>
                          <span className="fh-card__meta">
                            <StatusBadge status={s.status} />
                            {s.blockers.length > 0 && <Badge tone="warn">{tx(P.blocked)}</Badge>}
                            {s.payee.kind === 'former' && <Badge tone="neutral">{tx(P.former)}</Badge>}
                          </span>
                        </span>
                        <span className="fh-card__net" aria-label={tx(P.net)}>
                          {s.blockers.includes('no_base') ? '—' : <Money amountMinor={s.netMinor} currency={s.currency} />}
                        </span>
                      </span>
                      {s.stats && <TeacherStats stats={s.stats} currency={s.currency} />}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </QueryBoundary>}
      {adding && data && <PayeeDialog dept={dept} kind="staff" candidates={data.candidates} onClose={() => setAdding(false)} />}
    </section>
  )
}
