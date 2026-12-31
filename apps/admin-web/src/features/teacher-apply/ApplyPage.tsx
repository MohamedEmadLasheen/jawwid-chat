import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import lockupOnDark from '@/assets/brand/jawwid-lockup-on-dark.png'
import { COPY } from './copy'
import { autoApplyLang, formWantsEnglish, revertAutoApplyLang, useApplyLang } from './lang'
import { Toolbar } from './Toolbar'
import {
  ApplyError, serverText, completeUpload, deleteUpload, fetchForm, mintUpload, putFile, submitApplication,
  type FormDefinition, type Question,
} from './api'
import {
  asFile, buildPayload, checkFile, clearDraft, isFileKind, loadDone, loadDraft, mimeOf,
  isVisible, normaliseLink, saveDone, saveDraft, setDraftScope, validateStep, type Answer, type Answers, type Errors, type UploadItem,
} from './form'
import { QuestionField } from './QuestionField'

const TOKEN_MAX_AGE_MS = 2 * 60 * 60 * 1000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
let seq = 0
const localId = () => `u${Date.now().toString(36)}${(seq++).toString(36)}`

export function Hero({ compact, jobTitle, text }: { compact?: boolean; jobTitle?: string | null; text?: { kicker: string; title: string; intro: string; pills: string[] } }) {
  const lang = useApplyLang()
  // The teachers' forms (general and per subject) show only the kicker and the title; a staff job or a custom text keeps its intro.
  const plain = !text && !jobTitle
  return (
    <header className={`ap-hero${compact ? ' ap-hero--compact' : ''}${plain && !compact ? ' ap-hero--plain' : ''}`}>
      <div className="ap-hero__inner">
        <Toolbar />
        <img className="ap-hero__logo" src={lockupOnDark} alt={lang === 'en' ? 'Jawwid' : 'جَوِّد'} />
        {!compact && (
          <>
            <p className="ap-hero__kicker">{text ? text.kicker : jobTitle ? COPY.jobs.heroKicker(jobTitle) : COPY.hero.kicker}</p>
            <h1 className="ap-hero__title">{text ? text.title : jobTitle ? COPY.jobs.heroTitle : COPY.hero.title}</h1>
            {!plain && <p className="ap-hero__intro">{text ? text.intro : COPY.jobs.intro}</p>}
            {!plain && (text ? text.pills : COPY.jobs.pills).length > 0 && (
              <ul className="ap-pills">
                {(text ? text.pills : COPY.jobs.pills).map((p) => <li key={p}>{p}</li>)}
              </ul>
            )}
          </>
        )}
      </div>
    </header>
  )
}

