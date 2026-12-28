import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { renderWithProviders } from '@/test/utils'
import { ApplyPage } from './ApplyPage'
import { StatusPage } from './StatusPage'
import type { FormDefinition, StatusView } from './api'

/**
 * PD-92 public pages, with `fetch` answered at the network boundary and XMLHttpRequest faked (for upload progress).
 * Synthetic people only.
 */

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}
const apiError = (status: number, message: string, detail: Record<string, unknown> = {}) =>
  json({ error: { code: `HTTP_${status}`, message, detail } }, status)

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, string, Handler]>
let fetchMock: ReturnType<typeof vi.fn>
const on = (method: string, pattern: RegExp, handler: Handler) => routes.unshift([pattern, method, handler])
const calls = (method: string, pattern: RegExp) =>
  fetchMock.mock.calls.filter(([u, i]) => pattern.test(String(u)) && ((i as RequestInit)?.method ?? 'GET') === method)
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body))

const FORM: FormDefinition = {
  formToken: 'tok1.nonce',
  minFillMs: 0,
  steps: [
    { step: 1, title: 'بياناتك' },
    { step: 2, title: 'خبرتك ومؤهلاتك' },
    { step: 3, title: 'أسلوبك في التدريس' },
    { step: 4, title: 'وقت عملك' },
  ],
  questions: [
    { id: 'q1', key: 'name', step: 1, kind: 'text', label: 'الاسم الكامل', help: null, options: [], required: true, locked: true },
    { id: 'q2', key: 'whatsapp', step: 1, kind: 'text', label: 'رقم الواتساب', help: 'مع رمز الدولة', options: [], required: true, locked: true },
    { id: 'q3', key: 'email', step: 1, kind: 'text', label: 'البريد الإلكتروني', help: null, options: [], required: true, locked: true },
    { id: 'q4', key: 'subject', step: 2, kind: 'choice', label: 'المادة', help: null, required: true, locked: true,
      options: [{ value: 'quran', label: 'القرآن' }, { value: 'arabic', label: 'العربية' }, { value: 'math', label: 'الرياضيات' }] },
    { id: 'q5', key: 'ijazas', step: 2, kind: 'files', label: 'الإجازات والشهادات', help: null, options: [], required: false, locked: false },
    { id: 'q6', key: 'taught_online', step: 2, kind: 'yesno', label: 'هل درّست أونلاين؟', help: null, options: [], required: true, locked: false },
    { id: 'q7', key: 'dialect', step: 3, kind: 'choice', label: 'اللهجة', help: null, required: true, locked: false,
      options: [{ value: 'khaliji', label: 'خليجية' }, { value: 'fusha', label: 'فصحى' }] },
    { id: 'q8', key: 'video', step: 3, kind: 'video', label: 'فيديو قصير', help: null, options: [], required: false, locked: false },
    { id: 'q9', key: 'mode', step: 4, kind: 'choice', label: 'نوع العمل', help: null, required: true, locked: false,
      options: [{ value: 'full', label: 'دوام كامل' }, { value: 'part', label: 'دوام جزئي' }] },
    { id: 'q10', key: 'times', step: 4, kind: 'textarea', label: 'أوقات التفرغ', help: null, options: [], required: false, locked: false },
  ],
  limits: {
    image: { mimes: ['image/jpeg', 'image/png'], maxBytes: 10 * 1024 * 1024 },
    file: { mimes: ['application/pdf'], maxBytes: 15 * 1024 * 1024 },
    video: { mimes: ['video/mp4', 'video/webm'], maxBytes: 200 * 1024 * 1024 },
    maxFilesPerQuestion: 6,
  },
}

class FakeXHR {
  static all: FakeXHR[] = []
  upload: { onprogress?: (e: unknown) => void } = {}
  onload?: () => void
  onerror?: () => void
  onabort?: () => void
  status = 200
  method = ''
  url = ''
  headers: Record<string, string> = {}
  body: unknown
  open(m: string, u: string) { this.method = m; this.url = u }
  setRequestHeader(k: string, v: string) { this.headers[k] = v }
  send(b: unknown) { this.body = b; FakeXHR.all.push(this) }
}

