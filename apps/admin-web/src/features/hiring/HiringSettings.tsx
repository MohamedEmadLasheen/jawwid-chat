import { useState } from 'react'
import { ApiError } from '@/core/api/errors'
import { QueryBoundary } from '@/shared/components/States'
import type { Audience, FormQuestion, JobRow } from './api'
import {
  useDepartments, useHiringForm, useHiringFormMutations, useHiringTexts, useJobs, useLinkDepartment, useSaveHiringText, useSetJobOpen, useTaskMutations, useTasks,
} from './hooks'

const msg = (e: unknown) => (e instanceof ApiError && e.message ? e.message : 'تعذّر الحفظ. حاول مرة أخرى.')

/** The owner's side: which jobs are open, each job's practical task, the departments, the forms and the stage messages. */
export function HiringSettings({ canManage }: { canManage: boolean }) {
  const [section, setSection] = useState<'jobs' | 'form' | 'texts' | 'departments'>('jobs')
  const sections: Array<[typeof section, string]> = [['jobs', 'الوظائف والمهام'], ['form', 'أسئلة التقديم'], ['texts', 'رسائل المراحل'], ['departments', 'الأقسام']]
  return (
    <section className="sheet hr-settings">
      <div className="hr-subtabs" role="tablist" aria-label="الإعدادات">
        {sections.filter(([k]) => canManage || k === 'jobs').map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={section === k} className={`btn btn--sm${section === k ? ' btn--primary' : ''}`} onClick={() => setSection(k)}>{label}</button>
        ))}
      </div>
      {section === 'jobs' && <JobsSection canManage={canManage} />}
      {section === 'form' && canManage && <FormSection />}
      {section === 'texts' && canManage && <TextsSection />}
      {section === 'departments' && canManage && <DepartmentsSection />}
    </section>
  )
}

