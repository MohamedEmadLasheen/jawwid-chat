import { useRef, useState } from 'react'
import { COPY } from './copy'
import { dateLocale } from './lang'
import { ApplyError, serverText, completeTaskUpload, mintTaskUpload, putFile, submitTask, type StatusTask, type StatusView } from './api'
import { AudioRecorder } from './AudioRecorder'
import { formatSize, mimeOf, normaliseLink } from './form'

interface Attached {
  id: string
  name: string
  size: number
  status: 'uploading' | 'done' | 'error'
  uploadId?: string
  error?: string
}

const dayTime = (iso: string) =>
  new Intl.DateTimeFormat(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }).format(new Date(iso))

let seq = 0

/** One practical task: its text, the due date, what the applicant already sent, and a box to answer (text, voice, files, links). */
function TaskCard({ task, token, onUpdated, maxBytes }: { task: StatusTask; token: string; onUpdated: (v: StatusView) => void; maxBytes: number }) {
  const [text, setText] = useState('')
  const [links, setLinks] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const [files, setFiles] = useState<Attached[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const patch = (id: string, p: Partial<Attached>) => setFiles((f) => f.map((x) => (x.id === id ? { ...x, ...p } : x)))
  const addFile = async (file: File) => {
    const id = `f${Date.now().toString(36)}${seq++}`
    if (file.size > maxBytes) {
      setError(COPY.files.tooBig(Math.round(maxBytes / 1048576)))
      return
    }
    setError(null)
    setFiles((f) => [...f, { id, name: file.name, size: file.size, status: 'uploading' }])
    try {
      const grant = await mintTaskUpload(token, { fileName: file.name, mimeType: mimeOf(file), byteSize: file.size })
      await putFile(grant, file, () => undefined)
      await completeTaskUpload(token, grant.uploadId)
      patch(id, { status: 'done', uploadId: grant.uploadId })
    } catch (e) {
      patch(id, { status: 'error', error: e instanceof ApplyError ? serverText(e, COPY.files.failed) : COPY.files.failed })
    }
  }
  const addLink = () => {
    const l = normaliseLink(draft)
    if (!l) return
    setLinks((x) => (x.includes(l) ? x : [...x, l]))
    setDraft('')
  }
  const uploading = files.some((f) => f.status === 'uploading')

  const send = async () => {
    const pending = normaliseLink(draft)
    const allLinks = pending && !links.includes(pending) ? [...links, pending] : links
    const uploadIds = files.filter((f) => f.status === 'done' && f.uploadId).map((f) => f.uploadId as string)
    if (!text.trim() && !allLinks.length && !uploadIds.length) {
      setError(COPY.task.empty)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const v = await submitTask(token, task.id, { text: text.trim(), links: allLinks, uploadIds })
      setText('')
      setLinks([])
      setDraft('')
      setFiles([])
      onUpdated(v)
    } catch (e) {
      setError(e instanceof ApplyError ? (e.network ? COPY.submitNetwork : serverText(e, COPY.submitGeneric)) : COPY.submitGeneric)
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="ap-task" data-testid="task">
      <p className="ap-task__body" dir="auto">{task.body}</p>
      <p className="ap-task__due">{COPY.task.due}: {dayTime(task.dueAt)}</p>
      {task.overdue && <p className="ap-help">{COPY.task.overdue}</p>}
      {task.submissions.map((s) => (
        <div key={s.id} className="ap-task__sent">
          <strong>✓ {COPY.task.sent}{s.late ? ` (${COPY.task.late})` : ''}</strong>
          {s.text && <p className="ap-task__body" dir="auto">{s.text}</p>}
          {s.files.map((f) => <div key={f.id} dir="auto">{f.name ?? f.kind} · {formatSize(f.byteSize)}</div>)}
          {s.links.map((l) => <div key={l} dir="ltr">{l}</div>)}
        </div>
      ))}
      {task.canSubmit && (
        <div className="ap-task__form">
          <label className="ap-label" htmlFor={`t-${task.id}`}><span className="ap-label__text">{COPY.task.textLabel}</span></label>
          <textarea id={`t-${task.id}`} className="ap-input ap-textarea" rows={5} value={text} onChange={(e) => setText(e.target.value)} />
          <AudioRecorder disabled={busy} onRecorded={(f) => void addFile(f)} />
          <input ref={input} className="ap-sr" type="file" tabIndex={-1} aria-label={COPY.task.addFile} data-testid="task-file"
            onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; f.forEach((x) => void addFile(x)) }} />
          <button type="button" className="ap-btn ap-btn--soft" onClick={() => input.current?.click()}>📎 {COPY.task.addFile}</button>
          {files.length > 0 && (
            <ul className="ap-file-list">
              {files.map((f) => (
                <li key={f.id} className={`ap-file ap-file--${f.status}`}>
                  <div className="ap-file__row">
                    <span className="ap-file__name" dir="auto">{f.name}</span>
                    <span className="ap-file__size">{formatSize(f.size)}</span>
                  </div>
                  <div className="ap-file__row">
                    {f.status === 'uploading' && <span>{COPY.files.uploading}…</span>}
                    {f.status === 'done' && <span className="ap-file__ok">✓ {COPY.files.done}</span>}
                    {f.status === 'error' && <span className="ap-file__err" role="alert">{f.error}</span>}
                    <button type="button" className="ap-link" onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))}>{COPY.files.remove}</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {links.map((l) => (
            <div key={l} className="ap-linkrow">
              <span className="ap-linkrow__url" dir="ltr">{l}</span>
              <button type="button" className="ap-link" onClick={() => setLinks((x) => x.filter((y) => y !== l))}>{COPY.files.removeLink}</button>
            </div>
          ))}
          <div className="ap-linkadd">
            <input className="ap-input" type="url" inputMode="url" dir="ltr" placeholder={COPY.files.linkPlaceholder} aria-label={COPY.task.link}
              value={draft} onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink() } }} />
            <button type="button" className="ap-btn ap-btn--soft" onClick={addLink} disabled={!normaliseLink(draft)}>{COPY.files.addLink}</button>
          </div>
          {error && <div className="ap-banner" role="alert">{error}</div>}
          <button type="button" className="ap-btn ap-btn--primary ap-btn--block" onClick={() => void send()} disabled={busy || uploading}>
            {busy ? COPY.task.submitting : COPY.task.submit}
          </button>
          {task.submissions.length > 0 && <p className="ap-help">{COPY.task.again}</p>}
        </div>
      )}
    </article>
  )
}

export function TaskSection({ view, token, onUpdated }: { view: StatusView; token: string; onUpdated: (v: StatusView) => void }) {
  const tasks = view.tasks ?? []
  if (!tasks.length) return null
  const maxBytes = view.limits?.file.maxBytes ?? 10 * 1048576
  return (
    <section className="ap-card" aria-labelledby="ap-tasks">
      <h2 className="ap-h ap-h--sm" id="ap-tasks">{COPY.task.title}</h2>
      {tasks.map((t) => <TaskCard key={t.id} task={t} token={token} onUpdated={onUpdated} maxBytes={Math.max(maxBytes, view.limits?.audio?.maxBytes ?? 0, view.limits?.video.maxBytes ?? 0)} />)}
    </section>
  )
}