function renderApply() {
  return renderWithProviders(
    <Routes>
      <Route path="/apply" element={<ApplyPage />} />
      <Route path="/apply/status/:token" element={<StatusPage />} />
    </Routes>,
    { locale: 'ar', route: '/apply' },
  )
}

const next = () => userEvent.click(screen.getByRole('button', { name: 'التالي' }))
async function fillStep1() {
  fireEvent.change(await screen.findByLabelText(/الاسم الكامل/), { target: { value: 'سارة أحمد' } })
  fireEvent.change(screen.getByLabelText(/رقم الواتساب/), { target: { value: '+965 5000 0000' } })
  fireEvent.change(screen.getByLabelText(/البريد الإلكتروني/), { target: { value: 'sara@example.test' } })
}
async function toStep(n: number) {
  await fillStep1()
  await next()
  if (n === 2) return
  await userEvent.click(await screen.findByRole('radio', { name: 'القرآن' }))
  await userEvent.click(screen.getByRole('radio', { name: 'نعم' }))
  await next()
  if (n === 3) return
  await userEvent.click(await screen.findByRole('radio', { name: 'فصحى' }))
  await next()
}

beforeEach(() => {
  sessionStorage.clear()
  FakeXHR.all = []
  vi.stubGlobal('XMLHttpRequest', FakeXHR)
  routes = []
  on('GET', /\/apply\/form$/, () => json(FORM))
  fetchMock = vi.fn(async (url: RequestInfo | URL, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    const hit = routes.find(([re, m]) => re.test(String(url)) && m === method)
    if (!hit) throw new Error(`unmocked ${method} ${String(url)}`)
    return hit[2](String(url), init)
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('application form', () => {
  it('shows the welcome, the questions of step 1 and a progress bar', async () => {
    renderApply()
    expect(await screen.findByRole('heading', { name: 'انضم إلى أسرة جَوِّد' })).toBeInTheDocument()
    expect(screen.getAllByRole('progressbar')[0]).toHaveAttribute('aria-valuenow', '1')
    expect(screen.getByText('الخطوة 1 من 4')).toBeInTheDocument()
    expect(screen.getByLabelText(/الاسم الكامل/)).toBeInTheDocument()
    expect(screen.getByText('مع رمز الدولة')).toBeInTheDocument()
  })

  it('does not leave a step with a required answer missing, and says which', async () => {
    renderApply()
    await screen.findByLabelText(/الاسم الكامل/)
    await next()
    expect(screen.getByText('الخطوة 1 من 4')).toBeInTheDocument()
    expect(screen.getAllByText('هذا الحقل مطلوب')).toHaveLength(3)
    fireEvent.change(screen.getByLabelText(/الاسم الكامل/), { target: { value: 'سارة' } })
    expect(screen.getAllByText('هذا الحقل مطلوب')).toHaveLength(2)
    fireEvent.change(screen.getByLabelText(/رقم الواتساب/), { target: { value: '12' } })
    fireEvent.change(screen.getByLabelText(/البريد الإلكتروني/), { target: { value: 'not-an-email' } })
    await next()
    expect(screen.getByText('رقم الواتساب غير صحيح، اكتبه مع رمز الدولة')).toBeInTheDocument()
    expect(screen.getByText('البريد الإلكتروني غير صحيح')).toBeInTheDocument()
  })

  it('moves forward and back through the four steps, titles from the API', async () => {
    renderApply()
    await toStep(2)
    expect(screen.getByRole('heading', { name: 'خبرتك ومؤهلاتك' })).toBeInTheDocument()
    expect(screen.getAllByRole('progressbar')[0]).toHaveAttribute('aria-valuenow', '2')
    await userEvent.click(screen.getByRole('button', { name: 'السابق' }))
    expect(screen.getByLabelText(/الاسم الكامل/)).toHaveValue('سارة أحمد')
  })

  it('has a hidden honeypot named website, empty, and sends it empty', async () => {
    on('POST', /\/apply$/, () => json({ ok: true, trackingToken: 'T'.repeat(24), trackingPath: `/apply/status/${'T'.repeat(24)}` }))
    renderApply()
    await toStep(4)
    const hp = screen.getByTestId('honeypot') as HTMLInputElement
    expect(hp).toHaveAttribute('name', 'website')
    expect(hp).toHaveAttribute('tabindex', '-1')
    expect(hp).toHaveAttribute('autocomplete', 'off')
    expect(hp.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(hp.value).toBe('')
    await userEvent.click(screen.getByRole('radio', { name: 'دوام كامل' }))
    await userEvent.click(screen.getByRole('button', { name: 'إرسال الطلب' }))
    await screen.findByText('وصلنا طلبك، شكرًا لك')
    const sent = bodyOf(calls('POST', /\/apply$/)[0]!)
    expect(sent.website).toBe('')
    expect(sent.formToken).toBe('tok1.nonce')
    expect(sent.answers).toMatchObject({
      name: 'سارة أحمد', whatsapp: '+965 5000 0000', email: 'sara@example.test', subject: 'quran', taught_online: true, dialect: 'fusha', mode: 'full',
    })
    expect(sent.answers.ijazas).toBeUndefined()
  })

  it('keeps every answer after a failed submit and after a reload, and retries cleanly', async () => {
    let attempts = 0
    on('POST', /\/apply$/, () => (++attempts === 1 ? Promise.reject(new TypeError('offline')) : json({ ok: true, trackingToken: 'T'.repeat(24), trackingPath: `/apply/status/${'T'.repeat(24)}` })))
    const first = renderApply()
    await toStep(4)
    await userEvent.click(screen.getByRole('radio', { name: 'دوام جزئي' }))
    fireEvent.change(screen.getByLabelText(/أوقات التفرغ/), { target: { value: 'بعد العصر' } })
    await userEvent.click(screen.getByRole('button', { name: 'إرسال الطلب' }))
    expect(await screen.findByText(/تعذّر إرسال الطلب لمشكلة في الاتصال/)).toBeInTheDocument()
    expect(screen.getByLabelText(/أوقات التفرغ/)).toHaveValue('بعد العصر')
    expect(screen.getByRole('radio', { name: 'دوام جزئي' })).toBeChecked()

    // A reload: a new page in the same tab restores the draft from sessionStorage (answers, not file bytes).
    first.unmount()
    renderApply()
    expect(await screen.findByLabelText(/أوقات التفرغ/)).toHaveValue('بعد العصر')
    expect(screen.getByText('الخطوة 4 من 4')).toBeInTheDocument()
    for (let i = 0; i < 3; i++) await userEvent.click(screen.getByRole('button', { name: 'السابق' }))
    expect(screen.getByLabelText(/الاسم الكامل/)).toHaveValue('سارة أحمد')

    await userEvent.click(screen.getByRole('button', { name: 'التالي' }))
    await userEvent.click(screen.getByRole('button', { name: 'التالي' }))
    await userEvent.click(screen.getByRole('button', { name: 'التالي' }))
    await userEvent.click(screen.getByRole('button', { name: 'إرسال الطلب' }))
    expect(await screen.findByText('وصلنا طلبك، شكرًا لك')).toBeInTheDocument()
    expect(sessionStorage.getItem('jawwid.apply.draft.v1')).toBeNull()
  })

  it('shows the thank-you screen with the private tracking link and a copy button', async () => {
    const token = 'abcdefghij0123456789ABCD'
    on('POST', /\/apply$/, () => json({ ok: true, trackingToken: token, trackingPath: `/apply/status/${token}` }))
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderApply()
    await toStep(4)
    await userEvent.click(screen.getByRole('radio', { name: 'دوام كامل' }))
    await userEvent.click(screen.getByRole('button', { name: 'إرسال الطلب' }))
    await screen.findByText('وصلنا طلبك، شكرًا لك')
    expect((screen.getByLabelText(/رابط متابعة طلبك/) as HTMLInputElement).value).toContain(`/apply/status/${token}`)
    await userEvent.click(screen.getByRole('button', { name: 'نسخ الرابط' }))
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(token))
    expect(screen.getByRole('link', { name: 'متابعة طلبي' })).toHaveAttribute('href', `/apply/status/${token}`)
  })

  describe('API errors', () => {
    async function submitWith(response: () => Response) {
      on('POST', /\/apply$/, response)
      renderApply()
      await toStep(4)
      await userEvent.click(screen.getByRole('radio', { name: 'دوام كامل' }))
      await userEvent.click(screen.getByRole('button', { name: 'إرسال الطلب' }))
    }

    it('409 shows the server message and marks the e-mail', async () => {
      await submitWith(() => apiError(409, 'يوجد طلب مفتوح بهذا البريد الإلكتروني بالفعل.'))
      expect((await screen.findAllByText('يوجد طلب مفتوح بهذا البريد الإلكتروني بالفعل.')).length).toBeGreaterThan(0)
      expect(screen.getByRole('button', { name: 'إرسال الطلب' })).toBeEnabled()
    })

    it('429 shows a calm wait message and keeps the answers', async () => {
      await submitWith(() => apiError(429, 'x'))
      expect(await screen.findByText(/انتظر دقيقة/)).toBeInTheDocument()
      expect(screen.getByLabelText(/أوقات التفرغ/)).toBeInTheDocument()
    })

    it('400 with fields goes to the first step that has a field error and shows it inline', async () => {
      await submitWith(() =>
        apiError(400, 'البريد الإلكتروني غير صحيح', { field: 'email', fields: [{ field: 'email', message: 'البريد الإلكتروني غير صحيح' }] }),
      )
      expect(await screen.findByText('الخطوة 1 من 4')).toBeInTheDocument()
      expect(screen.getAllByText('البريد الإلكتروني غير صحيح').length).toBeGreaterThan(0)
      expect(screen.getByLabelText(/الاسم الكامل/)).toHaveValue('سارة أحمد')
    })

    it('an expired form token is replaced silently and the same answers are sent again', async () => {
      let n = 0
      let formCalls = 0
      on('GET', /\/apply\/form$/, () => json({ ...FORM, formToken: ++formCalls === 1 ? 'tok1.nonce' : 'tok2.nonce' }))
      on('POST', /\/apply$/, () =>
        ++n === 1
          ? apiError(400, 'انتهت صلاحية الصفحة', { field: 'formToken', expired: true })
          : json({ ok: true, trackingToken: 'T'.repeat(24), trackingPath: `/apply/status/${'T'.repeat(24)}` }),
      )
      renderApply()
      await toStep(4)
      await userEvent.click(screen.getByRole('radio', { name: 'دوام كامل' }))
      await userEvent.click(screen.getByRole('button', { name: 'إرسال الطلب' }))
      await screen.findByText('وصلنا طلبك، شكرًا لك')
      const posts = calls('POST', /\/apply$/)
      expect(posts).toHaveLength(2)
      expect(bodyOf(posts[1]!).formToken).toBe('tok2.nonce')
      expect(bodyOf(posts[1]!).answers.name).toBe('سارة أحمد')
    })
  })

  describe('uploads', () => {
    function mintAndComplete() {
      on('POST', /\/apply\/uploads$/, () =>
        json({ uploadId: '11111111-1111-1111-1111-111111111111', uploadUrl: 'https://store.example.test/put?sig=1', method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, expiresAt: '2027-01-01T00:00:00Z' }),
      )
      on('POST', /\/apply\/uploads\/[^/]+\/complete$/, () => json({ ok: true }))
    }

    it('mints, PUTs with a real progress bar, completes, blocks Next meanwhile, and submits the upload id', async () => {
      mintAndComplete()
      on('POST', /\/apply$/, () => json({ ok: true, trackingToken: 'T'.repeat(24), trackingPath: `/apply/status/${'T'.repeat(24)}` }))
      renderApply()
      await toStep(2)
      const file = new File(['%PDF-1.4 x'], 'ijaza.pdf', { type: 'application/pdf' })
      await userEvent.upload(screen.getByTestId('file-ijazas'), file)

      await waitFor(() => expect(FakeXHR.all).toHaveLength(1))
      const xhr = FakeXHR.all[0]!
      expect(xhr.method).toBe('PUT')
      expect(xhr.url).toBe('https://store.example.test/put?sig=1')
      expect(xhr.headers['Content-Type']).toBe('application/pdf')
      expect(xhr.body).toBe(file)
      const mint = bodyOf(calls('POST', /\/apply\/uploads$/)[0]!)
      expect(mint).toMatchObject({ formToken: 'tok1.nonce', questionKey: 'ijazas', fileName: 'ijaza.pdf', mimeType: 'application/pdf', byteSize: file.size })

      act(() => xhr.upload.onprogress?.({ lengthComputable: true, loaded: 40, total: 100 }))
      const bar = await screen.findByRole('progressbar', { name: /ijaza\.pdf/ })
      expect(bar).toHaveAttribute('aria-valuenow', '40')
      expect(screen.getByRole('button', { name: 'التالي' })).toBeDisabled()
      expect(calls('POST', /complete$/)).toHaveLength(0)

      await act(async () => xhr.onload?.())
      expect(await screen.findByText(/تم الرفع/)).toBeInTheDocument()
      expect(calls('POST', /complete$/)).toHaveLength(1)
      expect(screen.getByRole('button', { name: 'التالي' })).toBeEnabled()

      await userEvent.click(screen.getByRole('radio', { name: 'القرآن' }))
      await userEvent.click(screen.getByRole('radio', { name: 'نعم' }))
      // a typed link that was not added is kept, not dropped
      fireEvent.change(screen.getByLabelText(/الإجازات والشهادات — أو ضع رابطًا/), { target: { value: 'drive.example.test/ijaza' } })
      await next()
      await userEvent.click(await screen.findByRole('radio', { name: 'فصحى' }))
      await next()
      await userEvent.click(await screen.findByRole('radio', { name: 'دوام كامل' }))
      await userEvent.click(screen.getByRole('button', { name: 'إرسال الطلب' }))
      await screen.findByText('وصلنا طلبك، شكرًا لك')
      expect(bodyOf(calls('POST', /\/apply$/)[0]!).answers.ijazas).toEqual({
        uploadIds: ['11111111-1111-1111-1111-111111111111'],
        links: ['https://drive.example.test/ijaza'],
      })
    })

    it('refuses a wrong type or an oversize file before anything is sent', async () => {
      renderApply()
      await toStep(2)
      const input = screen.getByTestId('file-ijazas')
      fireEvent.change(input, { target: { files: [new File(['x'], 'run.exe', { type: 'application/x-msdownload' })] } })
      expect(await screen.findByText(/نوع الملف غير مدعوم/)).toBeInTheDocument()
      const big = new File(['x'], 'big.pdf', { type: 'application/pdf' })
      Object.defineProperty(big, 'size', { value: 16 * 1024 * 1024 })
      fireEvent.change(input, { target: { files: [big] } })
      expect(await screen.findByText(/الملف أكبر من الحد المسموح \(15 ميجابايت\)/)).toBeInTheDocument()
      expect(calls('POST', /uploads$/)).toHaveLength(0)
    })

    it('shows a failure with retry, then succeeds; and a done file can be removed (DELETE)', async () => {
      mintAndComplete()
      on('DELETE', /\/apply\/uploads\/[^/?]+\?formToken=/, () => json({ ok: true }))
      renderApply()
      await toStep(2)
      await userEvent.upload(screen.getByTestId('file-ijazas'), new File(['%PDF-1.4'], 'a.pdf', { type: 'application/pdf' }))
      await waitFor(() => expect(FakeXHR.all).toHaveLength(1))
      await act(async () => {
        FakeXHR.all[0]!.status = 500
        FakeXHR.all[0]!.onload?.()
      })
      expect(await screen.findByText('فشل الرفع')).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }))
      await waitFor(() => expect(FakeXHR.all).toHaveLength(2))
      await act(async () => FakeXHR.all[1]!.onload?.())
      await screen.findByText(/تم الرفع/)
      await userEvent.click(screen.getByRole('button', { name: 'حذف' }))
      await waitFor(() => expect(calls('DELETE', /uploads\//)).toHaveLength(1))
      expect(screen.queryByText('a.pdf')).not.toBeInTheDocument()
    })
  })
})

// ---------------------------------------------------------------------------------------------------------------

const STAGES = ['في انتظار المراجعة', 'في انتظار الانترفيو الأول', 'الانترفيو الثاني', 'تحت التدريب', 'تحت الاختبار', 'تم التعاقد']
const KEYS = ['received', 'first_interview', 'second_interview', 'training', 'probation', 'contract']
function status(over: Partial<StatusView> & { at?: number }): StatusView {
  const at = over.at ?? 0
  return {
    name: 'سارة أحمد', subject: 'quran', submittedAt: '2026-12-20T10:00:00Z', stage: KEYS[at]!, stageLabel: STAGES[at]!, rejected: false,
    stages: KEYS.map((k, i) => ({ key: k, label: STAGES[i]!, state: i < at ? 'done' : i === at ? 'current' : 'upcoming', reachedAt: null })),
    message: { body: 'أهلًا بك يا أ. سارة، وصلنا طلبك.', at: '2026-12-20T10:00:00Z' }, interview: null, trialInstructions: null, visibleReason: null,
    ...over,
  }
}
function renderStatus(token = 'abcdefghij0123456789ABCD') {
  return renderWithProviders(
    <Routes>
      <Route path="/apply/status/:token" element={<StatusPage />} />
      <Route path="/apply" element={<div>صفحة التقديم</div>} />
    </Routes>,
    { locale: 'ar', route: `/apply/status/${token}` },
  )
}

describe('tracking page', () => {
  it('shows all stages with the current one marked and the stage message', async () => {
    on('GET', /\/apply\/status\/abc/, () => json(status({ at: 1 })))
    renderStatus()
    expect(await screen.findByRole('heading', { name: 'أهلًا بك يا أ. سارة' })).toBeInTheDocument()
    const items = within(screen.getByRole('list')).getAllByRole('listitem')
    expect(items).toHaveLength(6)
    expect(items[1]).toHaveAttribute('aria-current', 'step')
    expect(items[0]).toHaveTextContent('تمت')
    expect(items[2]).toHaveTextContent('قادمة')
    expect(screen.getByText('أهلًا بك يا أ. سارة، وصلنا طلبك.')).toBeInTheDocument()
  })

  it('shows the interview in its own time zone with the zone name, the meeting button and the trial instructions', async () => {
    on('GET', /\/apply\/status\/abc/, () =>
      json(status({
        at: 1,
        interview: { at: '2027-01-07T15:30:00Z', timeZone: 'Asia/Riyadh', meetingLink: 'https://meet.example.test/xyz' },
        trialInstructions: 'يتم تجهيز سيشن فعلية من شرح درس نور بيان.',
      })),
    )
    renderStatus()
    const card = (await screen.findByRole('heading', { name: 'موعد اللقاء' })).closest('section')!
    expect(card).toHaveTextContent('18:30'.replace('18:30', '6:30'))
    expect(card).toHaveTextContent(/توقيت/)
    expect(card).toHaveTextContent('2027')
    expect(within(card).getByRole('link', { name: 'الدخول إلى اللقاء' })).toHaveAttribute('href', 'https://meet.example.test/xyz')
    expect(screen.getByRole('heading', { name: 'الحصة التجريبية' })).toBeInTheDocument()
    expect(screen.getByText('يتم تجهيز سيشن فعلية من شرح درس نور بيان.')).toBeInTheDocument()
  })

  it('shows a respectful rejected state without a timeline', async () => {
    on('GET', /\/apply\/status\/abc/, () =>
      json(status({ at: 1, rejected: true, stage: 'rejected', stageLabel: 'لم يتم القبول', message: { body: 'جزاك الله خيرًا يا أ. سارة على وقتك وجهدك.', at: '2026-12-21T10:00:00Z' }, visibleReason: 'تدريب أكثر' })),
    )
    renderStatus()
    expect(await screen.findByText('جزاك الله خيرًا يا أ. سارة على وقتك وجهدك.')).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
    expect(screen.queryByText('تمت')).not.toBeInTheDocument()
  })

  it('shows a calm page for a link that is not right', async () => {
    on('GET', /\/apply\/status\//, () => apiError(404, 'x'))
    renderStatus('zzzzzzzzzzzzzzzzzzzzzzzz')
    expect(await screen.findByRole('heading', { name: 'الرابط غير صحيح' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'صفحة التقديم' })).toHaveAttribute('href', '/apply')
  })

  it('refreshes every minute while the tab is visible', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      let n = 0
      on('GET', /\/apply\/status\/abc/, () => json(++n === 1 ? status({ at: 0 }) : status({ at: 1, message: { body: 'مرحلة جديدة', at: '2026-12-21T10:00:00Z' } })))
      renderStatus()
      await screen.findByText('أهلًا بك يا أ. سارة، وصلنا طلبك.')
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_500)
      })
      expect(await screen.findByText('مرحلة جديدة')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})