/** `job` is the slug of a staff job (PD-96); without it this is the teachers' form, exactly as before. */
/** `subject` (PD-98) is one of the five subjects: that subject's own form, the subject already chosen. */
export function ApplyPage({ job, subject, audience }: { job?: string; subject?: string; audience?: 'arabs' | 'non_arabs' } = {}) {
  setDraftScope(job, subject)
  const [form, setForm] = useState<FormDefinition | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [unknownSubject, setUnknownSubject] = useState(false)
  const [answers, setAnswers] = useState<Answers>({})
  const [step, setStep] = useState(1)
  const [errors, setErrors] = useState<Errors>({})
  const [banner, setBanner] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [honeypot, setHoneypot] = useState('')
  const [donePath, setDonePath] = useState<string | null | undefined>(() => loadDone() ?? undefined)
  const [copied, setCopied] = useState(false)
  const [closed, setClosed] = useState<string | null>(null)

  const tokenRef = useRef<string>('')
  const tokenAtRef = useRef(0)
  const minFillRef = useRef(0)
  const files = useRef(new Map<string, File>())
  const refreshing = useRef<Promise<void> | null>(null)
  const pct = useRef(new Map<string, number>())
  const titleRef = useRef<HTMLHeadingElement>(null)
  const restored = useRef(false)
  const lang = useApplyLang()
  const firstLang = useRef(lang)

  // Switching language swaps the wording only: the answers, the step, the uploads and the form token stay.
  useEffect(() => {
    if (firstLang.current === lang) return
    firstLang.current = lang
    setErrors({})
    setBanner(null)
    fetchForm(job, subject)
      .then((f) => setForm((prev) => (prev && !f.closed ? { ...prev, steps: f.steps, job: f.job, subject: f.subject, questions: f.questions, closedMessage: f.closedMessage } : prev)))
      .catch(() => undefined)
  }, [lang, job, subject])

  // PD-101: English teachers, and teachers who work with non-Arabs (Quran, Arabic, Islamic Studies), get the form in English.
  // The subject is the link's or the one chosen in the general form; the answer is "non-Arabs". Their own language button wins.
  const subjectValue = form?.subject?.value ?? (typeof answers.subject === 'string' ? answers.subject : null)
  const wantsEnglish = !job && !!form && formWantsEnglish(subjectValue, typeof answers.audience_pref === 'string' ? answers.audience_pref : null)
  useEffect(() => {
    if (!form || job) return
    if (wantsEnglish) autoApplyLang()
    else revertAutoApplyLang()
  }, [wantsEnglish, form, job])

  // ---- load the questions; restore what this tab already holds ---------------------------------------------
  const load = useCallback(async () => {
    setLoadError(false)
    try {
      const f = await fetchForm(job, subject)
      if (f.closed) {
        setClosed(f.closedMessage || COPY.jobs.closedTitle)
        setForm(f)
        return
      }
      const draft = loadDraft()
      const fresh = draft?.formToken && draft.tokenAt && Date.now() - draft.tokenAt < TOKEN_MAX_AGE_MS
      tokenRef.current = fresh ? (draft!.formToken as string) : f.formToken
      tokenAtRef.current = fresh ? (draft!.tokenAt as number) : Date.now()
      minFillRef.current = f.minFillMs
      const keys = new Set(f.questions.map((q) => q.key))
      const kept: Answers = {}
      for (const [k, a] of Object.entries(draft?.answers ?? {})) if (keys.has(k)) kept[k] = a
      if (f.subject) kept.subject = f.subject.value // the link chose it; it only drives the questions that depend on it
      // PD-99: a ready link (Arabs / non-Arabs) chooses that answer; the applicant can still change it
      if (audience && keys.has('audience_pref')) kept.audience_pref = audience
      restored.current = true
      setAnswers(kept)
      setStep(Math.min(Math.max(draft?.step ?? 1, 1), f.steps.length || 1))
      setForm({ ...f, formToken: tokenRef.current })
    } catch (e) {
      if (subject && e instanceof ApplyError && e.status === 400) setUnknownSubject(true)
      else setLoadError(true)
    }
  }, [job, subject, audience])
  useEffect(() => {
    if (donePath === undefined) void load()
  }, [load, donePath])

  // ---- mirror to sessionStorage (answers and position; never file contents) -------------------------------
  useEffect(() => {
    if (!form || !restored.current || donePath !== undefined) return
    saveDraft({ step, answers, formToken: tokenRef.current, tokenAt: tokenAtRef.current })
  }, [answers, step, form, donePath])

  const allQuestions = form?.questions ?? []
  const questions = useMemo(() => allQuestions.filter((q) => isVisible(q, answers)), [allQuestions, answers])
  const steps = form?.steps ?? []
  const total = steps.length || 1
  const stepQuestions = useMemo(() => questions.filter((q) => q.step === step), [questions, step])
  const uploading = stepQuestions.some((q) => isFileKind(q) && asFile(answers[q.key]).items.some((i) => i.status === 'uploading'))

  const setAnswer = (key: string, value: Answer) => {
    setAnswers((a) => ({ ...a, [key]: value }))
    setErrors((e) => {
      if (!e[key]) return e
      const { [key]: _drop, ...rest } = e
      return rest
    })
  }
  const patchItem = (key: string, id: string, patch: Partial<UploadItem>) =>
    setAnswers((a) => {
      const f = asFile(a[key])
      return { ...a, [key]: { ...f, items: f.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) } }
    })

  // ---- the form token ---------------------------------------------------------------------------------------
  const refreshToken = useCallback(async () => {
    if (!refreshing.current) {
      refreshing.current = fetchForm(job, subject)
        .then((f) => {
          tokenRef.current = f.formToken
          tokenAtRef.current = Date.now()
          minFillRef.current = f.minFillMs
        })
        .finally(() => {
          refreshing.current = null
        })
    }
    await refreshing.current
  }, [])
  const withToken = async <T,>(run: (token: string) => Promise<T>): Promise<T> => {
    try {
      return await run(tokenRef.current)
    } catch (e) {
      if (e instanceof ApplyError && e.expired) {
        await refreshToken()
        return run(tokenRef.current)
      }
      throw e
    }
  }

  // ---- uploads: mint -> PUT with progress -> complete -------------------------------------------------------
  const runUpload = async (q: Question, file: File, id: string) => {
    patchItem(q.key, id, { status: 'uploading', progress: 0, error: undefined })
    try {
      const grant = await withToken((token) =>
        mintUpload({ formToken: token, job, subject, questionKey: q.key, fileName: file.name, mimeType: mimeOf(file), byteSize: file.size }),
      )
      await putFile(grant, file, (fraction) => {
        const p = Math.round(fraction * 100)
        if (pct.current.get(id) === p) return
        pct.current.set(id, p)
        patchItem(q.key, id, { progress: fraction })
      })
      await withToken((token) => completeUpload(grant.uploadId, token, job, subject))
      files.current.delete(id)
      patchItem(q.key, id, { status: 'done', progress: 1, uploadId: grant.uploadId })
    } catch (e) {
      const message = e instanceof ApplyError ? (e.network ? COPY.files.network : serverText(e, COPY.files.failed)) : COPY.files.failed
      patchItem(q.key, id, { status: 'error', error: message })
    }
  }

  const addFiles = (q: Question, picked: File[]) => {
    if (!form) return
    const max = q.kind === 'video' || q.kind === 'audio' ? 1 : form.limits.maxFilesPerQuestion
    const current = asFile(answers[q.key])
    const room = Math.max(0, max - current.items.length)
    const accepted: UploadItem[] = []
    const queue: Array<{ file: File; id: string }> = []
    let problem: string | null = picked.length > room ? COPY.files.tooMany : null
    for (const file of picked.slice(0, room)) {
      const bad = checkFile(q, file, form.limits)
      if (bad) {
        problem = `${file.name}: ${bad}`
        continue
      }
      const id = localId()
      files.current.set(id, file)
      queue.push({ file, id })
      accepted.push({ id, name: file.name, size: file.size, status: 'uploading', progress: 0, ...(q.kind === 'audio' && typeof URL.createObjectURL === 'function' ? { previewUrl: URL.createObjectURL(file) } : {}) })
    }
    setAnswers((a) => {
      const f = asFile(a[q.key])
      return { ...a, [q.key]: { ...f, items: [...f.items, ...accepted] } }
    })
    setErrors((e) => {
      const { [q.key]: _drop, ...rest } = e
      return problem ? { ...rest, [q.key]: problem } : rest
    })
    for (const { file, id } of queue) void runUpload(q, file, id)
  }

  const retryItem = (q: Question, item: UploadItem) => {
    const file = files.current.get(item.id)
    if (!file) {
      removeItem(q, item)
      return
    }
    void runUpload(q, file, item.id)
  }

  const removeItem = (q: Question, item: UploadItem) => {
    files.current.delete(item.id)
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
    setAnswers((a) => {
      const f = asFile(a[q.key])
      return { ...a, [q.key]: { ...f, items: f.items.filter((i) => i.id !== item.id) } }
    })
    if (item.uploadId) void deleteUpload(item.uploadId, tokenRef.current).catch(() => undefined)
  }

  // ---- navigation -------------------------------------------------------------------------------------------
  const focusFirst = (errs: Errors, within: Question[]) => {
    const first = within.find((q) => errs[q.key])
    if (!first) return
    setTimeout(() => {
      const el = document.getElementById(`q-${first.key}`)
      el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
      el?.focus?.({ preventScroll: true })
    }, 0)
  }
  const toTop = () => setTimeout(() => titleRef.current?.scrollIntoView?.({ block: 'start' }), 0)

  /** A link typed and not added becomes a link, so Next never loses it. */
  const commitDrafts = (): Answers => {
    const next = { ...answers }
    for (const q of stepQuestions) {
      if (!isFileKind(q)) continue
      const f = asFile(next[q.key])
      const link = normaliseLink(f.draft)
      if (link) next[q.key] = { ...f, links: f.links.includes(link) ? f.links : [...f.links, link], draft: '' }
    }
    return next
  }

  const goNext = () => {
    setBanner(null)
    const committed = commitDrafts()
    const errs = validateStep(questions, committed, step)
    setAnswers(committed)
    setErrors(errs)
    if (Object.keys(errs).length) {
      focusFirst(errs, stepQuestions)
      return
    }
    setStep((s) => Math.min(s + 1, total))
    toTop()
  }
  const goBack = () => {
    setBanner(null)
    setErrors({})
    setStep((s) => Math.max(1, s - 1))
    toTop()
  }

  // ---- submit -----------------------------------------------------------------------------------------------
  const submit = async () => {
    if (submitting) return
    setBanner(null)
    const committed = commitDrafts()
    setAnswers(committed)
    const all: Errors = {}
    let firstStep = 0
    for (const s of steps) {
      const e = validateStep(questions, committed, s.step)
      if (Object.keys(e).length) {
        Object.assign(all, e)
        if (!firstStep) firstStep = s.step
      }
    }
    if (firstStep) {
      setErrors(all)
      setStep(firstStep)
      setBanner(COPY.fixErrors)
      focusFirst(all, questions.filter((q) => q.step === firstStep))
      return
    }
    setSubmitting(true)
    const payload = buildPayload(questions, committed)
    const attempt = () => submitApplication({ formToken: tokenRef.current, job, subject, website: honeypot, answers: payload })
    try {
      let result
      try {
        result = await attempt()
      } catch (e) {
        if (!(e instanceof ApplyError && e.expired)) throw e
        // The page sat open past the token's life: a new token, the same answers, and the minimum fill time once more.
        await refreshToken()
        await sleep(Math.min(minFillRef.current, 15000))
        result = await attempt()
      }
      clearDraft()
      files.current.clear()
      if (result.trackingPath) saveDone(result.trackingPath)
      setDonePath(result.trackingPath ?? null)
      toTop()
    } catch (e) {
      handleSubmitError(e)
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmitError = (e: unknown) => {
    if (!(e instanceof ApplyError)) return setBanner(COPY.submitGeneric)
    if (e.network) return setBanner(COPY.submitNetwork)
    if (e.status === 409) {
      setErrors((x) => ({ ...x, email: serverText(e, COPY.duplicate) }))
      return setBanner(serverText(e, COPY.duplicate))
    }
    if (e.status === 429) return setBanner(COPY.rateLimited)
    if (e.status === 400) {
      const known = new Set(allQuestions.map((q) => q.key))
      const fields = e.fields.filter((f) => known.has(f.field))
      if (fields.length) {
        const errs: Errors = {}
        for (const f of fields) errs[f.field] = serverText(f, COPY.required)
        const first = questions.filter((q) => errs[q.key]).sort((a, b) => a.step - b.step)[0]
        setErrors(errs)
        if (first) {
          setStep(first.step)
          focusFirst(errs, questions.filter((q) => q.step === first.step))
        }
        return setBanner(COPY.fixErrors)
      }
      return setBanner(serverText(e, COPY.submitGeneric))
    }
    setBanner(COPY.submitGeneric)
  }

  // ---- screens ----------------------------------------------------------------------------------------------
  if (donePath !== undefined) {
    const url = donePath ? `${window.location.origin}${donePath}` : null
    const copy = async () => {
      if (!url) return
      try {
        await navigator.clipboard.writeText(url)
        setCopied(true)
        setTimeout(() => setCopied(false), 2500)
      } catch {
        // Clipboard blocked: the link is selectable on screen.
      }
    }
    return (
      <div className="ap-page">
        <Hero compact />
        <main className="ap-main">
          <section className="ap-card ap-thanks" aria-live="polite">
            <div className="ap-thanks__mark" aria-hidden="true">✓</div>
            <h1 ref={titleRef} className="ap-h">{COPY.thanks.title}</h1>
            <p className="ap-lead">{COPY.thanks.body}</p>
            {url && donePath && (
              <div className="ap-track">
                <span className="ap-track__label">{COPY.thanks.linkLabel}</span>
                <div className="ap-track__row">
                  <input className="ap-input" readOnly dir="ltr" value={url} aria-label={COPY.thanks.linkLabel} onFocus={(e) => e.currentTarget.select()} />
                  <button type="button" className="ap-btn ap-btn--soft" onClick={copy}>{copied ? COPY.thanks.copied : COPY.thanks.copy}</button>
                </div>
                <p className="ap-help">{COPY.thanks.keep}</p>
                <Link className="ap-btn ap-btn--primary ap-btn--block" to={donePath}>{COPY.thanks.open}</Link>
              </div>
            )}
          </section>
        </main>
        <Footer />
      </div>
    )
  }

  if (unknownSubject) return <Navigate to="/apply" replace />

  if (!form) {
    return (
      <div className="ap-page">
        <Hero />
        <main className="ap-main">
          <section className="ap-card ap-center" aria-live="polite">
            {loadError ? (
              <>
                <p className="ap-lead">{COPY.loadFailed}</p>
                <button type="button" className="ap-btn ap-btn--primary" onClick={() => void load()}>{COPY.retry}</button>
              </>
            ) : (
              <p className="ap-lead">{COPY.loading}</p>
            )}
          </section>
        </main>
        <Footer />
      </div>
    )
  }

  if (closed) {
    return (
      <div className="ap-page">
        <Hero compact />
        <main className="ap-main">
          <section className="ap-card ap-center" aria-live="polite">
            <h1 className="ap-h">{closed}</h1>
            <p className="ap-lead">{COPY.jobs.closedBody}</p>
            <Link className="ap-btn ap-btn--primary" to="/apply/jobs">{COPY.jobs.seeOpen}</Link>
          </section>
        </main>
        <Footer />
      </div>
    )
  }

  const current = steps.find((s) => s.step === step)
  const last = step >= total
  return (
    <div className="ap-page">
      <Hero compact={step > 1} jobTitle={form.job?.title ?? null} />
      <main className="ap-main">
        <form
          className="ap-card"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            if (last) void submit()
            else goNext()
          }}
        >
          {form.subject && <p className="ap-subject" data-testid="apply-subject">{COPY.subjectLine(form.subject.label)}</p>}
          <div className="ap-progress">
            <div className="ap-progress__top">
              <span>{COPY.progress(step, total)}</span>
              <span>{Math.round((step / total) * 100)}{lang === 'en' ? '%' : '٪'}</span>
            </div>
            <div className="ap-bar ap-bar--lg" role="progressbar" aria-label={COPY.progress(step, total)} aria-valuemin={1} aria-valuemax={total} aria-valuenow={step}>
              <span className="ap-bar__fill" style={{ inlineSize: `${(step / total) * 100}%` }} />
            </div>
            <ol className="ap-dots" aria-hidden="true">
              {steps.map((s) => (
                <li key={s.step} className={s.step < step ? 'is-done' : s.step === step ? 'is-now' : ''}>
                  <span>{s.step < step ? '✓' : s.step}</span>
                  <em>{s.title}</em>
                </li>
              ))}
            </ol>
          </div>

          <h2 className="ap-h ap-h--step" ref={titleRef} tabIndex={-1}>{current?.title}</h2>

          {stepQuestions.map((q) => (
            <QuestionField
              key={q.id}
              q={q}
              value={answers[q.key]}
              error={errors[q.key]}
              limits={form.limits}
              onChange={(v) => setAnswer(q.key, v)}
              onFiles={(picked) => addFiles(q, picked)}
              onRetry={(item) => retryItem(q, item)}
              onRemoveItem={(item) => removeItem(q, item)}
            />
          ))}

          {/* A person never sees or fills this; a robot does. */}
          <div className="ap-hp" aria-hidden="true">
            <label>
              website
              <input type="text" name="website" tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} data-testid="honeypot" />
            </label>
          </div>

          {banner && <div className="ap-banner" role="alert">{banner}</div>}
          {uploading && <div className="ap-note" role="status">{COPY.waitUploads}</div>}

          <div className="ap-actions">
            {step > 1 && (
              <button type="button" className="ap-btn ap-btn--ghost" onClick={goBack} disabled={submitting}>{COPY.back}</button>
            )}
            <button type="submit" className="ap-btn ap-btn--primary ap-actions__main" disabled={uploading || submitting}>
              {last ? (submitting ? COPY.submitting : COPY.submit) : COPY.next}
            </button>
          </div>
          <p className="ap-saved">{COPY.savedNote}</p>
        </form>
      </main>
      <Footer />
    </div>
  )
}

function Footer() {
  return <footer className="ap-footer">{COPY.footer}</footer>
}
