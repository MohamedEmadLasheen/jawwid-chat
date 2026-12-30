import { useState } from 'react'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { FilterChips } from '@/shared/components/FilterChips'
import { Icon } from '@/shared/components/Icon'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { QueryBoundary } from '@/shared/components/States'
import type { AudienceLink, FormQuestion, QuestionBody, QuestionKind, SavedText } from './api'
import { KIND_LABEL, STEP_LABEL, T, subjectPair, useCopy } from './copy'
import { useCreateSubject, useFormMutations, useFormQuestions, useSavedTexts, useSaveText, useSubjectForms } from './hooks'

type Tab = 'questions' | 'subjects' | 'texts'

/** The form's questions and the saved texts. Whoever can see the page can change them; the server decides again. */
export function ApplicantSettings() {
  const tx = useCopy()
  const [tab, setTab] = useState<Tab>('questions')
  return (
    <section className="sheet tap-settings" aria-label={tx(T.settingsTitle)}>
      <div className="tap-settings__head">
        <h2 className="tap-step__title">{tx(T.settingsTitle)}</h2>
        <p className="field__hint">{tx(T.settingsSubtitle)}</p>
        <FilterChips<Tab>
          variant="tabs"
          label={tx(T.settingsTitle)}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'questions', label: tx(T.tabQuestions) },
            { value: 'subjects', label: tx(T.tabSubjects) },
            { value: 'texts', label: tx(T.tabTexts) },
          ]}
        />
      </div>
      {tab === 'questions' ? <QuestionsEditor /> : tab === 'subjects' ? <SubjectForms /> : <TextsEditor />}
    </section>
  )
}

function errorText(e: unknown, locale: 'ar' | 'en', fallback: string): string {
  return e instanceof ApiError ? e.localized(locale) : fallback
}

