/** PD-80: the contact shield's words in the staff chat. Arabic first; one fixed text per state, never what was detected. */
export type ShieldCopy = typeof shieldCopy.ar

export const shieldCopy = {
  ar: {
    heldLabel: 'رسالة محجوزة - بانتظار قرار الإدارة',
    heldSpan: 'جزء مرصود',
    send: 'إرسال',
    reject: 'رفض',
    rejectWarn: 'رفض مع تحذير',
    decisionsLabel: 'قرار الإدارة على الرسالة المحجوزة',
    working: 'جارٍ التنفيذ…',
    released: 'تم الإرسال',
    rejected: 'تم الرفض',
    rejectedWarned: 'تم الرفض مع تحذير',
    alreadyDecided: 'سبق أن قرّر شخص آخر في هذه الرسالة. هذه حالتها الآن.',
    failed: 'تعذّر تنفيذ القرار. حاول مرة أخرى.',
    reviewTitle: 'مراجعة رسالة محجوزة',
    reviewReadOnly: 'عرض للقراءة فقط: آخر الرسائل في المحادثة قبل الرسالة المحجوزة.',
    reviewLoading: 'جارٍ التحميل…',
    reviewFailed: 'تعذّر عرض الرسالة. ربما قرّر شخص آخر فيها أو لم تعد متاحة.',
    reviewHeld: 'الرسالة المحجوزة',
    lessonLink: 'رابط الحصة',
    lessonLinkOwn: 'رابط خاص بهذه المحادثة',
    openLink: 'فتح الرابط',
    copyLink: 'نسخ الرابط',
    linkCopied: 'تم نسخ الرابط',
    changeLink: 'تغيير رابط هذه المحادثة',
    useAcademyLink: 'استخدام رابط الأكاديمية',
    linkDialogTitle: 'رابط الحصة لهذه المحادثة',
    linkCurrent: 'الرابط الحالي',
    linkNone: 'لا يوجد رابط حصة للأكاديمية بعد.',
    linkInput: 'الرابط الجديد',
    linkInvalid: 'اكتب رابطًا صحيحًا يبدأ بـ https://',
    save: 'حفظ',
    saving: 'جارٍ الحفظ…',
    cancel: 'إلغاء',
    linkFailed: 'تعذّر حفظ الرابط. حاول مرة أخرى.',
  },
  en: {
    heldLabel: 'Held message - waiting for management',
    heldSpan: 'Flagged part',
    send: 'Send',
    reject: 'Reject',
    rejectWarn: 'Reject with warning',
    decisionsLabel: 'Management decision on the held message',
    working: 'Working…',
    released: 'Sent',
    rejected: 'Rejected',
    rejectedWarned: 'Rejected with a warning',
    alreadyDecided: 'Someone else already decided on this message. This is its state now.',
    failed: 'The decision could not be saved. Try again.',
    reviewTitle: 'Review a held message',
    reviewReadOnly: 'Read-only view: the last messages in the conversation before the held one.',
    reviewLoading: 'Loading…',
    reviewFailed: 'The message could not be shown. Someone may have decided on it, or it is no longer available.',
    reviewHeld: 'The held message',
    lessonLink: 'Lesson link',
    lessonLinkOwn: 'This chat’s own link',
    openLink: 'Open the link',
    copyLink: 'Copy the link',
    linkCopied: 'Link copied',
    changeLink: 'Change this chat’s link',
    useAcademyLink: 'Use the academy’s link',
    linkDialogTitle: 'Lesson link for this chat',
    linkCurrent: 'Current link',
    linkNone: 'The academy has no lesson link yet.',
    linkInput: 'New link',
    linkInvalid: 'Enter a valid link starting with https://',
    save: 'Save',
    saving: 'Saving…',
    cancel: 'Cancel',
    linkFailed: 'The link could not be saved. Try again.',
  },
}

export function shieldCopyFor(locale: string): ShieldCopy {
  return locale === 'ar' ? shieldCopy.ar : shieldCopy.en
}

/** Light client-side check: an http(s) address with a host. The server decides for real. */
export function isLessonUrl(value: string): boolean {
  try {
    const u = new URL(value.trim())
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.')
  } catch {
    return false
  }
}
