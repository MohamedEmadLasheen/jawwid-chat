import './scheduled.css'
import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { ACADEMY_ZONE, academyWallClockToIso, isoToAcademyWallClock, whenIn, zoneLabel } from '@/core/time/academyTime'
import { Dialog } from '@/shared/components/Dialog'
import { Menu } from '@/shared/components/Menu'
import { QueryBoundary } from '@/shared/components/States'
import { chatApi, type SendMention } from './chatApi'
import { scheduledApi, scheduledKeys, scheduledText, type ScheduledMessage } from './scheduledMessagesApi'

/** What the composer holds when the person chooses "Send later". */
export interface ScheduleDraft {
  body: string
  files: File[]
  visibility: 'customer' | 'internal'
  mentions: SendMention[]
  speakAs?: 'supervisor'
}

/**
 * PD-81: the arrow beside Send. "Send later…" opens the date and time (Cairo time, stored as UTC by the server);
 * "Scheduled messages" opens this chat's list. The server decides everything again at send time.
 */
export function ScheduleMenu({
  conversationId,
  draft,
  onScheduled,
}: {
  conversationId: string
  draft: () => ScheduleDraft
  /** The draft left the composer: clear it. */
  onScheduled: () => void
}) {
  const { locale } = useI18n()
  const tx = scheduledText(locale)
  const [dialog, setDialog] = useState<'later' | 'list' | null>(null)
  const [snapshot, setSnapshot] = useState<ScheduleDraft | null>(null)
  return (
    <>
      <Menu
        label={tx.menu}
        icon="chevronDown"
        className="cw-send-more"
        items={[
          { key: 'later', label: tx.sendLater, icon: 'clock', onSelect: () => { setSnapshot(draft()); setDialog('later') } },
          { key: 'list', label: tx.list, icon: 'clock', onSelect: () => setDialog('list') },
        ]}
      />
      {dialog === 'later' && snapshot && (
        <ScheduleSendDialog
          conversationId={conversationId}
          draft={snapshot}
          onClose={() => setDialog(null)}
          onScheduled={() => {
            setDialog(null)
            onScheduled()
          }}
        />
      )}
      {dialog === 'list' && <ScheduledListDialog conversationId={conversationId} onClose={() => setDialog(null)} />}
    </>
  )
}

/** Date and time in the academy's zone, and the quiet-hours choice. Used to schedule and to re-time. */
function WhenFields({
  date, time, respect, onDate, onTime, onRespect,
}: {
  date: string
  time: string
  respect: boolean
  onDate: (v: string) => void
  onTime: (v: string) => void
  onRespect: (v: boolean) => void
}) {
  const { locale } = useI18n()
  const tx = scheduledText(locale)
  const id = useId()
  return (
    <>
      <div className="field">
        <label className="field__label" htmlFor={`${id}-d`}>{tx.date}</label>
        <input id={`${id}-d`} type="date" className="input" value={date} onChange={(e) => onDate(e.target.value)} />
      </div>
      <div className="field">
        <label className="field__label" htmlFor={`${id}-t`}>{tx.time} ({zoneLabel(ACADEMY_ZONE, locale)})</label>
        <input id={`${id}-t`} type="time" className="input" value={time} onChange={(e) => onTime(e.target.value)} />
      </div>
      <label className="field field--check">
        <input type="checkbox" checked={respect} onChange={(e) => onRespect(e.target.checked)} /> {tx.respectQuiet}
      </label>
    </>
  )
}

/** Tomorrow-morning default, as the academy's wall clock: a person always changes it, never stumbles into "now". */
function defaultWhen(): { date: string; time: string } {
  const inAnHour = new Date(Date.now() + 60 * 60_000).toISOString()
  const w = isoToAcademyWallClock(inAnHour)
  return { date: w.date, time: w.time }
}

export function ScheduleSendDialog({
  conversationId,
  draft,
  onClose,
  onScheduled,
}: {
  conversationId: string
  draft: ScheduleDraft
  onClose: () => void
  onScheduled: () => void
}) {
  const { locale } = useI18n()
  const tx = scheduledText(locale)
  const queryClient = useQueryClient()
  const initial = defaultWhen()
  const [date, setDate] = useState(initial.date)
  const [time, setTime] = useState(initial.time)
  const [respect, setRespect] = useState(false)
  const iso = academyWallClockToIso(date, time)
  const empty = draft.body.trim().length === 0 && draft.files.length === 0
  const past = iso !== null && new Date(iso).getTime() < Date.now()

  const schedule = useMutation({
    mutationFn: async () => {
      // Files are uploaded now (as for a normal send); the server holds the message, not the bytes' keys alone.
      const attachments = []
      for (const f of draft.files) attachments.push(await chatApi.upload(conversationId, f, draft.visibility))
      return scheduledApi.create({
        conversationId,
        sendAt: iso!,
        body: draft.body.trim(),
        visibility: draft.visibility,
        attachments,
        mentions: draft.mentions,
        speakAs: draft.speakAs,
        respectQuietHours: respect,
      })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: scheduledKeys.list(conversationId) })
      onScheduled()
    },
  })

  return (
    <Dialog
      title={tx.dialogTitle}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>{tx.cancel}</button>
          <button type="button" className="btn btn--primary" disabled={empty || !iso || past || schedule.isPending} onClick={() => schedule.mutate()}>
            {tx.confirm}
          </button>
        </>
      }
    >
      {empty && <p className="field__hint" role="alert">{tx.nothing}</p>}
      {!empty && draft.body.trim() && <p className="field__hint" dir="auto">{draft.body.trim()}</p>}
      {draft.files.length > 0 && <p className="field__hint">{tx.attachments(draft.files.length)}</p>}
      <WhenFields date={date} time={time} respect={respect} onDate={setDate} onTime={setTime} onRespect={setRespect} />
      {iso && !past && <p className="field__hint">{tx.scheduledAt(whenIn(iso, ACADEMY_ZONE, locale))} · {zoneLabel(ACADEMY_ZONE, locale)}</p>}
      {past && <p className="field__error" role="alert">{tx.past}</p>}
      {schedule.error && <p className="field__error" role="alert">{tx.error(schedule.error)}</p>}
    </Dialog>
  )
}

