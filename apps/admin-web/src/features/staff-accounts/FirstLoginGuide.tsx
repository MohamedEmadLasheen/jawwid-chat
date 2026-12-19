import { useState } from 'react'
import { useCopy, type Pair } from '@/features/organization/copy'

/**
 * Where a person enters the first-login code -- the one thing the code sheet never said. A staff member
 * enters it on THIS Admin Web ("Forgot your password? / Use a reset code"); a teacher enters it in the
 * Jawwid app, on the sign-in screen's "First time? Set up your account" (the same button a parent uses; the app
 * itself tells a parent's code from a supervisor's). The sheet shows the steps and offers a ready WhatsApp message
 * (always Arabic: it is for the person, whatever language the administrator works in).
 */
export type FirstLoginAudience = 'staff' | 'teacher'

const G = {
  title: { ar: 'أين يكتب الرمز؟', en: 'Where does the code go?' },
  staff1: { ar: 'يفتح لوحة التحكم هذه ويضغط «نسيت كلمة المرور؟ استخدم رمز إعادة التعيين».', en: 'They open this Admin Web and press “Forgot your password? Use a reset code”.' },
  staff2: { ar: 'يكتب بريده والرمز، ثم يختار كلمة مرور (4 أحرف على الأقل) ويدخل بها.', en: 'They enter their e-mail and the code, then choose a password (at least 4 characters) and sign in.' },
  teacher1: { ar: 'يفتح تطبيق جَوِّد ويضغط على شاشة الدخول: «أول مرة؟ جهّز حسابك».', en: 'They open the Jawwid app and, on the sign-in screen, press “First time? Set up your account”.' },
  teacher2: { ar: 'يكتب بريده والرمز المكوّن من 6 أرقام، ثم يختار كلمة مرور ويدخل بها.', en: 'They enter their e-mail and the 6-digit code, then choose a password and sign in.' },
  teacherNot: { ar: 'هذا هو الزر نفسه لكل من لم يسجّل الدخول من قبل، والتطبيق يميّز نوع الرمز بنفسه. بعد ذلك، إن نسي كلمة المرور فيضغط «نسيت كلمة المرور؟».', en: 'This is the same button for everyone who has never signed in; the app tells the kind of code apart itself. Later, if they forget the password, they press “Forgot your password?”.' },
  copyMessage: { ar: 'نسخ رسالة واتساب', en: 'Copy WhatsApp message' },
  copiedMessage: { ar: 'تم نسخ الرسالة', en: 'Message copied' },
} satisfies Record<string, Pair>

export interface FirstLoginMessageInput {
  signIn: string
  code: string
  /** Hours the code lives (72). */
  hours?: number
  /** Where staff sign in: this Admin Web's own address. */
  origin: string
}

/** The message to send the person, in Egyptian Arabic. Exported for the tests. */
export function firstLoginMessage(audience: FirstLoginAudience, { signIn, code, hours = 72, origin }: FirstLoginMessageInput): string {
  const tail = `الرمز بيشتغل مرة واحدة ولمدة ${hours} ساعة. لو ما اشتغلش كلمني وأبعتلك رمز جديد.`
  if (audience === 'teacher') {
    return [
      'أهلاً 👋 اتضفت على نظام جَوِّد.',
      'الرمز ده بتكتبه في تطبيق جَوِّد:',
      '١) نزّل تطبيق جَوِّد وافتحه.',
      '٢) من شاشة الدخول اضغط: «أول مرة؟ جهّز حسابك».',
      `٣) اكتب بريدك: ${signIn}`,
      `٤) اكتب الرمز المكوّن من 6 أرقام: ${code}`,
      '٥) اختار كلمة مرور وادخل بيها.',
      tail,
    ].join('\n')
  }
  return [
    'أهلاً 👋 اتفتح لك حساب على لوحة تحكم جَوِّد.',
    `١) افتح: ${origin}`,
    '٢) اضغط: «نسيت كلمة المرور؟ استخدم رمز إعادة التعيين».',
    `٣) اكتب بريدك: ${signIn}`,
    `٤) اكتب الرمز: ${code}`,
    '٥) اختار كلمة مرور (4 حروف على الأقل) وادخل بيها.',
    tail,
  ].join('\n')
}

export function FirstLoginGuide({
  audience,
  signIn,
  code,
  hours = 72,
}: {
  audience: FirstLoginAudience
  signIn: string | null
  /** Absent when the code went by e-mail only: the steps still show, the copy button does not. */
  code: string | null
  hours?: number
}) {
  const tx = useCopy()
  const [copied, setCopied] = useState(false)
  const origin = typeof window === 'undefined' ? '' : window.location.origin
  const canCopy = code !== null && signIn !== null
  return (
    <section className="sa-guide" aria-label={tx(G.title)}>
      <h3 className="sa-guide__title">{tx(G.title)}</h3>
      <ol className="sa-guide__steps">
        {audience === 'staff' ? (
          <>
            <li>{tx(G.staff1)}</li>
            <li>{tx(G.staff2)}</li>
          </>
        ) : (
          <>
            <li>{tx(G.teacher1)}</li>
            <li>{tx(G.teacher2)}</li>
          </>
        )}
      </ol>
      {audience === 'teacher' && <p className="field__hint">{tx(G.teacherNot)}</p>}
      {canCopy && (
        <button
          type="button"
          className="btn btn--sm"
          onClick={() => {
            void navigator.clipboard?.writeText(firstLoginMessage(audience, { signIn: signIn!, code: code!, hours, origin })).then(() => setCopied(true), () => undefined)
          }}
        >
          {copied ? tx(G.copiedMessage) : tx(G.copyMessage)}
        </button>
      )}
    </section>
  )
}
