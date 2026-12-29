import { useRef } from 'react'
import { COPY } from './copy'
import type { Question, UploadLimits } from './api'
import { AudioRecorder } from './AudioRecorder'
import { asFile, formatSize, normaliseLink, type FileAnswer, type UploadItem } from './form'

interface Props {
  q: Question
  value: FileAnswer
  limits: UploadLimits
  describedBy?: string
  invalid: boolean
  onFiles: (files: File[]) => void
  onRetry: (item: UploadItem) => void
  onRemoveItem: (item: UploadItem) => void
  onChange: (next: FileAnswer) => void
}

/** Files (images, PDF) or a video: upload with a real progress bar per file, and/or paste links. */
export function FileQuestion({ q, value, limits, describedBy, invalid, onFiles, onRetry, onRemoveItem, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const v = asFile(value)
  const video = q.kind === 'video'
  const audio = q.kind === 'audio'
  const single = video || audio
  const maxFiles = single ? 1 : limits.maxFilesPerQuestion
  const maxLinks = audio ? 0 : video ? 1 : limits.maxFilesPerQuestion
  const accept = (audio ? (limits.audio?.mimes ?? []) : video ? limits.video.mimes : [...limits.image.mimes, ...limits.file.mimes]).join(',')
  const sizeHint = audio ? (limits.audio?.maxBytes ?? 0) : video ? limits.video.maxBytes : limits.image.maxBytes
  const full = v.items.length >= maxFiles
  const linksFull = v.links.length >= maxLinks

  const addLink = () => {
    const link = normaliseLink(v.draft)
    if (!link || linksFull) return
    onChange({ ...v, links: v.links.includes(link) ? v.links : [...v.links, link], draft: '' })
  }

  return (
    <div className="ap-files" id={`q-${q.key}`} tabIndex={-1} aria-describedby={describedBy}>
      {v.items.length > 0 && (
        <ul className="ap-file-list">
          {v.items.map((item) => (
            <li key={item.id} className={`ap-file ap-file--${item.status}`}>
              <div className="ap-file__row">
                <span className="ap-file__name" dir="auto">{item.name}</span>
                <span className="ap-file__size">{formatSize(item.size)}</span>
              </div>
              {item.previewUrl && item.status !== 'error' && (
                <audio className="ap-file__audio" controls preload="metadata" src={item.previewUrl} aria-label={COPY.audio.listen} />
              )}
              {item.status === 'uploading' && (
                <div className="ap-file__row">
                  <div
                    className="ap-bar"
                    role="progressbar"
                    aria-label={`${COPY.files.uploading}: ${item.name}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(item.progress * 100)}
                  >
                    <span className="ap-bar__fill" style={{ inlineSize: `${Math.round(item.progress * 100)}%` }} />
                  </div>
                  <span className="ap-file__pct">{Math.round(item.progress * 100)}%</span>
                </div>
              )}
              {item.status === 'done' && (
                <div className="ap-file__row">
                  <span className="ap-file__ok">✓ {COPY.files.done}</span>
                  <button type="button" className="ap-link" onClick={() => onRemoveItem(item)}>{COPY.files.remove}</button>
                </div>
              )}
              {item.status === 'error' && (
                <div className="ap-file__row">
                  <span className="ap-file__err" role="alert">{item.error || COPY.files.failed}</span>
                  <span className="ap-file__acts">
                    <button type="button" className="ap-link" onClick={() => onRetry(item)}>{COPY.files.retry}</button>
                    <button type="button" className="ap-link ap-link--muted" onClick={() => onRemoveItem(item)}>{COPY.files.remove}</button>
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <input
        ref={input}
        className="ap-sr"
        type="file"
        tabIndex={-1}
        accept={accept}
        multiple={!single}
        aria-label={q.label}
        data-testid={`file-${q.key}`}
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (picked.length) onFiles(picked)
        }}
      />
      {audio && !full && <AudioRecorder onRecorded={(f) => onFiles([f])} />}
      <button type="button" className="ap-drop" disabled={full} aria-invalid={invalid || undefined} onClick={() => input.current?.click()}>
        <span className="ap-drop__icon" aria-hidden="true">{audio ? '🎙️' : video ? '🎥' : '📎'}</span>
        <span className="ap-drop__text">
          <strong>{audio ? COPY.audio.add : video ? COPY.files.addVideo : COPY.files.add}</strong>
          <small>{audio ? COPY.audio.hint : video ? COPY.files.hintVideo : COPY.files.hintFiles} · {COPY.files.limit(Math.round(sizeHint / 1048576))}</small>
        </span>
      </button>

      {maxLinks > 0 && <div className="ap-or"><span>{COPY.files.orLink}</span></div>}
      {v.links.length > 0 && (
        <ul className="ap-link-list">
          {v.links.map((l) => (
            <li key={l} className="ap-linkrow">
              <span className="ap-linkrow__url" dir="ltr">{l}</span>
              <button type="button" className="ap-link" onClick={() => onChange({ ...v, links: v.links.filter((x) => x !== l) })}>
                {COPY.files.removeLink}
              </button>
            </li>
          ))}
        </ul>
      )}
      {maxLinks > 0 && !linksFull && (
        <div className="ap-linkadd">
          <input
            className="ap-input"
            type="url"
            inputMode="url"
            dir="ltr"
            autoComplete="off"
            placeholder={COPY.files.linkPlaceholder}
            aria-label={`${q.label} — ${COPY.files.orLink}`}
            value={v.draft}
            onChange={(e) => onChange({ ...v, draft: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                addLink()
              }
            }}
          />
          <button type="button" className="ap-btn ap-btn--soft" onClick={addLink} disabled={!normaliseLink(v.draft)}>
            {COPY.files.addLink}
          </button>
        </div>
      )}
    </div>
  )
}
