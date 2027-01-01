import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { ApiError } from '@/core/api/errors'
import { Badge } from '@/shared/components/Badge'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { useSession } from '@/core/auth/SessionProvider'
import { holdsAny } from '@/core/permissions/capabilities'
import { NewStaffAccountDialog, type AccountSubmitter } from '@/features/staff-accounts/NewStaffAccountDialog'
import { PageHeader } from '@/shared/components/PageHeader'
import { QueryBoundary } from '@/shared/components/States'
import { zonedLocalToIso } from '@/features/teacher-applicants/time'
import { hiringApi, H_STAGE_LABEL, type HiringDetail, type HiringMove, type HiringMoveBody, type StoredAnswer } from './api'
import { useAssignees, useHiringDetail, useHiringMutations } from './hooks'
import './hiring.css'

const msg = (e: unknown) => (e instanceof ApiError && e.message ? e.message : 'تعذّر تنفيذ الطلب. حاول مرة أخرى.')
const when = (iso: string) => new Intl.DateTimeFormat('ar-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
const ZONES: Array<[string, string]> = [['Africa/Cairo', 'القاهرة'], ['Asia/Riyadh', 'الرياض'], ['Asia/Dubai', 'دبي'], ['Asia/Kuwait', 'الكويت'], ['Asia/Qatar', 'الدوحة'], ['Europe/London', 'لندن']]

export function HiringApplicantPage({ basePath }: { basePath: string }) {
  const { id = '' } = useParams()
  const q = useHiringDetail(id)
  return (
    <div className="page hr-page">
      <div className="page__inner">
        <PageHeader
          title={q.data?.name ?? 'طلب توظيف'}
          eyebrow="الموظفين الجدد"
          back={{ to: basePath, label: 'المتقدمون' }}
        />
        <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
          {q.data && <Detail d={q.data} />}
        </QueryBoundary>
      </div>
    </div>
  )
}

function Detail({ d }: { d: HiringDetail }) {
  const m = useHiringMutations(d.id)
  const [move, setMove] = useState<HiringMove | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const { staff } = useSession()
  const [makeAccount, setMakeAccount] = useState(false)
  // PD-101: a move into training or probation made by someone who may make accounts asks for the role in the same step.
  const [withAccount, setWithAccount] = useState<HiringMoveBody | null>(null)
  const submitter: AccountSubmitter | undefined = withAccount
    ? {
        mutate: (acct, o) => {
          const { applicationId: _a, name: _n, email: _e, ...account } = acct
          void _a; void _n; void _e
          m.move.mutate({ ...withAccount, account }, { onSuccess: (r) => { if (r.account) o.onSuccess(r.account) } })
        },
        isPending: m.move.isPending,
        error: m.move.error,
        reset: m.move.reset,
      }
    : undefined
  const accountStage = d.stage === 'training' || d.stage === 'probation' || d.stage === 'contract'
  return (
    <div className="hr-detail">
      <section className="sheet hr-card">
        <div className="hr-head">
          <div>
            <h2 className="hr-h">{d.name}</h2>
            <p className="rw-sub">{d.job.title}{d.job.level === 'manager' ? ' (مدير)' : ''} · {d.job.departmentLabel}</p>
            <p className="rw-sub hr-contact" dir="ltr">{d.email} · {d.whatsapp}{d.country ? ` · ${d.country}` : ''}</p>
          </div>
          <Badge tone={d.stage === 'rejected' ? 'danger' : d.stage === 'contract' ? 'ok' : 'info'} dot>{H_STAGE_LABEL[d.stage]}</Badge>
        </div>
        {d.interview && <p>موعد المقابلة: <bdi>{d.interview.display}</bdi>{d.interview.meetingLink ? <> · <a href={d.interview.meetingLink} target="_blank" rel="noopener noreferrer">رابط اللقاء</a></> : null}</p>}
        {d.rejection && (
          <p className="hr-rej">
            سبب ظاهر للمتقدم: {d.rejection.visibleReason ?? '—'}<br />
            سبب داخلي (للإدارة فقط): {d.rejection.internalReason ?? '—'}
          </p>
        )}
        {done && <p className="hr-ok" role="status">{done}</p>}
        {d.can.move && (
          <div className="hr-moves">
            {d.moves.map((mv) => (
              <button key={mv.to} type="button" className={`btn${mv.isRejection ? ' btn--danger' : ' btn--primary'}`} onClick={() => setMove(mv)}>
                {mv.skipsMeeting ? 'تخطي لقاء الإدارة والبدء تحت الاختبار' : mv.isRejection ? 'رفض الطلب' : `نقل إلى: ${H_STAGE_LABEL[mv.to]}`}{mv.ownerOnly ? ' (المالك)' : ''}
              </button>
            ))}
          </div>
        )}
        {accountStage && d.accountStaffId && <p className="rw-sub" role="status">تم إنشاء حساب لهذا المتقدم، ويظهر له شريط مرحلته في التطبيق.</p>}
        {accountStage && !d.accountStaffId && holdsAny(staff, ['staff_accounts.create']) && (
          <div className="hr-moves">
            <button type="button" className="btn" onClick={() => setMakeAccount(true)}>إنشاء حساب للموظف</button>
            <p className="rw-sub">يُنشأ الحساب بالبريد الذي كتبه في الاستمارة ويُربط بطلبه. من يعمل معنا بالفعل لا يحتاج هذا.</p>
          </div>
        )}
        {!d.can.manage && d.moves.length === 0 && d.stage !== 'contract' && d.stage !== 'rejected' && <p className="rw-sub">القرار في هذه المرحلة للمالك.</p>}
      </section>

      <AnswersCard d={d} />
      <TasksCard d={d} onAdd={m.addTask} />
      {d.can.evaluate && <EvaluationCard d={d} onSave={m.evaluate} />}
      {(d.stage === 'management_meeting' || d.meeting.note) && <MeetingCard d={d} />}
      <MessageCard d={d} />
      <NotesCard d={d} onNote={m.note} />
      <HistoryCard d={d} />
      {makeAccount && <NewStaffAccountDialog application={{ id: d.id, name: d.name, email: d.email }} onClose={() => setMakeAccount(false)} />}
      {withAccount && submitter && (
        <NewStaffAccountDialog
          application={{ id: d.id, name: d.name, email: d.email }}
          submitter={submitter}
          title={`نقل إلى: ${H_STAGE_LABEL[withAccount.to]} وإنشاء حساب الموظف`}
          onClose={() => { setWithAccount(null); setDone(`تم النقل: ${H_STAGE_LABEL[withAccount.to]} وأُنشئ حساب الموظف`) }}
        />
      )}
      {move && (
        <MoveDialog
          d={d}
          move={move}
          onClose={() => setMove(null)}
          onAccount={(b) => { setMove(null); setWithAccount(b) }}
          onMoved={(label, emailed) => { setMove(null); setDone(`تم النقل: ${label}${emailed === true ? ' وأُرسلت الرسالة بالبريد' : emailed === false ? ' (لم يُرسل البريد، استخدم واتساب)' : ''}`) }}
        />
      )}
    </div>
  )
}

function FileLink({ id, f }: { id: string; f: { fileId: string; name: string | null; kind: string; mimeType: string } }) {
  const [url, setUrl] = useState<string | null>(null)
  const [err, setErr] = useState(false)
  const load = async () => {
    setErr(false)
    try { setUrl((await hiringApi.fileUrl(id, f.fileId)).url) } catch { setErr(true) }
  }
  const audio = f.mimeType.startsWith('audio/') || f.kind === 'audio'
  const video = f.mimeType.startsWith('video/') || f.kind === 'video'
  return (
    <li className="hr-file">
      <span dir="auto">{f.name ?? f.kind}</span>
      {!url && <button type="button" className="btn btn--sm" onClick={() => void load()}>{audio ? 'تشغيل' : video ? 'عرض' : 'فتح'}</button>}
      {url && audio && <audio controls preload="metadata" src={url} />}
      {url && video && <video className="hr-video" controls preload="metadata" src={url} />}
      {url && !audio && !video && <a className="btn btn--sm" href={url} target="_blank" rel="noopener noreferrer">فتح الملف</a>}
      {err && <span className="hr-err" role="alert">تعذّر فتح الملف</span>}
    </li>
  )
}

function AnswerValue({ id, a }: { id: string; a: StoredAnswer }) {
  const v = a.value
  const text = typeof v === 'boolean' ? (v ? 'نعم' : 'لا') : typeof v === 'string' || typeof v === 'number' ? String(v) : Array.isArray(v) ? v.join('، ') : null
  return (
    <>
      {text !== null && <span dir="auto">{text}</span>}
      {(a.files?.length ?? 0) > 0 && <ul className="hr-files">{a.files!.map((f) => <FileLink key={f.fileId} id={id} f={f} />)}</ul>}
      {(a.links?.length ?? 0) > 0 && <ul className="hr-files">{a.links!.map((l) => <li key={l}><a href={/^https?:/i.test(l) ? l : '#'} target="_blank" rel="noopener noreferrer" dir="ltr">{l}</a></li>)}</ul>}
    </>
  )
}

function AnswersCard({ d }: { d: HiringDetail }) {
  return (
    <section className="sheet hr-card" aria-label="إجابات المتقدم">
      <h3 className="hr-h">إجابات المتقدم</h3>
      <dl className="hr-dl">
        {d.answers.map((a) => (
          <div key={a.key}><dt>{a.label}</dt><dd><AnswerValue id={d.id} a={a} /></dd></div>
        ))}
      </dl>
    </section>
  )
}

function TasksCard({ d, onAdd }: { d: HiringDetail; onAdd: ReturnType<typeof useHiringMutations>['addTask'] }) {
  const [text, setText] = useState('')
  const [due, setDue] = useState('')
  const [open, setOpen] = useState(false)
  if (d.tasks.length === 0 && !d.can.addTask) return null
  return (
    <section className="sheet hr-card" aria-label="المهمة العملية">
      <h3 className="hr-h">المهمة العملية{d.taskDueAt ? <span className="rw-sub"> · آخر موعد: {when(d.taskDueAt)}</span> : null}</h3>
      {d.tasks.map((t) => (
        <article key={t.id} className="hr-sent">
          <p className="hr-pre" dir="auto">{t.body}{t.edited ? ' (معدّلة لهذا المتقدم)' : ''}</p>
          {t.submissions.length === 0 ? <p className="rw-sub">لم يسلّم بعد. الموعد: {when(t.dueAt)}</p> : t.submissions.map((s) => (
            <div key={s.id} className="hr-sub">
              <strong>تسليم {when(s.at)}{s.late ? ' (بعد الموعد)' : ''}</strong>
              {s.text && <p className="hr-pre" dir="auto">{s.text}</p>}
              {s.files.length > 0 && <ul className="hr-files">{s.files.map((f) => <FileLink key={f.id} id={d.id} f={{ fileId: f.id, name: f.name, kind: f.kind, mimeType: f.mimeType }} />)}</ul>}
              {s.links.map((l) => <div key={l}><a href={/^https?:/i.test(l) ? l : '#'} target="_blank" rel="noopener noreferrer" dir="ltr">{l}</a></div>)}
            </div>
          ))}
        </article>
      ))}
      {d.can.addTask && (
        <>
          <button type="button" className="btn btn--sm" onClick={() => setOpen(!open)} aria-expanded={open}>إضافة مهمة أخرى بجانبها</button>
          {open && (
            <div className="hr-form">
              <textarea className="hr-ta" rows={4} aria-label="نص المهمة الإضافية" value={text} onChange={(e) => setText(e.target.value)} />
              <label className="hr-label">آخر موعد للتسليم <input className="hr-in" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} /></label>
              <button type="button" className="btn btn--sm btn--primary" disabled={!text.trim() || !due || onAdd.isPending}
                onClick={() => onAdd.mutate({ body: text.trim(), dueAt: new Date(due).toISOString() }, { onSuccess: () => { setText(''); setDue(''); setOpen(false) } })}>إضافة وإرسال للمتقدم</button>
              {onAdd.error != null && <p className="hr-err" role="alert">{msg(onAdd.error)}</p>}
            </div>
          )}
        </>
      )}
    </section>
  )
}

