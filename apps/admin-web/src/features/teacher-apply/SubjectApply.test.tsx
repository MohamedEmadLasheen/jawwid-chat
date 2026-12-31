import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { renderWithProviders } from '@/test/utils'
import { SubjectApplyPage } from './SubjectApplyPage'
import type { FormDefinition, Question } from './api'
import { resetApplyLang } from './lang'

/** PD-98: /apply/subjects/<subject>: the subject's own form with the subject already chosen. */
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
let fetchMock: ReturnType<typeof vi.fn>
let answers: Array<[RegExp, string, (init?: RequestInit) => Response]>
const on = (method: string, re: RegExp, fn: (init?: RequestInit) => Response) => answers.unshift([re, method, fn])
const q = (key: string, kind: Question['kind'], extra: Partial<Question> = {}): Question =>
  ({ id: key, key, step: 1, kind, label: key, help: null, options: [], required: true, locked: false, ...extra })
const LIMITS = { image: { mimes: [], maxBytes: 1 }, file: { mimes: [], maxBytes: 1 }, video: { mimes: [], maxBytes: 1 }, audio: { mimes: [], maxBytes: 1 }, maxFilesPerQuestion: 6 }
const FORM: FormDefinition = {
  formToken: 'tok.nonce', minFillMs: 0, closed: false, job: null,
  subject: { value: 'math', label: 'الرياضيات' },
  steps: [{ step: 1, title: 'بياناتك' }],
  limits: LIMITS,
  questions: [q('name', 'text', { label: 'الاسم الكامل' }), q('whatsapp', 'text', { label: 'واتساب' })],
}
const render = (subject = 'math', rest = '') =>
  renderWithProviders(<Routes><Route path="/apply/subjects/:subject" element={<SubjectApplyPage />} /><Route path="/apply/subjects/:subject/:audience" element={<SubjectApplyPage />} /><Route path="/apply" element={<p>general form</p>} /></Routes>, { locale: 'ar', route: `/apply/subjects/${subject}${rest}` })

