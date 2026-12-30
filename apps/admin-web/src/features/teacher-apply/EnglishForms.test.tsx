import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { renderWithProviders } from '@/test/utils'
import { SubjectApplyPage } from './SubjectApplyPage'
import { autoApplyLang, formWantsEnglish, getApplyLang, resetApplyLang, revertAutoApplyLang, setApplyLang } from './lang'
import type { FormDefinition, Question } from './api'

/** PD-101: Quran / Arabic / Islamic Studies teachers for non-Arabs, and English teachers, get the form in English. */
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
const LIMITS = { image: { mimes: [], maxBytes: 1 }, file: { mimes: [], maxBytes: 1 }, video: { mimes: [], maxBytes: 1 }, audio: { mimes: [], maxBytes: 1 }, maxFilesPerQuestion: 6 }
const q = (key: string, kind: Question['kind'], label: string, extra: Partial<Question> = {}): Question =>
  ({ id: key, key, step: 1, kind, label, help: null, options: [], required: true, locked: false, ...extra })
const form = (subject: string, en: boolean): FormDefinition => ({
  formToken: 'tok.nonce', minFillMs: 0, closed: false, job: null, subject: { value: subject, label: subject },
  steps: [{ step: 1, title: en ? 'About you' : 'بياناتك' }], limits: LIMITS,
  questions: [
    q('name', 'text', en ? 'Full name' : 'الاسم الكامل'),
    ...(subject === 'english' ? [] : [q('audience_pref', 'choice', en ? 'Who do you prefer to teach?' : 'لمن تفضّل أن تدرّس؟', {
      options: en ? [{ value: 'arabs', label: 'Arabs' }, { value: 'non_arabs', label: 'Non-Arabs' }] : [{ value: 'arabs', label: 'عرب' }, { value: 'non_arabs', label: 'أعاجم (غير العرب)' }],
    })]),
  ],
})
let urls: string[]
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  window.history.pushState({}, '', '/')
  resetApplyLang()
  urls = []
  vi.stubGlobal('fetch', vi.fn(async (u: string) => {
    urls.push(String(u))
    const subject = /subject=([a-z_]+)/.exec(String(u))?.[1] ?? 'quran'
    return json(form(subject, /lang=en/.test(String(u))))
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  window.history.pushState({}, '', '/')
  resetApplyLang()
})
const render = (path: string) =>
  renderWithProviders(<Routes><Route path="/apply/subjects/:subject" element={<SubjectApplyPage />} /><Route path="/apply/subjects/:subject/:audience" element={<SubjectApplyPage />} /></Routes>, { locale: 'ar', route: path })

describe('which forms are English', () => {
  it('English teachers, and non-Arabs for Quran / Arabic / Islamic Studies; nothing else', () => {
    expect(formWantsEnglish('english', null)).toBe(true)
    expect(formWantsEnglish('english', 'arabs')).toBe(true)
    for (const s of ['quran', 'arabic', 'islamic_studies']) {
      expect(formWantsEnglish(s, 'non_arabs')).toBe(true)
      expect(formWantsEnglish(s, 'arabs')).toBe(false)
      expect(formWantsEnglish(s, 'both')).toBe(false)
      expect(formWantsEnglish(s, null)).toBe(false)
    }
    for (const s of ['math', 'science', 'biology', 'physics']) expect(formWantsEnglish(s, 'non_arabs')).toBe(false)
  })
  it('a ready link opens in English before anything is drawn; the others do not', () => {
    for (const [path, lang] of [['/apply/subjects/quran/non-arabs', 'en'], ['/apply/subjects/arabic/non-arabs', 'en'], ['/apply/subjects/islamic_studies/non-arabs', 'en'], ['/apply/subjects/english', 'en'], ['/apply/subjects/quran/arabs', 'ar'], ['/apply/subjects/quran', 'ar'], ['/apply/subjects/math', 'ar'], ['/apply/subjects/math/non-arabs', 'ar'], ['/apply', 'ar']] as const) {
      window.history.pushState({}, '', path)
      resetApplyLang()
      expect([path, getApplyLang()]).toEqual([path, lang])
      expect(localStorage.getItem('jawwid.apply.lang')).toBeNull() // chosen for the applicant, not remembered
    }
  })
  it('an address with ?lang=ar keeps Arabic even on a non-Arabs link', () => {
    window.history.pushState({}, '', '/apply/subjects/quran/non-arabs?lang=ar')
    resetApplyLang()
    expect(getApplyLang()).toBe('ar')
  })
})

describe('the form follows the answer', () => {
  it('the English subject link: English questions, buttons and direction from the first screen', async () => {
    window.history.pushState({}, '', '/apply/subjects/english')
    resetApplyLang()
    render('/apply/subjects/english')
    expect(await screen.findByLabelText(/Full name/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Submit application' })).toBeInTheDocument()
    expect(urls.every((u) => /lang=en/.test(u))).toBe(true)
  })
  it('choosing non-Arabs on the Quran form switches to English, keeps the typed answers, and choosing Arabs goes back', async () => {
    const user = userEvent.setup()
    render('/apply/subjects/quran')
    const name = await screen.findByLabelText(/الاسم الكامل/)
    await user.type(name, 'Karim')
    await user.click(screen.getByRole('radio', { name: 'أعاجم (غير العرب)' }))
    expect(await screen.findByLabelText(/Full name/)).toHaveValue('Karim')
    expect(getApplyLang()).toBe('en')
    await user.click(screen.getByRole('radio', { name: 'Arabs' }))
    await waitFor(() => expect(getApplyLang()).toBe('ar'))
    expect(await screen.findByLabelText(/الاسم الكامل/)).toHaveValue('Karim')
    expect(localStorage.getItem('jawwid.apply.lang')).toBeNull()
  })
  it('a language the applicant picks by hand wins over the form', async () => {
    const user = userEvent.setup()
    render('/apply/subjects/arabic')
    await screen.findByLabelText(/الاسم الكامل/)
    setApplyLang('ar') // the language button
    await user.click(screen.getByRole('radio', { name: 'أعاجم (غير العرب)' }))
    await new Promise((r) => setTimeout(r, 50))
    expect(getApplyLang()).toBe('ar')
    expect(localStorage.getItem('jawwid.apply.lang')).toBe(null)
    autoApplyLang() // even a late automatic switch does nothing after a manual choice
    expect(getApplyLang()).toBe('ar')
    revertAutoApplyLang()
    expect(getApplyLang()).toBe('ar')
  })
  it('Arabs, both and other subjects stay in Arabic', async () => {
    render('/apply/subjects/math')
    await screen.findByLabelText(/الاسم الكامل/)
    expect(getApplyLang()).toBe('ar')
    expect(urls.some((u) => /lang=en/.test(u))).toBe(false)
  })
})
