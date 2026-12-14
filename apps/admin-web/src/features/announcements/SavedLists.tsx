import { useId, useState } from 'react'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { Icon } from '@/shared/components/Icon'
import { fill, usePlural, useText } from '@/features/admin/copy'
import type { Audience, PayType, SavedScope } from './api'
import { A, COUNT_RECIPIENTS, COUNT_TEACHERS } from './copy'
import { useAudienceRecipients } from './hooks'

/** The server's refusals on the saved lists, in words. */
export function savedErrorKey(e: unknown): keyof typeof A {
  if (e instanceof ApiError) {
    if (e.code.endsWith('ANNOUNCEMENT_SAVED_DUPLICATE')) return 'errDuplicate'
    if (e.code.endsWith('ANNOUNCEMENT_SAVED_LIMIT')) return 'errLimit'
    if (e.code.endsWith('ANNOUNCEMENT_SAVED_NOT_FOUND')) return 'errNotFound'
    if (e.code.endsWith('ANNOUNCEMENT_SCOPE_FORBIDDEN')) return 'errScope'
    if (
      e.code.endsWith('ANNOUNCEMENT_SAVED_INVALID') ||
      e.code.endsWith('ANNOUNCEMENT_AUDIENCE_INVALID') ||
      e.code.endsWith('ANNOUNCEMENT_MESSAGE_INVALID')
    )
      return 'errInvalid'
  }
  return 'errGeneric'
}

export const NAME_MAX = 60
const cleanName = (v: string) => v.trim().replace(/\s+/g, ' ')

/** Ask for a name (save, or rename). The parent owns the request; `error` is its last refusal. */
export function NameDialog({
  title, initial = '', pending, error, onSubmit, onClose,
}: {
  title: string
  initial?: string
  pending: boolean
  error: string | null
  onSubmit: (name: string) => void
  onClose: () => void
}) {
  const tx = useText()
  const id = useId()
  const [value, setValue] = useState(initial)
  const [tried, setTried] = useState(false)
  const name = cleanName(value)
  const invalid = name.length === 0 || name.length > NAME_MAX
  const submit = () => {
    setTried(true)
    if (!invalid) onSubmit(name)
  }
  return (
    <Dialog
      title={title}
      onClose={() => !pending && onClose()}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={pending} />
          <button type="button" className="btn btn--primary" onClick={submit} disabled={pending}>
            {pending ? tx(A.saving) : tx(A.save)}
          </button>
        </>
      }
    >
      <div className="field">
        <label className="field__label" htmlFor={id}>{tx(A.nameLabel)}</label>
        <input
          id={id}
          className="input"
          type="text"
          value={value}
          maxLength={NAME_MAX * 2}
          aria-invalid={(tried && invalid) || Boolean(error)}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit() } }}
        />
        <span className="field__hint" style={{ display: 'block' }}>{tx(A.nameHint)}</span>
        {tried && invalid && <span className="field__error" style={{ display: 'block' }}>{tx(A.nameRequired)}</span>}
        {error && <span className="field__error" role="alert" style={{ display: 'block', marginBlockStart: 'var(--space-1)' }}>{error}</span>}
      </div>
    </Dialog>
  )
}

interface Item { id: string; name: string; scope: SavedScope }

/**
 * A collapsible list of saved items: one tap on the name loads it, with rename and delete (confirmed).
 * Generic over audiences and templates; the shared/mine badge comes from the server's `scope`.
 */