beforeEach(() => {
  sessionStorage.clear()
  answers = []
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const hit = answers.find(([re, m]) => m === (init?.method ?? 'GET') && re.test(String(url)))
    return hit ? hit[2](init) : json({ error: { message: 'unexpected' } }, 500)
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => { vi.unstubAllGlobals(); resetApplyLang() })

describe('the header of the teachers\' forms', () => {
  it('a subject form shows only the kicker and the title: no intro paragraph and no chips', async () => {
    on('GET', /\/apply\/form\?subject=math$/, () => json(FORM))
    const { container } = render('math')
    await screen.findByLabelText(/الاسم الكامل/)
    expect(screen.getByRole('heading', { level: 1, name: 'انضم إلى أسرة جَوِّد' })).toBeInTheDocument()
    expect(container.querySelector('.ap-hero__kicker')).toHaveTextContent('باب التقديم للمعلمين')
    expect(container.querySelector('.ap-hero__intro')).toBeNull()
    expect(container.querySelector('.ap-pills')).toBeNull()
    expect(screen.queryByText(/أكاديمية تعلّم الأطفال/)).toBeNull()
    expect(screen.queryByText('٤ خطوات قصيرة')).toBeNull()
    expect(container.querySelector('.ap-hero--plain')).not.toBeNull()
  })
  it('the same in English', async () => {
    on('GET', /\/apply\/form\?subject=math&lang=en$|\/apply\/form\?subject=math$/, () => json(FORM))
    const { container } = renderWithProviders(<Routes><Route path="/apply/subjects/:subject" element={<SubjectApplyPage />} /></Routes>, { locale: 'en', route: '/apply/subjects/math' })
    await screen.findByRole('heading', { level: 1 })
    expect(container.querySelector('.ap-hero__intro')).toBeNull()
    expect(container.querySelector('.ap-pills')).toBeNull()
    expect(screen.queryByText(/4 short steps/)).toBeNull()
  })
})

describe('a subject link', () => {
  it('asks the server for that subject, shows it as chosen and does not ask for it', async () => {
    on('GET', /\/apply\/form\?subject=math$/, () => json(FORM))
    render()
    expect(await screen.findByText('الاسم الكامل')).toBeInTheDocument()
    expect(screen.getByTestId('apply-subject')).toHaveTextContent('الرياضيات')
    expect(screen.queryByText('المادة التي تريد تدريسها')).toBeNull()
  })

  it('sends the subject with the application', async () => {
    on('GET', /\/apply\/form\?subject=math$/, () => json(FORM))
    on('POST', /\/apply$/, () => json({ ok: true, trackingToken: 't', trackingPath: '/apply/status/t' }))
    render()
    fireEvent.change(await screen.findByLabelText(/الاسم الكامل/), { target: { value: 'كريم' } })
    fireEvent.change(screen.getByLabelText(/واتساب/), { target: { value: '+201005550147' } })
    await userEvent.click(screen.getByRole('button', { name: 'إرسال الطلب' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => /\/apply$/.test(String(u)) && (i as RequestInit)?.method === 'POST')).toBe(true))
    const post = fetchMock.mock.calls.find(([u, i]) => /\/apply$/.test(String(u)) && (i as RequestInit)?.method === 'POST')!
    expect(JSON.parse(String((post[1] as RequestInit).body)).subject).toBe('math')
  })

  it('an unknown subject (the server says so) goes to the general form', async () => {
    on('GET', /\/apply\/form\?subject=astrology$/, () => json({ error: { message: 'مادة غير صحيحة', detail: { field: 'subject' } } }, 400))
    render('astrology')
    expect(await screen.findByText('general form')).toBeInTheDocument()
  })
})

/** PD-99: Arabs / non-Arabs on the Quran, Arabic and Islamic Studies forms, and the two ready links. */
describe('Arabs or non-Arabs', () => {
  const AUD = [{ value: 'arabs', label: 'عرب' }, { value: 'non_arabs', label: 'أعاجم (غير العرب)' }, { value: 'both', label: 'الاثنان' }]
  const QURAN: FormDefinition = {
    ...FORM,
    subject: { value: 'quran', label: 'القرآن الكريم' },
    questions: [
      q('name', 'text', { label: 'الاسم الكامل' }),
      q('audience_pref', 'choice', { label: 'لمن تفضّل أن تدرّس؟', options: AUD, condition: { key: 'subject', in: ['quran', 'arabic', 'islamic_studies'] } }),
      q('quran_voice', 'audio', { label: 'تسجيل سورة هود', condition: { key: 'subject', equals: 'quran' } }),
      q('intro_voice_en', 'audio', { label: 'تسجيل صوتي بالإنجليزية', condition: { all: [{ key: 'subject', in: ['quran', 'arabic', 'islamic_studies'] }, { key: 'audience_pref', in: ['non_arabs', 'both'] }] } }),
    ],
  }
  const renderQuran = (rest = '') => {
    on('GET', /\/apply\/form\?subject=quran$/, () => json(QURAN))
    render('quran', rest)
  }
  const chosen = (name: string) => expect(screen.getByRole('radio', { name })).toBeChecked()
  const asked = () => ['تسجيل سورة هود', 'تسجيل صوتي بالإنجليزية'].filter((l) => screen.queryByText(l, { exact: false }) !== null)

  it('without a ready link nothing is chosen; the Surat Hud recitation is asked of every Quran teacher', async () => {
    renderQuran()
    expect(await screen.findByText('لمن تفضّل أن تدرّس؟')).toBeInTheDocument()
    expect(screen.queryAllByRole('radio', { checked: true })).toHaveLength(0)
    expect(asked()).toEqual(['تسجيل سورة هود'])
  })
  it('/arabs opens the same form with Arabs chosen: the recitation is asked; the applicant can still change it', async () => {
    renderQuran('/arabs')
    await screen.findByText('لمن تفضّل أن تدرّس؟')
    chosen('عرب')
    expect(asked()).toEqual(['تسجيل سورة هود'])
    await userEvent.click(screen.getByRole('radio', { name: 'أعاجم (غير العرب)' }))
    expect(asked()).toEqual(['تسجيل سورة هود', 'تسجيل صوتي بالإنجليزية'])
    await userEvent.click(screen.getByRole('radio', { name: 'الاثنان' }))
    expect(asked()).toEqual(['تسجيل سورة هود', 'تسجيل صوتي بالإنجليزية'])
  })
  it('/non-arabs opens it with non-Arabs chosen: the recitation and the English recording are asked', async () => {
    renderQuran('/non-arabs')
    await screen.findByText('لمن تفضّل أن تدرّس؟')
    chosen('أعاجم (غير العرب)')
    expect(asked()).toEqual(['تسجيل سورة هود', 'تسجيل صوتي بالإنجليزية'])
  })
  it('the answer travels with the application (the hidden recording is not sent)', async () => {
    on('POST', /\/apply$/, () => json({ ok: true, trackingToken: 't', trackingPath: '/apply/status/t' }))
    QURAN.questions.forEach((x) => { if (x.kind === 'audio') x.required = false })
    renderQuran('/arabs')
    fireEvent.change(await screen.findByLabelText(/الاسم الكامل/), { target: { value: 'كريم' } })
    await userEvent.click(screen.getByRole('button', { name: 'إرسال الطلب' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => /\/apply$/.test(String(u)) && (i as RequestInit)?.method === 'POST')).toBe(true))
    const post = fetchMock.mock.calls.find(([u, i]) => /\/apply$/.test(String(u)) && (i as RequestInit)?.method === 'POST')!
    const body = JSON.parse(String((post[1] as RequestInit).body))
    expect(body.subject).toBe('quran')
    expect(body.answers.audience_pref).toBe('arabs')
    expect(body.answers).not.toHaveProperty('intro_voice_en')
  })
  it('a ready link with an unknown ending goes to the subject\'s own form', async () => {
    on('GET', /\/apply\/form\?subject=quran$/, () => json(QURAN))
    renderWithProviders(<Routes><Route path="/apply/subjects/:subject" element={<p>subject form</p>} /><Route path="/apply/subjects/:subject/:audience" element={<SubjectApplyPage />} /></Routes>, { locale: 'ar', route: '/apply/subjects/quran/martians' })
    expect(await screen.findByText('subject form')).toBeInTheDocument()
  })
})