/** PD-98: each subject has its own direct link and its own form; the general form keeps its link too. PD-99: more subjects, ready links, add one. */
function SubjectForms() {
  const tx = useCopy()
  const list = useSubjectForms()
  const [editing, setEditing] = useState<{ key: string; title: string } | null>(null)
  const [adding, setAdding] = useState(false)
  const [copied, setCopied] = useState('')
  const copy = async (key: string, path: string, url: string | null) => {
    try {
      await navigator.clipboard.writeText(url ?? `${window.location.origin}${path}`)
      setCopied(key)
      setTimeout(() => setCopied(''), 2000)
    } catch { /* the link is shown on the row */ }
  }
  if (editing) {
    return (
      <div className="tap-settings__body" data-testid="subject-form-editor">
        <div className="tap-buttons">
          <button type="button" className="btn" onClick={() => setEditing(null)}>{tx(T.backToSubjects)}</button>
          <strong>{tx(T.subjectFormOf)} {editing.title}</strong>
        </div>
        <QuestionsEditor subject={editing.key} />
      </div>
    )
  }
  const rows = [
    ...(list.data?.subjects ?? []).map((s) => ({ key: s.subject, title: tx(subjectPair(s.subject, { ar: s.nameAr, en: s.nameEn })), path: s.path, url: s.url, hint: `${s.questionCount} ${tx(T.questionsCount)}`, subject: s.subject, audienceLinks: s.audienceLinks })),
    ...(list.data ? [{ key: 'general', title: tx(T.generalForm), path: list.data.general.path, url: list.data.general.url, hint: tx(T.generalFormHint), subject: undefined, audienceLinks: [] as AudienceLink[] }] : []),
  ]
  return (
    <QueryBoundary isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
      <div className="tap-settings__body">
        <div className="tap-buttons">
          <p className="field__hint">{tx(T.subjectsHint)}</p>
          <button type="button" className="btn btn--primary" onClick={() => setAdding(true)}>
            <Icon name="plus" size={16} />
            {tx(T.addSubject)}
          </button>
        </div>
        <ul className="tap-qlist">
          {rows.map((r) => (
            <li key={r.key} className="tap-q" data-testid={`subject-${r.key}`}>
              <div className="tap-q__main">
                <span className="tap-q__label" dir="auto">{r.title}</span>
                <span className="rw-sub" dir="ltr">{r.url ?? r.path} · <span dir="auto">{r.hint}</span></span>
                {r.audienceLinks.map((a) => (
                  <span key={a.audience} className="rw-sub" dir="ltr" data-testid={`subject-${r.key}-${a.audience}-link`}>{a.url ?? a.path}</span>
                ))}
              </div>
              <div className="tap-q__actions">
                <button type="button" className="btn btn--sm" aria-label={`${tx(T.copyLink)}: ${r.title}`} onClick={() => void copy(r.key, r.path, r.url)}>
                  {copied === r.key ? tx(T.copied) : tx(T.copyLink)}
                </button>
                {r.audienceLinks.map((a) => {
                  const k = `${r.key}-${a.audience}`
                  const label = a.audience === 'arabs' ? tx(T.copyArabsLink) : tx(T.copyNonArabsLink)
                  return (
                    <button key={k} type="button" className="btn btn--sm" aria-label={`${label}: ${r.title}`} title={a.audience === 'arabs' ? tx(T.arabsLinkHint) : tx(T.nonArabsLinkHint)} onClick={() => void copy(k, a.path, a.url)}>
                      {copied === k ? tx(T.copied) : label}
                    </button>
                  )
                })}
                {r.subject ? (
                  <button type="button" className="btn btn--sm" aria-label={`${tx(T.editForm)}: ${r.title}`} onClick={() => setEditing({ key: r.subject!, title: r.title })}>{tx(T.editForm)}</button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </div>
      {adding && <AddSubjectDialog onClose={() => setAdding(false)} />}
    </QueryBoundary>
  )
}

/** PD-99: "إضافة مادة": the Arabic and the English name; the link and a copy of the general form are made at once. */
function AddSubjectDialog({ onClose }: { onClose: () => void }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const create = useCreateSubject()
  const [nameAr, setNameAr] = useState('')
  const [nameEn, setNameEn] = useState('')
  const ready = nameAr.trim().length > 0 && nameEn.trim().length > 0
  return (
    <Dialog
      title={tx(T.addSubject)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={create.isPending} />
          <button
            type="button"
            className="btn btn--primary"
            disabled={!ready || create.isPending}
            onClick={() => create.mutate({ nameAr: nameAr.trim(), nameEn: nameEn.trim() }, { onSuccess: onClose })}
          >
            {tx(T.createSubject)}
          </button>
        </>
      }
    >
      <div className="tap-dialog">
        <p className="field__hint">{tx(T.addSubjectHint)}</p>
        <label className="field">
          <span className="field__label">{tx(T.subjectNameAr)}</span>
          <input className="input" dir="rtl" lang="ar" maxLength={80} value={nameAr} onChange={(e) => setNameAr(e.target.value)} />
        </label>
        <label className="field">
          <span className="field__label">{tx(T.subjectNameEn)}</span>
          <input className="input" dir="ltr" lang="en" maxLength={80} value={nameEn} onChange={(e) => setNameEn(e.target.value)} />
        </label>
        {create.error != null && (
          <div className="field__error" role="alert">
            {errorText(create.error, locale, tx(T.subjectFailed))}
          </div>
        )}
      </div>
    </Dialog>
  )
}

function QuestionsEditor({ subject }: { subject?: string } = {}) {
  const tx = useCopy()
  const { locale } = useI18n()
  const form = useFormQuestions(subject)
  const m = useFormMutations(subject)
  const [editing, setEditing] = useState<FormQuestion | 'new' | null>(null)
  const [removing, setRemoving] = useState<FormQuestion | null>(null)
  const all = form.data?.questions ?? []
  const steps = [1, 2, 3, 4]

  const orderOf = (list: FormQuestion[]) => steps.flatMap((s) => list.filter((q) => q.step === s))
  const shift = (q: FormQuestion, dir: -1 | 1) => {
    const sameStep = orderOf(all).filter((x) => x.step === q.step)
    const i = sameStep.findIndex((x) => x.id === q.id)
    const j = i + dir
    if (j < 0 || j >= sameStep.length) return
    const swapped = [...sameStep]
    ;[swapped[i], swapped[j]] = [swapped[j]!, swapped[i]!]
    const next = steps.flatMap((s) => (s === q.step ? swapped : all.filter((x) => x.step === s)))
    m.reorder.mutate(next.map((x) => ({ id: x.id, step: x.step })))
  }

  return (
    <QueryBoundary isLoading={form.isLoading} error={form.error} onRetry={() => void form.refetch()}>
      <div className="tap-settings__body">
        <div className="tap-buttons">
          <button type="button" className="btn btn--primary" onClick={() => setEditing('new')}>
            <Icon name="plus" size={16} />
            {tx(T.addQuestion)}
          </button>
        </div>
        {(m.reorder.error ?? m.remove.error) != null && (
          <div className="field__error" role="alert">
            {errorText(m.reorder.error ?? m.remove.error, locale, tx(T.loadFailed))}
          </div>
        )}
        {steps.map((s) => {
          const list = all.filter((q) => q.step === s)
          return (
            <div key={s} className="tap-qstep">
              <h3 className="tap-qstep__title">{tx(STEP_LABEL[s]!)}</h3>
              <ul className="tap-qlist">
                {list.map((q, i) => (
                  <li key={q.id} className="tap-q" data-testid={`question-${q.key}`}>
                    <div className="tap-q__main">
                      <span className="tap-q__label" dir="auto">
                        {q.locked && (
                          <span className="tap-lockicon" title={tx(T.locked)}>
                            <Icon name="lock" size={14} />
                            <span className="sr-only">{tx(T.locked)}</span>
                          </span>
                        )}
                        {q.labelAr}
                      </span>
                      <span className="rw-sub">
                        {tx(KIND_LABEL[q.kind])} · {q.required ? tx(T.required) : tx(T.optional)}
                      </span>
                    </div>
                    <div className="tap-q__actions">
                      <button type="button" className="btn btn--sm" aria-label={`${tx(T.moveUp)}: ${q.labelAr}`} disabled={i === 0 || m.reorder.isPending} onClick={() => shift(q, -1)}>
                        <Icon name="arrowUp" size={14} />
                      </button>
                      <button type="button" className="btn btn--sm" aria-label={`${tx(T.moveDown)}: ${q.labelAr}`} disabled={i === list.length - 1 || m.reorder.isPending} onClick={() => shift(q, 1)}>
                        <Icon name="arrowDown" size={14} />
                      </button>
                      <button type="button" className="btn btn--sm" aria-label={`${tx(T.editQuestion)}: ${q.labelAr}`} onClick={() => setEditing(q)}>
                        {tx(T.editQuestion)}
                      </button>
                      {!q.locked && (
                        <button type="button" className="btn btn--sm" aria-label={`${tx(T.removeQuestion)}: ${q.labelAr}`} onClick={() => setRemoving(q)}>
                          {tx(T.removeQuestion)}
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
      {editing && <QuestionDialog question={editing === 'new' ? null : editing} subject={subject} onClose={() => setEditing(null)} />}
      {removing && (
        <Dialog
          title={tx(T.removeQuestion)}
          onClose={() => setRemoving(null)}
          footer={
            <>
              <DialogCancelButton onClick={() => setRemoving(null)} />
              <button type="button" className="btn btn--danger" disabled={m.remove.isPending} onClick={() => m.remove.mutate(removing.id, { onSuccess: () => setRemoving(null) })}>
                {tx(T.confirmRemoveBtn)}
              </button>
            </>
          }
        >
          <p dir="auto">
            <strong>{removing.labelAr}</strong>
          </p>
          <p>{tx(T.confirmRemove)}</p>
          {m.remove.error != null && (
            <div className="field__error" role="alert">
              {errorText(m.remove.error, locale, tx(T.loadFailed))}
            </div>
          )}
        </Dialog>
      )}
    </QueryBoundary>
  )
}

const KINDS: QuestionKind[] = ['text', 'textarea', 'number', 'choice', 'multichoice', 'yesno', 'files', 'video', 'audio']
const newValue = () => `opt_${Math.random().toString(36).slice(2, 8)}`

function QuestionDialog({ question, subject, onClose }: { question: FormQuestion | null; subject?: string; onClose: () => void }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const m = useFormMutations(subject)
  const locked = question?.locked === true
  const [label, setLabel] = useState(question?.labelAr ?? '')
  const [help, setHelp] = useState(question?.helpAr ?? '')
  const [labelEn, setLabelEn] = useState(question?.labelEn ?? '')
  const [helpEn, setHelpEn] = useState(question?.helpEn ?? '')
  const [kind, setKind] = useState<QuestionKind>(question?.kind ?? 'text')
  const [step, setStep] = useState(question?.step ?? 1)
  const [required, setRequired] = useState(locked ? true : (question?.required ?? false))
  const [options, setOptions] = useState<Array<{ value: string; label: string }>>(question?.options?.length ? question.options : [{ value: newValue(), label: '' }, { value: newValue(), label: '' }])
  const fixedOptions = question?.key === 'subject'
  const hasOptions = kind === 'choice' || kind === 'multichoice'
  const pending = m.create.isPending || m.update.isPending
  const error = m.create.error ?? m.update.error

  const save = () => {
    const body: QuestionBody = { kind, step, label: label.trim(), help: help.trim() || null, labelEn: labelEn.trim() || null, helpEn: helpEn.trim() || null, required: locked ? true : required }
    if (hasOptions) body.options = options.filter((o) => o.label.trim()).map((o) => ({ value: o.value, label: o.label.trim() }))
    if (question) m.update.mutate({ id: question.id, body }, { onSuccess: onClose })
    else m.create.mutate(body, { onSuccess: onClose })
  }

  return (
    <Dialog
      title={question ? tx(T.editQuestion) : tx(T.addQuestion)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={pending} />
          <button type="button" className="btn btn--primary" disabled={!label.trim() || pending} onClick={save}>
            {tx(T.saveQuestion)}
          </button>
        </>
      }
    >
      <div className="tap-dialog">
        <label className="field">
          <span className="field__label">{tx(T.questionText)}</span>
          <input className="input" dir="auto" maxLength={300} value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <label className="field">
          <span className="field__label">{tx(T.questionHelp)}</span>
          <input className="input" dir="auto" maxLength={300} value={help} onChange={(e) => setHelp(e.target.value)} />
        </label>
        <label className="field">
          <span className="field__label">English text of the question (optional, shown on the English form)</span>
          <input className="input" dir="ltr" maxLength={300} value={labelEn} onChange={(e) => setLabelEn(e.target.value)} />
        </label>
        <label className="field">
          <span className="field__label">English help line (optional)</span>
          <input className="input" dir="ltr" maxLength={300} value={helpEn} onChange={(e) => setHelpEn(e.target.value)} />
        </label>
        <div className="field">
          <span className="field__label" id="tap-q-kind">{tx(T.questionKind)}</span>
          <SearchableSelect aria-labelledby="tap-q-kind" value={kind} disabled={locked} clearable={false} onValueChange={(v) => setKind(v as QuestionKind)} options={KINDS.map((k) => ({ value: k, label: tx(KIND_LABEL[k]) }))} />
          {locked && <span className="field__hint">{tx(T.lockedKind)}</span>}
        </div>
        <div className="field">
          <span className="field__label" id="tap-q-step">{tx(T.questionStep)}</span>
          <SearchableSelect aria-labelledby="tap-q-step" value={String(step)} clearable={false} onValueChange={(v) => setStep(Number(v))} options={[1, 2, 3, 4].map((s) => ({ value: String(s), label: tx(STEP_LABEL[s]!) }))} />
        </div>
        <label className="tap-check">
          <input type="checkbox" checked={required} disabled={locked} onChange={(e) => setRequired(e.target.checked)} />
          {tx(T.requiredCheck)}
        </label>
        {locked && <span className="field__hint">{tx(T.lockedRequired)}</span>}
        {hasOptions && (
          <fieldset className="tap-fieldset">
            <legend className="field__label">{tx(T.options)}</legend>
            {fixedOptions ? (
              <>
                <ul className="tap-optlist">
                  {options.map((o) => (
                    <li key={o.value}>{o.label}</li>
                  ))}
                </ul>
                <span className="field__hint">{tx(T.subjectOptionsFixed)}</span>
              </>
            ) : (
              <>
                {options.map((o, i) => (
                  <div key={o.value} className="tap-optrow">
                    <input className="input" dir="auto" aria-label={tx(T.optionN, { n: i + 1 })} value={o.label} onChange={(e) => setOptions((cur) => cur.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                    <button type="button" className="btn btn--sm" aria-label={tx(T.removeOption)} onClick={() => setOptions((cur) => cur.filter((_, j) => j !== i))}>
                      <Icon name="close" size={14} />
                    </button>
                  </div>
                ))}
                <button type="button" className="btn btn--sm" onClick={() => setOptions((cur) => [...cur, { value: newValue(), label: '' }])}>
                  <Icon name="plus" size={14} />
                  {tx(T.addOption)}
                </button>
              </>
            )}
          </fieldset>
        )}
        {error != null && (
          <div className="field__error" role="alert">
            {errorText(error, locale, tx(T.loadFailed))}
          </div>
        )}
      </div>
    </Dialog>
  )
}

function TextsEditor() {
  const tx = useCopy()
  const texts = useSavedTexts()
  const list = texts.data?.texts ?? []
  const stages = list.filter((t) => t.key.startsWith('stage.'))
  const trial = list.filter((t) => t.key.startsWith('trial.'))
  return (
    <QueryBoundary isLoading={texts.isLoading} error={texts.error} onRetry={() => void texts.refetch()}>
      <div className="tap-settings__body">
        <h3 className="tap-qstep__title">{tx(T.textGroupStages)}</h3>
        {stages.map((t) => (
          <TextRow key={t.key} item={t} />
        ))}
        <h3 className="tap-qstep__title">{tx(T.textGroupTrial)}</h3>
        {trial.map((t) => (
          <TextRow key={t.key} item={t} />
        ))}
      </div>
    </QueryBoundary>
  )
}

function TextRow({ item }: { item: SavedText }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const save = useSaveText()
  const [body, setBody] = useState(item.body)
  const [saved, setSaved] = useState(false)
  const id = `tap-text-${item.key}`
  return (
    <div className="tap-text" data-testid={`text-${item.key}`}>
      <label className="field__label" htmlFor={id}>
        {item.label}
      </label>
      {item.hint && (
        <span className="field__hint">
          {tx(T.placeholders, { list: item.hint })}
        </span>
      )}
      <textarea id={id} className="textarea" rows={4} dir="auto" maxLength={4000} value={body} onChange={(e) => { setBody(e.target.value); setSaved(false) }} />
      {save.error != null && (
        <div className="field__error" role="alert">
          {errorText(save.error, locale, tx(T.loadFailed))}
        </div>
      )}
      <div className="tap-buttons">
        <button type="button" className="btn btn--sm btn--primary" disabled={!body.trim() || body === item.body || save.isPending} onClick={() => save.mutate({ key: item.key, body: body.trim() }, { onSuccess: () => setSaved(true) })}>
          {tx(T.saveText)}
        </button>
        {saved && <span className="field__hint" role="status">{tx(T.savedText)}</span>}
      </div>
    </div>
  )
}
