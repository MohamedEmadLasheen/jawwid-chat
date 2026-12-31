import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { renderWithProviders } from '@/test/utils'
import { JobsPage } from './JobsPage'
import { JobApplyPage } from './JobApplyPage'
import { StatusPage } from './StatusPage'
import { AudioRecorder } from './AudioRecorder'
import { isVisible, validateStep, buildPayload } from './form'
import type { FormDefinition, Question, StatusView } from './api'

/** PD-96 public pages: the jobs list, a job's own form (closed link, conditional AI questions, voice), and the task answer. */
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}
let fetchMock: ReturnType<typeof vi.fn>
let answers: Array<[RegExp, string, () => Response]>
const on = (method: string, re: RegExp, fn: () => Response) => answers.unshift([re, method, fn])

const q = (key: string, kind: Question['kind'], extra: Partial<Question> = {}): Question =>
  ({ id: key, key, step: 1, kind, label: key, help: null, options: [], required: true, locked: false, ...extra })
const LIMITS = {
  image: { mimes: ['image/png'], maxBytes: 1e7 }, file: { mimes: ['application/pdf'], maxBytes: 1e7 }, video: { mimes: ['video/mp4'], maxBytes: 1e8 },
  audio: { mimes: ['audio/mpeg', 'audio/mp4', 'audio/webm'], maxBytes: 2e7 }, maxFilesPerQuestion: 6,
}
const JOB = { slug: 'follow-supervisor', title: 'إشراف المتابعة', department: 'follow', departmentLabel: 'المتابعة', level: 'employee' as const, open: true }
const FORM: FormDefinition = {
  formToken: 'tok.nonce', minFillMs: 0, job: JOB, closed: false,
  steps: [{ step: 1, title: 'بياناتك' }],
  limits: LIMITS,
  questions: [
    q('name', 'text', { label: 'الاسم الكامل' }),
    q('ai_use', 'yesno', { label: 'هل تستخدم الذكاء الاصطناعي؟' }),
    q('ai_tools', 'text', { label: 'ما الأدوات؟', condition: { key: 'ai_use', equals: true } }),
    q('voice', 'audio', { label: 'سجّل صوتك' }),
    q('video', 'video', { label: 'فيديو (يفضّل)', required: false }),
  ],
}

beforeEach(() => {
  sessionStorage.clear()
  answers = []
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const hit = answers.find(([re, m]) => m === method && re.test(String(url)))
    return hit ? hit[2]() : json({ error: { message: 'unexpected' } }, 500)
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('conditional questions', () => {
  it('a question with a condition exists only while its trigger matches, and is neither required nor sent otherwise', () => {
    const tools = FORM.questions.find((x) => x.key === 'ai_tools')!
    expect(isVisible(tools, { ai_use: false })).toBe(false)
    expect(isVisible(tools, { ai_use: true })).toBe(true)
    expect(validateStep(FORM.questions, { name: 'س', ai_use: false }, 1).ai_tools).toBeUndefined()
    expect(validateStep(FORM.questions, { name: 'س', ai_use: true }, 1).ai_tools).toBeDefined()
    expect(buildPayload(FORM.questions, { name: 'س', ai_use: false, ai_tools: 'x' })).not.toHaveProperty('ai_tools')
  })
})

describe('the jobs page', () => {
  it('lists the open jobs, each linking to its own form', async () => {
    on('GET', /\/apply\/jobs$/, () => json({ jobs: [JOB, { ...JOB, slug: 'sales-supervisor', title: 'إشراف المبيعات', department: 'sales', departmentLabel: 'المبيعات' }] }))
    renderWithProviders(<Routes><Route path="/apply/jobs" element={<JobsPage />} /></Routes>, { locale: 'ar', route: '/apply/jobs' })
    expect(await screen.findByText('إشراف المتابعة')).toBeInTheDocument()
    const links = screen.getAllByRole('link', { name: 'قدّم الآن' })
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/apply/jobs/follow-supervisor', '/apply/jobs/sales-supervisor'])
  })
  it('says so when nothing is open', async () => {
    on('GET', /\/apply\/jobs$/, () => json({ jobs: [] }))
    renderWithProviders(<Routes><Route path="/apply/jobs" element={<JobsPage />} /></Routes>, { locale: 'ar', route: '/apply/jobs' })
    expect(await screen.findByText(/لا توجد وظائف مفتوحة/)).toBeInTheDocument()
  })
})

describe('a job form', () => {
  const render = (slug = 'follow-supervisor') =>
    renderWithProviders(<Routes><Route path="/apply/jobs/:slug" element={<JobApplyPage />} /></Routes>, { locale: 'ar', route: `/apply/jobs/${slug}` })

  it('a staff job keeps its own intro and chips in the header', async () => {
    on('GET', /\/apply\/form\?job=follow-supervisor$/, () => json({ job: JOB, closed: false, formToken: 'tok.nonce', minFillMs: 0, steps: [{ step: 1, title: 'بياناتك' }], limits: LIMITS, questions: [] }))
    const { container } = render('follow-supervisor')
    await screen.findByRole('heading', { level: 1 })
    expect(container.querySelector('.ap-hero__intro')).not.toBeNull()
    expect(container.querySelector('.ap-pills')).not.toBeNull()
  })
  it('a closed job shows "التقديم مقفول حاليًا" and no form', async () => {
    on('GET', /\/apply\/form\?job=designer$/, () => json({ job: { ...JOB, slug: 'designer', open: false }, closed: true, closedMessage: 'التقديم مقفول حاليًا' }))
    render('designer')
    expect(await screen.findByRole('heading', { name: 'التقديم مقفول حاليًا' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /التالي|إرسال/ })).toBeNull()
  })

  it('asks for the job in every request, shows the AI follow-ups only after "yes", and requires the voice', async () => {
    on('GET', /\/apply\/form\?job=follow-supervisor$/, () => json(FORM))
    render()
    expect(await screen.findByText('الاسم الكامل')).toBeInTheDocument()
    expect(screen.queryByText('ما الأدوات؟')).toBeNull()
    await userEvent.click(screen.getByRole('radio', { name: 'نعم' }))
    expect(await screen.findByText('ما الأدوات؟')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: 'لا' }))
    await waitFor(() => expect(screen.queryByText('ما الأدوات؟')).toBeNull())
    fireEvent.change(screen.getByLabelText(/الاسم الكامل/), { target: { value: 'كريم' } })
    await userEvent.click(screen.getByRole('button', { name: 'إرسال الطلب' }))
    expect(await screen.findByText('هذا الحقل مطلوب')).toBeInTheDocument() // the voice
    expect(fetchMock.mock.calls.every(([u]) => !String(u).includes('/apply/status'))).toBe(true)
    expect(screen.getByText(/فيديو \(يفضّل\)/)).toBeInTheDocument()
  })
})

