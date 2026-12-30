import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { renderWithProviders } from '@/test/utils'
import { SubjectApplyPage } from './SubjectApplyPage'
import type { FormDefinition, Question } from './api'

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
const render = (subject = 'math') =>
  renderWithProviders(<Routes><Route path="/apply/subjects/:subject" element={<SubjectApplyPage />} /><Route path="/apply" element={<p>general form</p>} /></Routes>, { locale: 'ar', route: `/apply/subjects/${subject}` })

beforeEach(() => {
  sessionStorage.clear()
  answers = []
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const hit = answers.find(([re, m]) => m === (init?.method ?? 'GET') && re.test(String(url)))
    return hit ? hit[2](init) : json({ error: { message: 'unexpected' } }, 500)
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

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

  it('an unknown subject goes to the general form', async () => {
    render('history')
    expect(await screen.findByText('general form')).toBeInTheDocument()
  })
})
