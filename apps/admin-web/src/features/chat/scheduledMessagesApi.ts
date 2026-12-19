import { api } from '@/core/api/client'
import { ApiError } from '@/core/api/errors'
import type { SendMention, UploadedAttachment } from './chatApi'

/** PD-81: "send later". One scheduled message of the signed-in person, as the server returns it. */
export interface ScheduledMessage {
  id: string
  conversationId: string
  type: string
  body: string | null
  attachments: Array<{ kind: string; originalName: string | null; mimeType: string; byteSize: number }>
  replyToMessageId: string | null
  /** The time the author chose (ISO instant, UTC). */
  sendAt: string
  /** When the server sends it: later than `sendAt` only when quiet hours were respected. */
  dueAt: string
  respectQuietHours: boolean
  status: 'pending' | 'sending' | 'sent' | 'held' | 'cancelled' | 'failed'
  failureCode: string | null
  sentMessageId: string | null
  createdAt: string
}

export interface ScheduleInput {
  conversationId: string
  sendAt: string
  body?: string
  visibility: 'customer' | 'internal'
  attachments?: UploadedAttachment[]
  mentions?: SendMention[]
  speakAs?: 'supervisor'
  respectQuietHours: boolean
}

export const scheduledKeys = {
  list: (conversationId: string) => ['chat', 'scheduled-messages', conversationId] as const,
}

export const scheduledApi = {
  list: (conversationId: string) =>
    api.get<{ items: ScheduledMessage[] }>('/scheduled-messages', { conversationId }).then((r) => r.items),
  create: (input: ScheduleInput) => {
    const first = input.attachments?.[0]
    return api.post<ScheduledMessage>('/scheduled-messages', {
      conversationId: input.conversationId,
      sendAt: input.sendAt,
      type: first ? first.kind : 'text',
      ...(input.body ? { body: input.body } : {}),
      visibility: input.visibility,
      ...(input.attachments?.length ? { attachments: input.attachments } : {}),
      ...(input.mentions?.length ? { mentions: input.mentions } : {}),
      ...(input.speakAs ? { speakAs: input.speakAs } : {}),
      respectQuietHours: input.respectQuietHours,
    })
  },
  edit: (id: string, patch: { body?: string; sendAt?: string; respectQuietHours?: boolean }) =>
    api.patch<ScheduledMessage>(`/scheduled-messages/${encodeURIComponent(id)}`, patch),
  sendNow: (id: string) => api.post<ScheduledMessage>(`/scheduled-messages/${encodeURIComponent(id)}/send-now`),
  cancel: (id: string) => api.delete<ScheduledMessage>(`/scheduled-messages/${encodeURIComponent(id)}`),
}

type Pair = { en: string; ar: string }

export const SCHEDULED_COPY = {
  menu: { en: 'More send options', ar: 'خيارات إرسال أخرى' },
  sendLater: { en: 'Send later…', ar: 'إرسال لاحقًا…' },
  list: { en: 'Scheduled messages', ar: 'رسائل مجدولة' },
  dialogTitle: { en: 'Send later', ar: 'إرسال لاحقًا' },
  editTitle: { en: 'Edit scheduled message', ar: 'تعديل رسالة مجدولة' },
  date: { en: 'Date', ar: 'التاريخ' },
  time: { en: 'Time', ar: 'الوقت' },
  text: { en: 'Message', ar: 'الرسالة' },
  respectQuiet: { en: 'Respect quiet hours (wait until they end)', ar: 'احترام ساعات الهدوء (الانتظار حتى تنتهي)' },
  confirm: { en: 'Schedule', ar: 'جدولة' },
  save: { en: 'Save', ar: 'حفظ' },
  cancel: { en: 'Cancel', ar: 'إلغاء' },
  close: { en: 'Close', ar: 'إغلاق' },
  nothing: { en: 'Write a message or attach a file first.', ar: 'اكتب رسالة أو أرفق ملفًا أولًا.' },
  past: { en: 'Pick a time in the future.', ar: 'اختر وقتًا في المستقبل.' },
  empty: { en: 'No scheduled messages in this chat.', ar: 'لا توجد رسائل مجدولة في هذه المحادثة.' },
  sendNow: { en: 'Send now', ar: 'إرسال الآن' },
  edit: { en: 'Edit', ar: 'تعديل' },
  cancelMessage: { en: 'Cancel message', ar: 'إلغاء الرسالة' },
  dismiss: { en: 'Dismiss', ar: 'إخفاء' },
  waits: { en: 'Waits for quiet hours to end', ar: 'تنتظر انتهاء ساعات الهدوء' },
  failed: { en: 'Not sent: the chat or your access no longer allows sending.', ar: 'لم تُرسَل: المحادثة أو صلاحيتك فيها لم تعد تسمح بالإرسال.' },
  missed: { en: 'Not sent: the time passed while the service was unavailable.', ar: 'لم تُرسَل: فات وقتها أثناء توقف الخدمة.' },
  attachments: { en: (n: number) => `${n} attachment${n === 1 ? '' : 's'}`, ar: (n: number) => `${n} مرفق` },
  scheduledAt: { en: (when: string) => `Scheduled for ${when}`, ar: (when: string) => `مجدولة في ${when}` },
  done: { en: 'Scheduled.', ar: 'تمت الجدولة.' },
  error: { en: 'Something went wrong. Try again.', ar: 'حدث خطأ. حاول مرة أخرى.' },
} as const

export function scheduledText(locale: 'ar' | 'en') {
  const t = (p: Pair) => (locale === 'ar' ? p.ar : p.en)
  return {
    menu: t(SCHEDULED_COPY.menu),
    sendLater: t(SCHEDULED_COPY.sendLater),
    list: t(SCHEDULED_COPY.list),
    dialogTitle: t(SCHEDULED_COPY.dialogTitle),
    editTitle: t(SCHEDULED_COPY.editTitle),
    date: t(SCHEDULED_COPY.date),
    time: t(SCHEDULED_COPY.time),
    text: t(SCHEDULED_COPY.text),
    respectQuiet: t(SCHEDULED_COPY.respectQuiet),
    confirm: t(SCHEDULED_COPY.confirm),
    save: t(SCHEDULED_COPY.save),
    cancel: t(SCHEDULED_COPY.cancel),
    close: t(SCHEDULED_COPY.close),
    nothing: t(SCHEDULED_COPY.nothing),
    past: t(SCHEDULED_COPY.past),
    empty: t(SCHEDULED_COPY.empty),
    sendNow: t(SCHEDULED_COPY.sendNow),
    edit: t(SCHEDULED_COPY.edit),
    cancelMessage: t(SCHEDULED_COPY.cancelMessage),
    dismiss: t(SCHEDULED_COPY.dismiss),
    waits: t(SCHEDULED_COPY.waits),
    failed: t(SCHEDULED_COPY.failed),
    missed: t(SCHEDULED_COPY.missed),
    attachments: (n: number) => (locale === 'ar' ? SCHEDULED_COPY.attachments.ar(n) : SCHEDULED_COPY.attachments.en(n)),
    scheduledAt: (when: string) => (locale === 'ar' ? SCHEDULED_COPY.scheduledAt.ar(when) : SCHEDULED_COPY.scheduledAt.en(when)),
    done: t(SCHEDULED_COPY.done),
    error: (e: unknown) => (e instanceof ApiError ? e.localized(locale) : t(SCHEDULED_COPY.error)),
  }
}