describe('the voice recorder', () => {
  it('says so when the browser cannot record, and offers the upload instead', () => {
    vi.stubGlobal('MediaRecorder', undefined)
    renderWithProviders(<AudioRecorder onRecorded={() => undefined} />, { locale: 'ar' })
    expect(screen.getByTestId('no-recorder')).toBeInTheDocument()
  })
  it('asks for the microphone, and tells a refusal in plain words', async () => {
    class MR { static isTypeSupported = (t: string) => t === 'audio/webm'; mimeType = 'audio/webm' }
    vi.stubGlobal('MediaRecorder', MR)
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn().mockRejectedValue(new DOMException('no', 'NotAllowedError')) } })
    renderWithProviders(<AudioRecorder onRecorded={() => undefined} />, { locale: 'ar' })
    await userEvent.click(screen.getByTestId('rec-start'))
    expect(await screen.findByRole('alert')).toHaveTextContent('لم يُسمح بالميكروفون')
  })
})

describe('the tracking page of an applicant', () => {
  const view = (over: Partial<StatusView> = {}): StatusView => ({
    kind: 'hiring', jobTitle: 'إشراف المعلمين', name: 'كريم محمود', subject: null, submittedAt: '2026-12-29T00:00:00Z', stage: 'first_interview', stageLabel: 'الانترفيو الأول', rejected: false,
    stages: [
      { key: 'received', label: 'في انتظار المراجعة', state: 'done', reachedAt: null }, { key: 'first_interview', label: 'الانترفيو الأول', state: 'current', reachedAt: null },
      { key: 'management_meeting', label: 'لقاء الإدارة', state: 'upcoming', reachedAt: null },
    ],
    message: { body: 'أهلًا كريم', at: '2026-12-29T00:00:00Z' }, interview: null, trialInstructions: null, visibleReason: null, limits: LIMITS,
    tasks: [{ id: 't1', body: 'المهمة العملية', dueAt: '2027-01-02T00:00:00Z', overdue: false, canSubmit: true, submissions: [] }],
    ...over,
  })
  const render = () => renderWithProviders(<Routes><Route path="/apply/status/:token" element={<StatusPage />} /></Routes>, { locale: 'ar', route: '/apply/status/abc' })

  it('shows every stage including لقاء الإدارة, the job, and the task with an answer box', async () => {
    on('GET', /\/apply\/status\/abc$/, () => json(view()))
    render()
    expect(await screen.findByText('لقاء الإدارة')).toBeInTheDocument()
    expect(screen.getByText('إشراف المعلمين')).toBeInTheDocument()
    expect(screen.getByText('المهمة العملية', { selector: 'p' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'تسليم الإجابة' })).toBeInTheDocument()
  })
  it('sends a text answer to the task and shows it as sent', async () => {
    on('GET', /\/apply\/status\/abc$/, () => json(view()))
    on('POST', /\/apply\/status\/abc\/tasks\/t1\/submissions$/, () => json(view({ tasks: [{ id: 't1', body: 'المهمة العملية', dueAt: '2027-01-02T00:00:00Z', overdue: false, canSubmit: true, submissions: [{ id: 's1', text: 'ردي', links: [], files: [], late: false, at: '2026-12-29T01:00:00Z' }] }] })))
    render()
    fireEvent.change(await screen.findByLabelText('اكتب إجابتك'), { target: { value: 'ردي' } })
    await userEvent.click(screen.getByRole('button', { name: 'تسليم الإجابة' }))
    expect(await screen.findByText(/وصلتنا إجابتك/)).toBeInTheDocument()
    const post = fetchMock.mock.calls.find(([u]) => String(u).endsWith('/tasks/t1/submissions'))!
    expect(JSON.parse(String((post[1] as RequestInit).body))).toMatchObject({ text: 'ردي', links: [], uploadIds: [] })
  })
  it('refuses an empty answer before sending anything', async () => {
    on('GET', /\/apply\/status\/abc$/, () => json(view()))
    render()
    await userEvent.click(await screen.findByRole('button', { name: 'تسليم الإجابة' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('اكتب إجابتك أو أرفق ملفًا أو رابطًا')
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/submissions'))).toBe(false)
  })
  it('a rejected applicant sees no task box', async () => {
    on('GET', /\/apply\/status\/abc$/, () => json(view({ rejected: true, stage: 'rejected' })))
    render()
    await screen.findByText(/حالة الطلب/)
    expect(screen.queryByRole('button', { name: 'تسليم الإجابة' })).toBeNull()
  })
})
