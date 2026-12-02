import { useCallback, useId, useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { useSession } from '@/core/auth/SessionProvider'
import { isSuperAdmin } from '@/core/permissions/capabilities'
import { ApiError } from '@/core/api/errors'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { ERASE_BLOCKED, T, describeError, useCopy } from './copy'
import { useEraseTeacherAccount } from './hooks'

/**
 * The super admin deletes (anonymises) a teacher's account without waiting for their own request (owner 2026-12-02):
 * personal data goes, payments and records stay as "Deleted user". Offered to the super admin only (the route and the
 * database refuse anyone else); a teacher with work open is refused, each item named, and nothing is written.
 */
export function EraseTeacherButton({ teacherId, name }: { teacherId: string; name: string }) {
  const tx = useCopy()
  const { staff } = useSession()
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  if (!staff || !isSuperAdmin(staff.role)) return null
  return (
    <>
      <button type="button" className="btn btn--danger" onClick={() => setOpen(true)}>
        {tx(T.eraseTeacher)}
      </button>
      {open && <EraseTeacherDialog teacherId={teacherId} name={name} onClose={close} />}
    </>
  )
}

function blockedOf(error: unknown): string[] {
  const detail = error instanceof ApiError ? (error.detail as { blocked?: unknown } | undefined) : undefined
  return Array.isArray(detail?.blocked) ? (detail.blocked as unknown[]).filter((k): k is string => typeof k === 'string') : []
}

function EraseTeacherDialog({ teacherId, name, onClose }: { teacherId: string; name: string; onClose: () => void }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const erase = useEraseTeacherAccount(teacherId)
  const id = useId()
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const { isPending } = erase
  const guard = useCallback(() => {
    if (!isPending) onClose()
  }, [isPending, onClose])
  const blocked = blockedOf(erase.error)
  const sep = locale === 'ar' ? '، ' : ', '
  return (
    <Dialog
      title={tx(T.eraseTeacherTitle, { name })}
      onClose={guard}
      footer={
        <>
          <DialogCancelButton onClick={guard} disabled={isPending} />
          <button
            type="button"
            className="btn btn--danger"
            disabled={!confirmed || !reason.trim() || isPending}
            onClick={() => erase.mutate(reason.trim(), { onSuccess: onClose })}
          >
            {isPending ? tx(T.closingAndDeleting) : tx(T.eraseTeacher)}
          </button>
        </>
      }
    >
      <p className="field__hint">{tx(T.eraseTeacherHint)}</p>
      <div className="field">
        <label className="field__label" htmlFor={`${id}-reason`}>{tx(T.reason)}</label>
        <input id={`${id}-reason`} className="input" dir="auto" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <label className="tf-radio" htmlFor={`${id}-ok`}>
        <input id={`${id}-ok`} type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        {tx(T.closeAndDeleteConfirm)}
      </label>
      {erase.error != null && (
        <div className="banner banner--danger" role="alert">
          {blocked.length > 0
            ? tx(T.eraseTeacherBlocked, { items: blocked.map((k) => tx(ERASE_BLOCKED[k] ?? { en: k, ar: k })).join(sep) })
            : describeError(erase.error, locale)}
        </div>
      )}
    </Dialog>
  )
}
