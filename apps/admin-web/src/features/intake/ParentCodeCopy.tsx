import { useState } from 'react'
import { useCopy, type Pair } from '@/features/organization/copy'

/**
 * A parent's sign-up code is relayed by their supervisor on WhatsApp (no sender is connected yet; the e-mail
 * delivery waits for a later app release, owner 2026-12-02). This puts the whole message, with the code, one
 * click away, so the supervisor sends the same clear text every time. Always Arabic: it is for the parent.
 */
const C = {
  copy: { ar: 'نسخ رسالة واتساب', en: 'Copy WhatsApp message' },
  copied: { ar: 'تم نسخ الرسالة', en: 'Message copied' },
} satisfies Record<string, Pair>

/** The message for the parent, in Egyptian Arabic. Exported for the tests. */
export function parentCodeMessage(code: string): string {
  return [
    'أهلاً 👋 أهلاً بيكم في جَوِّد.',
    'ده رمز إنشاء حساب ولي الأمر:',
    code,
    '١) افتح تطبيق جَوِّد واضغط «إنشاء حساب ولي الأمر».',
    '٢) اكتب نفس البريد الإلكتروني اللي سجّلناه معانا.',
    '٣) اكتب الرمز واختار كلمة مرور (4 حروف على الأقل).',
    'الرمز ليك أنت بس. لو ما اشتغلش كلمنا وهنبعتلك رمز جديد.',
  ].join('\n')
}

export function ParentCodeCopy({ code }: { code: string }) {
  const tx = useCopy()
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="btn btn--sm btn--ghost"
      onClick={() => {
        void navigator.clipboard?.writeText(parentCodeMessage(code)).then(() => setCopied(true), () => undefined)
      }}
    >
      {copied ? tx(C.copied) : tx(C.copy)}
    </button>
  )
}
