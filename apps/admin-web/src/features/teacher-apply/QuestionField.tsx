import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { COPY } from './copy'
import type { Question, UploadLimits } from './api'
import { asFile, type Answer, type FileAnswer, type UploadItem } from './form'
import { FileQuestion } from './FileQuestion'

interface Props {
  q: Question
  value: Answer
  error?: string
  limits: UploadLimits
  onChange: (value: Answer) => void
  onFiles: (files: File[]) => void
  onRetry: (item: UploadItem) => void
  onRemoveItem: (item: UploadItem) => void
}

const CHIP_MAX = 6

/** One question, by kind. A choice of up to six is shown as chips; a longer list in the project's searchable picker. */
export function QuestionField({ q, value, error, limits, onChange, onFiles, onRetry, onRemoveItem }: Props) {
  const id = `q-${q.key}`
  const helpId = q.help ? `${id}-help` : undefined
  const errId = error ? `${id}-err` : undefined
  const describedBy = [helpId, errId].filter(Boolean).join(' ') || undefined
  const labelNode = (
    <span className="ap-label__text">
      {q.label}
      {q.required ? <span className="ap-req" aria-hidden="true"> *</span> : <span className="ap-opt"> {COPY.optional}</span>}
    </span>
  )
  const grouped = q.kind === 'choice' || q.kind === 'multichoice' || q.kind === 'yesno'
  const asChips = (q.kind === 'choice' && q.options.length <= CHIP_MAX) || q.kind === 'multichoice' || q.kind === 'yesno'

  let control
  if (q.kind === 'text' || q.kind === 'number') {
    const key = q.key
    const ltr = key === 'email' || key === 'whatsapp' || q.kind === 'number'
    control = (
      <input
        id={id}
        className="ap-input"
        type={key === 'email' ? 'email' : key === 'whatsapp' ? 'tel' : 'text'}
        inputMode={key === 'email' ? 'email' : key === 'whatsapp' || q.kind === 'number' ? 'numeric' : 'text'}
        autoComplete={key === 'email' ? 'email' : key === 'whatsapp' ? 'tel' : key === 'name' ? 'name' : key === 'country' ? 'country-name' : 'off'}
        autoCapitalize={key === 'email' ? 'none' : undefined}
        spellCheck={key === 'email' ? false : undefined}
        dir={ltr ? 'ltr' : undefined}
        style={ltr ? { textAlign: 'start' } : undefined}
        aria-invalid={!!error || undefined}
        aria-describedby={describedBy}
        required={q.required}
        value={typeof value === 'string' ? value : ''}
        onChange={(e) => onChange(e.target.value)}
      />
    )
  } else if (q.kind === 'textarea') {
    control = (
      <textarea
        id={id}
        className="ap-input ap-textarea"
        rows={4}
        aria-invalid={!!error || undefined}
        aria-describedby={describedBy}
        required={q.required}
        value={typeof value === 'string' ? value : ''}
        onChange={(e) => onChange(e.target.value)}
      />
    )
  } else if (q.kind === 'choice' && !asChips) {
    control = (
      <SearchableSelect
        id={id}
        value={typeof value === 'string' ? value : ''}
        onValueChange={(v) => onChange(v)}
        options={q.options}
        placeholder={COPY.pickPlaceholder}
        clearable={false}
        aria-invalid={!!error || undefined}
        aria-describedby={describedBy}
      />
    )
  } else if (q.kind === 'choice') {
    control = (
      <div className="ap-chips" role="radiogroup" aria-labelledby={`${id}-l`} aria-describedby={describedBy} id={id} tabIndex={-1}>
        {q.options.map((o) => (
          <label key={o.value} className={`ap-chip${value === o.value ? ' is-on' : ''}`}>
            <input type="radio" name={q.key} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    )
  } else if (q.kind === 'multichoice') {
    const picked = Array.isArray(value) ? value : []
    control = (
      <div className="ap-chips" role="group" aria-labelledby={`${id}-l`} aria-describedby={describedBy} id={id} tabIndex={-1}>
        {q.options.map((o) => {
          const on = picked.includes(o.value)
          return (
            <label key={o.value} className={`ap-chip${on ? ' is-on' : ''}`}>
              <input
                type="checkbox"
                value={o.value}
                checked={on}
                onChange={() => onChange(on ? picked.filter((x) => x !== o.value) : [...picked, o.value])}
              />
              <span>{o.label}</span>
            </label>
          )
        })}
      </div>
    )
  } else if (q.kind === 'yesno') {
    control = (
      <div className="ap-chips ap-chips--yn" role="radiogroup" aria-labelledby={`${id}-l`} aria-describedby={describedBy} id={id} tabIndex={-1}>
        {[true, false].map((b) => (
          <label key={String(b)} className={`ap-chip${value === b ? ' is-on' : ''}`}>
            <input type="radio" name={q.key} checked={value === b} onChange={() => onChange(b)} />
            <span>{b ? COPY.yes : COPY.no}</span>
          </label>
        ))}
      </div>
    )
  } else {
    control = (
      <FileQuestion
        q={q}
        value={asFile(value)}
        limits={limits}
        describedBy={describedBy}
        invalid={!!error}
        onFiles={onFiles}
        onRetry={onRetry}
        onRemoveItem={onRemoveItem}
        onChange={(next: FileAnswer) => onChange(next)}
      />
    )
  }

  const fileKind = q.kind === 'files' || q.kind === 'video' || q.kind === 'audio'
  return (
    <div className={`ap-field${error ? ' has-error' : ''}`} data-q={q.key}>
      {grouped || fileKind ? (
        <div className="ap-label" id={`${id}-l`}>{labelNode}</div>
      ) : (
        <label className="ap-label" htmlFor={id} id={`${id}-l`}>{labelNode}</label>
      )}
      {q.help && <p className={q.kind === 'audio' ? 'ap-help ap-help--read' : 'ap-help'} id={helpId}>{q.help}</p>}
      {control}
      {error && <p className="ap-error" id={errId} role="alert">{error}</p>}
    </div>
  )
}