function EvaluationCard({ d, onSave }: { d: HiringDetail; onSave: ReturnType<typeof useHiringMutations>['evaluate'] }) {
  const [opinion, setOpinion] = useState(d.evaluation.opinion ?? '')
  const [rating, setRating] = useState<number | null>(d.evaluation.trainingRating)
  const [note, setNote] = useState(d.evaluation.trainingNote ?? '')
  return (
    <section className="sheet hr-card" aria-label="رأي المدير وتقييم التدريب">
      <h3 className="hr-h">رأي مدير القسم وتقييم التدريب</h3>
      <p className="rw-sub">يقرأهما المالك قبل لقاء الإدارة.</p>
      <label className="hr-label">رأي المدير<textarea className="hr-ta" rows={3} value={opinion} onChange={(e) => setOpinion(e.target.value)} /></label>
      <div className="hr-label">تقييم التدريب
        <div className="hr-stars" role="radiogroup" aria-label="تقييم التدريب">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={rating === n} className={`btn btn--sm${rating === n ? ' btn--primary' : ''}`} onClick={() => setRating(rating === n ? null : n)}>{n}</button>
          ))}
        </div>
      </div>
      <label className="hr-label">ملاحظة التدريب<textarea className="hr-ta" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <button type="button" className="btn btn--sm btn--primary" disabled={onSave.isPending} onClick={() => onSave.mutate({ opinion, trainingRating: rating, trainingNote: note })}>حفظ</button>
      {onSave.error != null && <p className="hr-err" role="alert">{msg(onSave.error)}</p>}
    </section>
  )
}