function JobsSection({ canManage }: { canManage: boolean }) {
  const jobs = useJobs()
  const toggle = useSetJobOpen()
  const [taskJob, setTaskJob] = useState<string>('')
  const [copied, setCopied] = useState('')
  const copy = async (j: JobRow) => {
    const url = j.url ?? `${window.location.origin}${j.path}`
    try { await navigator.clipboard.writeText(url); setCopied(j.id); setTimeout(() => setCopied(''), 2000) } catch { /* the link is shown */ }
  }
  return (
    <QueryBoundary isLoading={jobs.isLoading} error={jobs.error} onRetry={() => void jobs.refetch()}>
      {groupByDepartment(jobs.data?.items ?? []).map(([department, items]) => (
        <section key={department} className="hr-dept" aria-label={department}>
          <h3 className="hr-dept__title">{department}</h3>
          <ul className="hr-jobs">
            {items.map((j) => (
              <li key={j.id} className="hr-job">
                <div className="hr-job__main">
                  <strong className="hr-job__title">{j.title}</strong>
                  <span className={`hr-pill ${j.open ? 'is-open' : 'is-closed'}`}>{j.open ? 'مفتوحة' : 'مقفولة'}</span>
                </div>
                <p className="hr-job__meta">{j.level === 'manager' ? 'نموذج المدير' : 'موظف'} · {j.openApplicants} متقدم نشط</p>
                <div className="hr-job__acts">
                  {canManage && (
                    <button type="button" className="btn btn--sm" disabled={toggle.isPending} onClick={() => toggle.mutate({ id: j.id, open: !j.open })}>
                      {j.open ? 'قفل الوظيفة' : 'فتح الوظيفة'}
                    </button>
                  )}
                  <button type="button" className="btn btn--sm" onClick={() => void copy(j)}>{copied === j.id ? 'تم النسخ ✓' : 'نسخ الرابط'}</button>
                  {j.level === 'employee' && <button type="button" className="btn btn--sm" aria-pressed={taskJob === j.id} onClick={() => setTaskJob(taskJob === j.id ? '' : j.id)}>المهمة العملية ({j.tasks})</button>}
                </div>
                {taskJob === j.id && <TasksEditor jobId={j.id} />}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {toggle.error != null && <p className="hr-err" role="alert">{msg(toggle.error)}</p>}
    </QueryBoundary>
  )
}

/** The jobs under their department, in the order the server sent them (departments keep their first appearance). */
function groupByDepartment<T extends { departmentLabel: string }>(items: T[]): Array<[string, T[]]> {
  const out = new Map<string, T[]>()
  for (const j of items) out.set(j.departmentLabel, [...(out.get(j.departmentLabel) ?? []), j])
  return [...out.entries()]
}

function TasksEditor({ jobId }: { jobId: string }) {
  const tasks = useTasks(jobId)
  const m = useTaskMutations(jobId)
  const [draft, setDraft] = useState('')
  const [edits, setEdits] = useState<Record<string, string>>({})
  return (
    <div className="hr-tasks">
      <QueryBoundary isLoading={tasks.isLoading} error={tasks.error} onRetry={() => void tasks.refetch()}>
        {(tasks.data?.items ?? []).length === 0 && <p className="rw-sub">لا توجد مهمة لهذه الوظيفة بعد. أضف نصها هنا.</p>}
        {(tasks.data?.items ?? []).map((t) => (
          <div key={t.id} className="hr-task">
            <textarea className="hr-ta" rows={6} aria-label="نص المهمة" value={edits[t.id] ?? t.body} onChange={(e) => setEdits((x) => ({ ...x, [t.id]: e.target.value }))} />
            <div className="hr-job__acts">
              <button type="button" className="btn btn--sm btn--primary" disabled={m.update.isPending || (edits[t.id] ?? t.body) === t.body} onClick={() => m.update.mutate({ id: t.id, body: edits[t.id] ?? t.body })}>حفظ التعديل</button>
              <button type="button" className="btn btn--sm" disabled={m.remove.isPending} onClick={() => m.remove.mutate(t.id)}>حذف</button>
            </div>
          </div>
        ))}
        <textarea className="hr-ta" rows={4} placeholder="مهمة جديدة بجانب الحالية" aria-label="مهمة جديدة" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <button type="button" className="btn btn--sm" disabled={!draft.trim() || m.create.isPending} onClick={() => m.create.mutate({ body: draft.trim() }, { onSuccess: () => setDraft('') })}>إضافة مهمة</button>
        {(m.update.error ?? m.create.error ?? m.remove.error) != null && <p className="hr-err" role="alert">{msg(m.update.error ?? m.create.error ?? m.remove.error)}</p>}
      </QueryBoundary>
    </div>
  )
}

const AUDIENCES: Array<[Audience, string]> = [['staff', 'كل الموظفين'], ['marketing', 'أسئلة الماركتينج فقط'], ['manager', 'أسئلة المديرين فقط']]
const KINDS: Array<[string, string]> = [['text', 'نص قصير'], ['textarea', 'نص طويل'], ['number', 'رقم'], ['yesno', 'نعم / لا'], ['files', 'ملفات وروابط']]

function FormSection() {
  const [audience, setAudience] = useState<Audience>('staff')
  const form = useHiringForm(audience)
  const m = useHiringFormMutations(audience)
  const [label, setLabel] = useState('')
  const [kind, setKind] = useState('text')
  const [step, setStep] = useState(2)
  const [required, setRequired] = useState(false)
  return (
    <div>
      <div className="hr-subtabs">
        {AUDIENCES.map(([k, l]) => <button key={k} type="button" className={`btn btn--sm${audience === k ? ' btn--primary' : ''}`} onClick={() => setAudience(k)}>{l}</button>)}
      </div>
      <QueryBoundary isLoading={form.isLoading} error={form.error} onRetry={() => void form.refetch()}>
        <ul className="hr-q">
          {(form.data?.questions ?? []).map((q) => <QuestionRow key={q.id} q={q} onSave={(body) => m.update.mutate({ id: q.id, body })} onRemove={() => m.remove.mutate(q.id)} />)}
        </ul>
      </QueryBoundary>
      <div className="hr-newq">
        <input className="hr-in" placeholder="نص السؤال الجديد" aria-label="نص السؤال الجديد" value={label} onChange={(e) => setLabel(e.target.value)} />
        <select className="hr-select" aria-label="النوع" value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select className="hr-select" aria-label="الخطوة" value={step} onChange={(e) => setStep(Number(e.target.value))}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>الخطوة {n}</option>)}</select>
        <label className="hr-check"><input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} /> مطلوب</label>
        <button type="button" className="btn btn--sm btn--primary" disabled={!label.trim() || m.create.isPending} onClick={() => m.create.mutate({ kind, step, label: label.trim(), required }, { onSuccess: () => setLabel('') })}>إضافة السؤال</button>
      </div>
      {(m.create.error ?? m.update.error ?? m.remove.error) != null && <p className="hr-err" role="alert">{msg(m.create.error ?? m.update.error ?? m.remove.error)}</p>}
    </div>
  )
}

function QuestionRow({ q, onSave, onRemove }: { q: FormQuestion; onSave: (b: { kind: string; step: number; label: string; help?: string | null; labelEn?: string | null; required: boolean; options?: Array<{ value: string; label: string }> }) => void; onRemove: () => void }) {
  const [label, setLabel] = useState(q.labelAr)
  const [labelEn, setLabelEn] = useState(q.labelEn ?? '')
  const [required, setRequired] = useState(q.required)
  const changed = label !== q.labelAr || required !== q.required || labelEn !== (q.labelEn ?? '')
  return (
    <li className="hr-qrow">
      <input className="hr-in" aria-label="نص السؤال" value={label} onChange={(e) => setLabel(e.target.value)} />
      <input className="hr-in" dir="ltr" aria-label="English text of the question" placeholder="English (optional)" value={labelEn} onChange={(e) => setLabelEn(e.target.value)} />
      <span className="rw-sub">خطوة {q.step} · {q.kind}{q.condition ? ' · شرطي' : ''}</span>
      <label className="hr-check"><input type="checkbox" checked={required} disabled={q.locked} onChange={(e) => setRequired(e.target.checked)} /> مطلوب</label>
      <button type="button" className="btn btn--sm" disabled={!changed} onClick={() => onSave({ kind: q.kind, step: q.step, label: label.trim(), help: q.helpAr, labelEn: labelEn.trim() || null, required, options: q.options })}>حفظ</button>
      {!q.locked && <button type="button" className="btn btn--sm" onClick={onRemove}>حذف</button>}
    </li>
  )
}

function TextsSection() {
  const texts = useHiringTexts()
  const save = useSaveHiringText()
  const [edits, setEdits] = useState<Record<string, string>>({})
  return (
    <QueryBoundary isLoading={texts.isLoading} error={texts.error} onRetry={() => void texts.refetch()}>
      <ul className="hr-texts">
        {(texts.data?.texts ?? []).map((t) => (
          <li key={t.key}>
            <label className="hr-label" htmlFor={`tx-${t.key}`}>{t.label}{t.hint ? <span className="rw-sub" dir="auto"> · الحقول: {t.hint}</span> : null}</label>
            <textarea id={`tx-${t.key}`} className="hr-ta" rows={3} value={edits[t.key] ?? t.body} onChange={(e) => setEdits((x) => ({ ...x, [t.key]: e.target.value }))} />
            <button type="button" className="btn btn--sm" disabled={save.isPending || (edits[t.key] ?? t.body) === t.body} onClick={() => save.mutate({ key: t.key, body: edits[t.key] ?? t.body })}>حفظ</button>
          </li>
        ))}
      </ul>
      {save.error != null && <p className="hr-err" role="alert">{msg(save.error)}</p>}
    </QueryBoundary>
  )
}

function DepartmentsSection() {
  const d = useDepartments()
  const link = useLinkDepartment()
  return (
    <QueryBoundary isLoading={d.isLoading} error={d.error} onRetry={() => void d.refetch()}>
      <p className="rw-sub">القسم بدون مدير يتولاه المالك. اربط قسم الماركتينج أو الحسابات أو البرمجة بقسم موجود في النظام ليتولى مديره الطلبات.</p>
      <ul className="hr-jobs">
        {(d.data?.items ?? []).map((x) => (
          <li key={x.key} className="hr-job">
            <div><strong>{x.label}</strong><span className="rw-sub"> · يتولاه: {x.handledBy}</span></div>
            {!x.core && (
              <select className="hr-select" aria-label={`ربط ${x.label}`} value={x.departmentId ?? ''} disabled={link.isPending} onChange={(e) => link.mutate({ key: x.key, departmentId: e.target.value || null })}>
                <option value="">بدون ربط (المالك)</option>
                {(d.data?.departments ?? []).map((dep) => <option key={dep.id} value={dep.id}>{dep.name}</option>)}
              </select>
            )}
          </li>
        ))}
      </ul>
      {link.error != null && <p className="hr-err" role="alert">{msg(link.error)}</p>}
    </QueryBoundary>
  )
}