/** The signed-in person's own scheduled messages in this chat: edit, send now, cancel. */
export function ScheduledListDialog({ conversationId, onClose }: { conversationId: string; onClose: () => void }) {
  const { locale } = useI18n()
  const tx = scheduledText(locale)
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: scheduledKeys.list(conversationId), queryFn: () => scheduledApi.list(conversationId) })
  const [editing, setEditing] = useState<ScheduledMessage | null>(null)
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: scheduledKeys.list(conversationId) })
    // A message sent now appears in the thread and the chat list.
    void queryClient.invalidateQueries({ queryKey: ['chat'] })
  }
  const sendNow = useMutation({ mutationFn: (id: string) => scheduledApi.sendNow(id), onSettled: refresh })
  const cancel = useMutation({ mutationFn: (id: string) => scheduledApi.cancel(id), onSettled: refresh })
  const error = sendNow.error ?? cancel.error

  return (
    <Dialog
      title={tx.list}
      onClose={onClose}
      footer={<button type="button" className="btn" onClick={onClose}>{tx.close}</button>}
    >
      <QueryBoundary isLoading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} isEmpty={false} emptyTitle="">
        {(() => {
          const items = query.data ?? []
          return items.length === 0 ? (
            <p className="field__hint">{tx.empty}</p>
          ) : (
            <ul className="cw-quick">
              {items.map((m) => (
                <li key={m.id} className="cw-quick__row">
                  <div className="cw-quick__text">
                    <span className="cw-quick__shortcut">
                      {whenIn(m.sendAt, ACADEMY_ZONE, locale)} · {zoneLabel(ACADEMY_ZONE, locale)}
                    </span>
                    {m.body && <span className="cw-quick__body" dir="auto">{m.body}</span>}
                    {m.attachments.length > 0 && <span className="cw-quick__body">{tx.attachments(m.attachments.length)}</span>}
                    {m.respectQuietHours && m.dueAt !== m.sendAt && <span className="field__hint">{tx.waits}: {whenIn(m.dueAt, ACADEMY_ZONE, locale)}</span>}
                    {m.status === 'failed' && (
                      <span className="field__error" role="alert">
                        {m.failureCode === 'COMM.SCHEDULED_MESSAGE_MISSED' ? tx.missed : tx.failed}
                      </span>
                    )}
                  </div>
                  <div className="cw-quick__actions">
                    {m.status === 'pending' && (
                      <>
                        <button type="button" className="btn btn--sm" onClick={() => setEditing(m)}>{tx.edit}</button>
                        <button type="button" className="btn btn--sm" disabled={sendNow.isPending} onClick={() => sendNow.mutate(m.id)}>{tx.sendNow}</button>
                      </>
                    )}
                    {(m.status === 'pending' || m.status === 'failed') && (
                      <button type="button" className="btn btn--sm btn--danger" disabled={cancel.isPending} onClick={() => cancel.mutate(m.id)}>
                        {m.status === 'failed' ? tx.dismiss : tx.cancelMessage}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )
        })()}
      </QueryBoundary>
      {error && <p className="field__error" role="alert">{tx.error(error)}</p>}
      {editing && (
        <EditDialog
          item={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            refresh()
          }}
        />
      )}
    </Dialog>
  )
}

function EditDialog({ item, onClose, onSaved }: { item: ScheduledMessage; onClose: () => void; onSaved: () => void }) {
  const { locale } = useI18n()
  const tx = scheduledText(locale)
  const id = useId()
  const w = isoToAcademyWallClock(item.sendAt)
  const [date, setDate] = useState(w.date)
  const [time, setTime] = useState(w.time)
  const [respect, setRespect] = useState(item.respectQuietHours)
  const [body, setBody] = useState(item.body ?? '')
  const iso = academyWallClockToIso(date, time)
  const timeChanged = iso !== null && iso !== item.sendAt
  const past = timeChanged && new Date(iso).getTime() < Date.now()
  const hasContent = body.trim().length > 0 || item.attachments.length > 0
  const save = useMutation({
    mutationFn: () =>
      scheduledApi.edit(item.id, {
        ...(body.trim() !== (item.body ?? '') ? { body } : {}),
        ...(timeChanged ? { sendAt: iso! } : {}),
        ...(respect !== item.respectQuietHours ? { respectQuietHours: respect } : {}),
      }),
    onSuccess: onSaved,
  })
  return (
    <Dialog
      title={tx.editTitle}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>{tx.cancel}</button>
          <button type="button" className="btn btn--primary" disabled={!iso || past || !hasContent || save.isPending} onClick={() => save.mutate()}>
            {tx.save}
          </button>
        </>
      }
    >
      <div className="field">
        <label className="field__label" htmlFor={`${id}-b`}>{tx.text}</label>
        <textarea id={`${id}-b`} className="input" dir="auto" rows={4} value={body} onChange={(e) => setBody(e.target.value)} />
      </div>
      <WhenFields date={date} time={time} respect={respect} onDate={setDate} onTime={setTime} onRespect={setRespect} />
      {past && <p className="field__error" role="alert">{tx.past}</p>}
      {save.error && <p className="field__error" role="alert">{tx.error(save.error)}</p>}
    </Dialog>
  )
}