function MeetingCard({ d }: { d: HiringDetail }) {
  const m = useHiringMutations(d.id)
  const assignees = useAssignees(d.meeting.canAssign)
  const [note, setNote] = useState(d.meeting.note ?? '')
  return (
    <section className="sheet hr-card" aria-label="لقاء الإدارة">
      <h3 className="hr-h">لقاء الإدارة</h3>
      {d.evaluation.opinion || d.evaluation.trainingRating ? (
        <p className="hr-pre">رأي المدير: {d.evaluation.opinion ?? '—'}{d.evaluation.trainingRating ? `\nتقييم التدريب: ${d.evaluation.trainingRating} من 5` : ''}{d.evaluation.trainingNote ? `\n${d.evaluation.trainingNote}` : ''}</p>
      ) : <p className="rw-sub">لا يوجد رأي مدير أو تقييم تدريب مسجل.</p>}
      <p className="rw-sub">يعقده: {d.meeting.assigneeName ?? 'المالك'}</p>
      {d.meeting.canAssign && (
        <label className="hr-label">تكليف شخص آخر بإجراء اللقاء
          <select className="hr-select" value={d.meeting.assigneeId ?? ''} disabled={m.assign.isPending} onChange={(e) => m.assign.mutate(e.target.value || null)}>
            <option value="">المالك بنفسه</option>
            {(assignees.data?.items ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      )}
      {d.meeting.canNote && (
        <>
          <label className="hr-label">ملاحظة اللقاء<textarea className="hr-ta" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <button type="button" className="btn btn--sm btn--primary" disabled={!note.trim() || m.meetingNote.isPending} onClick={() => m.meetingNote.mutate(note.trim())}>حفظ الملاحظة</button>
        </>
      )}
      {!d.meeting.canNote && d.meeting.note && <p className="hr-pre">{d.meeting.note}</p>}
      {(m.assign.error ?? m.meetingNote.error) != null && <p className="hr-err" role="alert">{msg(m.assign.error ?? m.meetingNote.error)}</p>}
    </section>
  )
}

function MessageCard({ d }: { d: HiringDetail }) {
  const m = useHiringMutations(d.id)
  const [editing, setEditing] = useState(false)
  const [body, setBody] = useState('')
  const [note, setNote] = useState<string | null>(null)
  if (!d.message && !d.messageMissing) return null
  return (
    <section className="sheet hr-card" aria-label="رسالة المرحلة">
      <h3 className="hr-h">رسالة المرحلة</h3>
      {d.messageMissing && <p className="hr-err">لا توجد رسالة جاهزة لهذه المرحلة. اكتبها قبل الإرسال.</p>}
      {d.message && <p className="hr-pre" dir="auto">{d.message.body}</p>}
      {d.message && <p className="rw-sub">{d.message.emailed ? 'أُرسلت بالبريد' : d.message.emailFailed ? 'فشل إرسال البريد' : 'لم تُرسل بالبريد بعد'}{d.message.edited ? ' · معدّلة' : ''}</p>}
      <div className="hr-job__acts">
        <button type="button" className="btn btn--sm" onClick={() => { setBody(d.message?.body ?? ''); setEditing(!editing) }}>تعديل الرسالة</button>
        <a className="btn btn--sm" href={d.whatsappUrl} target="_blank" rel="noopener noreferrer">إرسال واتساب</a>
        <button type="button" className="btn btn--sm" disabled={!d.mailAvailable || !d.message || m.resend.isPending} onClick={() => m.resend.mutate(undefined, { onSuccess: (r) => setNote(r.emailed ? 'تم إرسال البريد' : 'تعذّر إرسال البريد') })}>إرسال بالبريد</button>
      </div>
      {note && <p className="hr-ok" role="status">{note}</p>}
      {editing && (
        <div className="hr-form">
          <textarea className="hr-ta" rows={6} aria-label="نص الرسالة" value={body} onChange={(e) => setBody(e.target.value)} />
          <button type="button" className="btn btn--sm btn--primary" disabled={!body.trim() || m.editMessage.isPending} onClick={() => m.editMessage.mutate({ body: body.trim(), sendEmail: false }, { onSuccess: () => setEditing(false) })}>حفظ التعديل</button>
        </div>
      )}
      {(m.editMessage.error ?? m.resend.error) != null && <p className="hr-err" role="alert">{msg(m.editMessage.error ?? m.resend.error)}</p>}
    </section>
  )
}

function NotesCard({ d, onNote }: { d: HiringDetail; onNote: ReturnType<typeof useHiringMutations>['note'] }) {
  const [text, setText] = useState('')
  return (
    <section className="sheet hr-card" aria-label="ملاحظات داخلية">
      <h3 className="hr-h">ملاحظات داخلية</h3>
      <p className="rw-sub">لا يراها المتقدم.</p>
      {d.notes.map((n) => <p key={n.id} className="hr-pre"><strong>{n.by ?? ''}</strong> · {when(n.at)}{'\n'}{n.body}</p>)}
      {d.can.note && (
        <div className="hr-form">
          <textarea className="hr-ta" rows={2} aria-label="ملاحظة جديدة" value={text} onChange={(e) => setText(e.target.value)} />
          <button type="button" className="btn btn--sm" disabled={!text.trim() || onNote.isPending} onClick={() => onNote.mutate(text.trim(), { onSuccess: () => setText('') })}>إضافة ملاحظة</button>
        </div>
      )}
    </section>
  )
}

function HistoryCard({ d }: { d: HiringDetail }) {
  return (
    <section className="sheet hr-card" aria-label="السجل">
      <h3 className="hr-h">السجل</h3>
      <ul className="hr-hist">
        {[...d.history].reverse().map((h) => (
          <li key={h.id}>{when(h.at)} · {h.toStage ? `${h.fromStage ? H_STAGE_LABEL[h.fromStage] + ' ← ' : ''}${H_STAGE_LABEL[h.toStage]}` : h.body ?? h.kind}{h.by ? ` · ${h.by}` : ''}</li>
        ))}
      </ul>
      {d.trackingUrl && <p className="rw-sub" dir="ltr">{d.trackingUrl}</p>}
    </section>
  )
}

function MoveDialog({ d, move, onClose, onMoved, onAccount }: { d: HiringDetail; move: HiringMove; onClose: () => void; onMoved: (label: string, emailed: boolean | null) => void; onAccount: (body: HiringMoveBody) => void }) {
  const m = useHiringMutations(d.id)
  const [zone, setZone] = useState('Africa/Cairo')
  const [at, setAt] = useState('')
  const [link, setLink] = useState('')
  const [due, setDue] = useState('')
  const [visible, setVisible] = useState('')
  const [internal, setInternal] = useState('')
  const [override, setOverride] = useState('')
  const [sendEmail, setSendEmail] = useState(true)
  const [tasks, setTasks] = useState<Array<{ id: string; on: boolean; body: string }>>(d.taskTemplates.map((t) => ({ id: t.id, on: true, body: t.body })))
  const [error, setError] = useState<string | null>(null)

  const needsWhen = move.needsInterview || ['management_meeting', 'training', 'probation'].includes(move.to)
  const submit = () => {
    setError(null)
    const body: Parameters<typeof m.move.mutate>[0] = { to: move.to, sendEmail }
    if (needsWhen && at) {
      const iso = zonedLocalToIso(at, zone)
      if (!iso) return setError('الموعد غير صحيح')
      body.interviewAt = iso
      body.timeZone = zone
      if (link.trim()) body.meetingLink = link.trim()
    } else if (move.needsInterview) return setError('حدد موعد المقابلة')
    if (move.sendsTasks) {
      const dueIso = zonedLocalToIso(due, zone)
      if (tasks.some((t) => t.on) && !dueIso) return setError('حدد آخر موعد لتسليم المهمة')
      if (dueIso) body.taskDueAt = dueIso
      body.tasks = tasks.filter((t) => t.on).map((t) => {
        const saved = d.taskTemplates.find((x) => x.id === t.id)
        return saved && saved.body === t.body ? { taskId: t.id } : { taskId: t.id, body: t.body }
      })
    }
    if (move.isRejection) {
      if (visible.trim()) body.visibleReason = visible.trim()
      if (internal.trim()) body.internalReason = internal.trim()
    }
    if (override.trim()) body.messageOverride = override.trim()
    // into training or probation, by someone who may make accounts, for an applicant with none: the role is asked in the next step
    if ((move.to === 'training' || move.to === 'probation') && d.can.createAccounts && !d.accountStaffId) return onAccount(body)
    m.move.mutate(body, { onSuccess: (r) => onMoved(H_STAGE_LABEL[move.to], r.emailed), onError: (e) => setError(msg(e)) })
  }
  return (
    <Dialog
      title={move.isRejection ? 'رفض الطلب' : `نقل إلى: ${H_STAGE_LABEL[move.to]}`}
      onClose={onClose}
      footer={<><DialogCancelButton onClick={onClose} /><button type="button" className={`btn ${move.isRejection ? 'btn--danger' : 'btn--primary'}`} disabled={m.move.isPending} onClick={submit}>{m.move.isPending ? 'جارٍ التنفيذ…' : 'تأكيد'}</button></>}
    >
      <div className="hr-form">
        {needsWhen && (
          <>
            <label className="hr-label">{move.needsInterview ? 'موعد المقابلة' : 'اليوم والساعة (اختياري)'}<input className="hr-in" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></label>
            <label className="hr-label">التوقيت<select className="hr-select" value={zone} onChange={(e) => setZone(e.target.value)}>{ZONES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            {move.needsInterview && <label className="hr-label">رابط اللقاء (اختياري)<input className="hr-in" dir="ltr" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" /></label>}
          </>
        )}
        {move.sendsTasks && (
          <>
            <label className="hr-label">آخر موعد لتسليم المهمة<input className="hr-in" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} /></label>
            {tasks.length === 0 && <p className="rw-sub">لا توجد مهمة محفوظة لهذه الوظيفة. أضفها من الوظائف والإعدادات.</p>}
            {tasks.map((t, i) => (
              <div key={t.id} className="hr-task">
                <label className="hr-check"><input type="checkbox" checked={t.on} onChange={(e) => setTasks((x) => x.map((y, j) => (j === i ? { ...y, on: e.target.checked } : y)))} /> إرسال هذه المهمة</label>
                <textarea className="hr-ta" rows={6} aria-label="نص المهمة" value={t.body} disabled={!t.on} onChange={(e) => setTasks((x) => x.map((y, j) => (j === i ? { ...y, body: e.target.value } : y)))} />
              </div>
            ))}
            <p className="rw-sub">يمكنك تعديل نص المهمة لهذا المتقدم قبل الإرسال مرة واحدة.</p>
          </>
        )}
        {move.isRejection && (
          <>
            <label className="hr-label">سبب يظهر للمتقدم (اختياري)<textarea className="hr-ta" rows={2} value={visible} onChange={(e) => setVisible(e.target.value)} /></label>
            <label className="hr-label">سبب داخلي لا يراه أحد خارج الإدارة (اختياري)<textarea className="hr-ta" rows={2} value={internal} onChange={(e) => setInternal(e.target.value)} /></label>
          </>
        )}
        <label className="hr-label">تعديل الرسالة قبل الإرسال (اتركها فارغة لإرسال رسالة المرحلة الجاهزة)<textarea className="hr-ta" rows={3} value={override} onChange={(e) => setOverride(e.target.value)} /></label>
        <label className="hr-check"><input type="checkbox" checked={sendEmail} disabled={!d.mailAvailable} onChange={(e) => setSendEmail(e.target.checked)} /> إرسال الرسالة بالبريد تلقائيًا</label>
        {error && <p className="hr-err" role="alert">{error}</p>}
      </div>
    </Dialog>
  )
}