export function SavedPicker<T extends Item>({
  label, emptyText, query, onLoad, onRename, onDelete,
}: {
  label: string
  emptyText: string
  query: { data: T[] | undefined; isLoading: boolean; error: unknown; refetch: () => unknown }
  onLoad: (item: T) => void
  onRename: (item: T, name: string) => Promise<unknown>
  onDelete: (item: T) => Promise<unknown>
}) {
  const tx = useText()
  const { number } = useI18n()
  const [open, setOpen] = useState(false)
  const [renaming, setRenaming] = useState<T | null>(null)
  const [deleting, setDeleting] = useState<T | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const panelId = useId()
  const items = query.data ?? []

  const run = async (fn: () => Promise<unknown>, done: () => void) => {
    setBusy(true)
    setErr(null)
    try {
      await fn()
      done()
    } catch (e) {
      setErr(tx(A[savedErrorKey(e)]))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ann-saved">
      <button type="button" className="btn btn--ghost ann-saved__toggle" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
        <Icon name={open ? 'chevronUp' : 'chevronDown'} size={14} />
        {label}
        {query.data && <span className="ann-saved__count">{number(items.length)}</span>}
      </button>
      {open && (
        <div id={panelId} className="ann-saved__panel">
          {query.isLoading ? (
            <p className="ann-count__muted">{tx(A.savedLoading)}</p>
          ) : query.error ? (
            <p className="field__error" role="alert">
              {tx(A.savedLoadFailed)}{' '}
              <button type="button" className="btn btn--ghost" onClick={() => void query.refetch()}>{tx(A.retry)}</button>
            </p>
          ) : items.length === 0 ? (
            <p className="field__hint">{emptyText}</p>
          ) : (
            <ul className="ann-saved__list">
              {items.map((it) => (
                <li key={it.id} className="ann-saved__item">
                  <button type="button" className="ann-saved__load" onClick={() => onLoad(it)}>
                    <span className="ann-saved__name">{it.name}</span>
                    <span
                      className={`ann-saved__badge ann-saved__badge--${it.scope}`}
                      title={tx(it.scope === 'org' ? A.scopeOrgHint : A.scopeOwnHint)}
                    >
                      {tx(it.scope === 'org' ? A.scopeOrg : A.scopeOwn)}
                    </span>
                  </button>
                  <button type="button" className="btn btn--ghost ann-saved__act" aria-label={`${tx(A.rename)}: ${it.name}`} onClick={() => { setErr(null); setRenaming(it) }}>
                    <Icon name="pencil" size={14} />
                  </button>
                  <button type="button" className="btn btn--ghost ann-saved__act" aria-label={`${tx(A.deleteItem)}: ${it.name}`} onClick={() => { setErr(null); setDeleting(it) }}>
                    <Icon name="trash" size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {renaming && (
        <NameDialog
          title={tx(A.renameTitle)}
          initial={renaming.name}
          pending={busy}
          error={err}
          onClose={() => setRenaming(null)}
          onSubmit={(name) => void run(() => onRename(renaming, name), () => setRenaming(null))}
        />
      )}
      {deleting && (
        <Dialog
          title={fill(tx(A.deleteTitle), { name: deleting.name })}
          onClose={() => !busy && setDeleting(null)}
          footer={
            <>
              <DialogCancelButton onClick={() => setDeleting(null)} disabled={busy} />
              <button type="button" className="btn btn--danger" disabled={busy} onClick={() => void run(() => onDelete(deleting), () => setDeleting(null))}>
                {busy ? tx(A.deleting) : tx(A.deleteItem)}
              </button>
            </>
          }
        >
          <p>{tx(A.deleteBody)}</p>
          {err && <p className="field__error" role="alert">{err}</p>}
        </Dialog>
      )}
    </div>
  )
}

/** Super admin, audience = teachers: All / Shift / Hourly, with the counts only, the audit note and the recipients list. */
export function PayTypeControl({
  value, onChange, facts, onView,
}: {
  value: PayType | undefined
  onChange: (v: PayType | undefined) => void
  facts: { shift: number; hourly: number; unknown: number } | undefined
  onView: () => void
}) {
  const tx = useText()
  const { number } = useI18n()
  const total = facts ? facts.shift + facts.hourly + facts.unknown : undefined
  const opts: Array<[PayType | undefined, string, number | undefined]> = [
    [undefined, tx(A.payAll), total],
    ['shift', tx(A.payShift), facts?.shift],
    ['hourly', tx(A.payHourly), facts?.hourly],
  ]
  return (
    <div className="ann-pay" data-testid="pay-type-control">
      <div className="chip-group" role="group" aria-label={tx(A.payType)}>
        <span className="chip-group__label">{tx(A.payType)}</span>
        <div className="chip-group__chips">
          {opts.map(([v, label, n]) => (
            <button key={label} type="button" className="seg-chip" aria-pressed={value === v} onClick={() => onChange(v)}>
              {value === v && <Icon name="check" size={13} />}
              <span>{label}</span>
              {n !== undefined && <span className="seg-chip__count">{number(n)}</span>}
            </button>
          ))}
        </div>
      </div>
      {facts && facts.unknown > 0 && (
        <p className="field__hint">{tx(A.payFactUnknown)}: {number(facts.unknown)}</p>
      )}
      <p className="field__hint" role="note"><Icon name="info" size={13} /> {tx(A.payNote)}</p>
      <button type="button" className="btn" onClick={onView}>
        <Icon name="users" size={14} /> {tx(A.viewRecipients)}
      </button>
    </div>
  )
}

/** Who the audience reaches now: names and kind only, paged. Renders only name and kind, whatever else a response carries. */
export function RecipientsDialog({ audience, onClose }: { audience: Audience; onClose: () => void }) {
  const tx = useText()
  const plural = usePlural()
  const { number } = useI18n()
  const q = useAudienceRecipients(audience, true)
  const entries = q.data?.pages.flatMap((p) => p.entries) ?? []
  const total = q.data?.pages[0]?.total ?? 0
  return (
    <Dialog title={tx(A.recipientsTitle)} onClose={onClose} footer={<button type="button" className="btn" onClick={onClose}>{tx(A.close)}</button>}>
      <p className="field__hint">{tx(A.recipientsHint)}</p>
      {q.isLoading ? (
        <p className="ann-count__muted">{tx(A.savedLoading)}</p>
      ) : q.error && entries.length === 0 ? (
        <p className="field__error" role="alert">
          {tx(A.recipientsFailed)}{' '}
          <button type="button" className="btn btn--ghost" onClick={() => void q.refetch()}>{tx(A.retry)}</button>
        </p>
      ) : entries.length === 0 ? (
        <p className="field__hint">{tx(A.recipientsEmpty)}</p>
      ) : (
        <>
          <p><strong>{plural(audience.who === 'teachers' ? COUNT_TEACHERS : COUNT_RECIPIENTS, total)}</strong> <span className="field__hint">{fill(tx(A.recipientsShown), { shown: number(entries.length), total: number(total) })}</span></p>
          <ul className="ann-recipients">
            {entries.map((e) => (
              <li key={e.id}>
                <span className="ann-recipients__name">{e.name}</span>
                <span className="ann-saved__badge">{tx(e.kind === 'teacher' ? A.kindTeacher : A.kindContact)}</span>
              </li>
            ))}
          </ul>
          {q.error && <p className="field__error" role="alert">{tx(A.recipientsFailed)}</p>}
          {q.hasNextPage && (
            <button type="button" className="btn" onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>
              {q.isFetchingNextPage ? tx(A.loadingMore) : tx(A.loadMore)}
            </button>
          )}
        </>
      )}
    </Dialog>
  )
}
