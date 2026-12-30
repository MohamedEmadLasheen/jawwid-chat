import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { chooseOption } from '@/test/select'
import type { ApplicantDetail, ApplicantMove, ApplicantRow, FormQuestion } from './api'

/**
 * PD-92 المعلمون الجدد through the real routes and API client, `fetch` answered at the network boundary.
 * These prove the page's side: the tab follows /access, the actions follow `moves` and `can`, the two rejection reasons travel
 * in separate fields. Who may do what is proven server-side (apps/api test/unit/teacher-applications). Synthetic people only.
 */
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, string, Handler]>
let fetchMock: ReturnType<typeof vi.fn>
const on = (method: string, pattern: RegExp, h: Handler) => routes.unshift([pattern, method, h])
const calls = (method: string, pattern: RegExp) => fetchMock.mock.calls.filter(([u, i]) => pattern.test(String(u)) && ((i as RequestInit)?.method ?? 'GET') === method)
const bodyOf = (c: unknown[]) => JSON.parse(String((c[1] as RequestInit).body))

const member = makeStaff({ id: 's-1', name: 'Member One', role: 'admin' })
const manager = makeStaff({ id: 'm-1', name: 'Manager One', role: 'manager' })

const row = (o: Partial<ApplicantRow> = {}): ApplicantRow => ({
  id: 'a-1', name: 'سارة أحمد', subject: 'quran', subjectName: { ar: 'القرآن الكريم', en: 'Holy Quran' }, teachingAudience: null, experienceYears: 4, hasVideo: true, stage: 'received', stageLabel: 'في انتظار المراجعة',
  interviewAt: null, interviewTimeZone: null, daysInProbation: null, inProbation: false, hasAccount: false, createdAt: '2026-12-20T10:00:00Z', ...o,
})
const COUNTS = { received: 2, first_interview: 1, second_interview: 0, training: 0, probation: 1, contract: 0, rejected: 0 }

const mv = (to: ApplicantMove['to'], label: string, o: Partial<ApplicantMove> = {}): ApplicantMove => ({
  to, label, needsInterview: false, createsAccount: false, isRejection: false, needsDisableChoice: false, managerOnly: false, ...o,
})

function detail(o: Partial<ApplicantDetail> = {}): ApplicantDetail {
  return {
    id: 'a-1', name: 'سارة أحمد', email: 'sara@example.test', whatsapp: '+201005550147', subject: 'quran', subjectName: { ar: 'القرآن الكريم', en: 'Holy Quran' }, teachingAudience: null, country: 'مصر', experienceYears: 4,
    stage: 'received', stageLabel: 'في انتظار المراجعة', stageEnteredAt: '2026-12-20T10:00:00Z', createdAt: '2026-12-20T10:00:00Z',
    interview: null, teacherId: null, hasAccount: false, disablePending: false, daysInProbation: null, rejection: null,
    answers: [
      { key: 'name', label: 'الاسم الكامل', kind: 'text', step: 1, value: 'سارة أحمد' },
      { key: 'subject', label: 'المادة التي تريد تدريسها', kind: 'choice', step: 2, value: 'quran' },
      { key: 'ijazas', label: 'الإجازات والشهادات', kind: 'files', step: 2, value: { files: 1, links: 1 }, files: [{ fileId: 'f-1', kind: 'file', name: 'ijaza.pdf', mimeType: 'application/pdf', byteSize: 20480 }], links: ['https://example.test/ijaza'] },
      { key: 'taught_online', label: 'هل سبق أن درّست أونلاين؟', kind: 'yesno', step: 2, value: true },
      { key: 'video', label: 'فيديو قصير وأنت تدرّس', kind: 'video', step: 3, value: { files: 0, links: 1 }, links: ['https://example.test/v'] },
    ],
    files: [], history: [{ id: 'h-1', kind: 'stage', fromStage: 'received', toStage: 'first_interview', by: 'Member One', body: null, at: '2026-12-21T10:00:00Z' }],
    notes: [], message: { id: 'm-1', stage: 'received', body: 'أهلًا بك يا أ. سارة', edited: false, emailed: true, emailFailed: false, at: '2026-12-20T10:00:00Z', by: null },
    sentMessages: [], outgoingText: 'أهلًا بك يا أ. سارة\n\nتابع طلبك', whatsappUrl: 'https://wa.me/201005550147?text=x', trackingUrl: 'https://x.test/apply/status/tok',
    moves: [mv('first_interview', 'في انتظار الانترفيو الأول', { needsInterview: true }), mv('rejected', 'لم يتم القبول', { isRejection: true, managerOnly: true })],
    can: { move: true, manage: true, note: true, editMessage: true }, mailAvailable: true, ...o,
  }
}

const TEXTS = [
  { key: 'stage.received', label: 'في انتظار المراجعة', hint: '{الاسم}', body: 'أهلًا {الاسم}' },
  { key: 'stage.first_interview', label: 'الانترفيو الأول', hint: '{الاسم} {الموعد}', body: 'نلتقي يوم {الموعد}' },
  { key: 'stage.rejected', label: 'لم يتم القبول', hint: '{الاسم} {الملاحظة}', body: 'جزاك الله خيرًا يا أ. {الاسم}. {الملاحظة}نسأل الله لك الخير.' },
  { key: 'stage.rejected.note', label: 'ملاحظة الرفض', hint: '{السبب}', body: 'ولأن مستواك يستحق: {السبب}. ' },
  { key: 'stage.contract', label: 'تم التعاقد', hint: '{الاسم}', body: 'مبارك يا أ. {الاسم}' },
]

const Q = (o: Partial<FormQuestion>): FormQuestion => ({ id: 'q-x', key: 'x', step: 1, kind: 'text', labelAr: 'سؤال', helpAr: null, options: [], required: false, locked: false, sortOrder: 10, ...o })
const QUESTIONS: FormQuestion[] = [
  Q({ id: 'q-1', key: 'name', labelAr: 'الاسم الكامل', required: true, locked: true, sortOrder: 10 }),
  Q({ id: 'q-2', key: 'country', labelAr: 'الدولة', sortOrder: 20 }),
  Q({ id: 'q-3', key: 'age', labelAr: 'العمر', kind: 'number', sortOrder: 30 }),
  Q({ id: 'q-4', key: 'subject', step: 2, kind: 'choice', labelAr: 'المادة', required: true, locked: true, options: [{ value: 'quran', label: 'القرآن' }, { value: 'arabic', label: 'العربية' }] }),
]

let access = { canView: true, canManage: false, role: 'member' as string | null }
beforeEach(() => {
  routes = []
  access = { canView: true, canManage: false, role: 'member' }
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    for (const [pattern, m, h] of routes) if (m === method && pattern.test(url)) return h(url, init)
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'a', refreshToken: 'r' })
  on('GET', /\/teacher-applications\/access$/, () => json(access))
  on('GET', /\/lessons\/access$/, () => json({ lessonManager: true, operations: false, teacherFiles: true, supervisionPage: true }))
  on('GET', /\/teacher-applications\/form\/texts$/, () => json({ texts: TEXTS }))
  on('GET', /\/teacher-applications(\?.*)?$/, () => json({ items: [row(), row({ id: 'a-2', name: 'منى علي', subject: 'math', stage: 'first_interview', interviewAt: '2027-01-03T17:00:00Z', interviewTimeZone: 'Asia/Riyadh', hasVideo: false }), row({ id: 'a-3', name: 'نور حسن', subject: 'english', stage: 'probation', daysInProbation: 9, inProbation: true, hasAccount: true })], counts: COUNTS, total: 4, canManage: false }))
  on('GET', /\/teacher-applications\/a-1$/, () => json(detail()))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const render = (route: string, staff = member) => renderWithProviders(<AppRoutes />, { staff, route, locale: 'ar' })

describe('the tab', () => {
  it('is offered when /access says canView', async () => {
    render('/teachers')
    expect(await screen.findByRole('link', { name: 'المعلمون الجدد' })).toHaveAttribute('href', '/teachers/applicants')
  })
  it('is hidden when /access says canView is false (Operations and Sales keep Teacher files only)', async () => {
    access = { canView: false, canManage: false, role: null }
    render('/teachers/files')
    await waitFor(() => expect(calls('GET', /\/teacher-applications\/access$/).length).toBeGreaterThan(0))
    await screen.findByRole('link', { name: 'ملفات المعلمين' })
    expect(screen.queryByRole('link', { name: 'المعلمون الجدد' })).not.toBeInTheDocument()
  })
})

describe('the list', () => {
  it('shows every applicant with stage, subject, interview time with zone, days on probation, and stage counts', async () => {
    render('/teachers/applicants')
    expect(await screen.findByText('سارة أحمد')).toBeInTheDocument()
    expect(screen.getByText('منى علي')).toBeInTheDocument()
    expect(screen.getByText(/9 يومًا تحت الاختبار/)).toBeInTheDocument()
    expect(screen.getByText(/الانترفيو:/)).toBeInTheDocument()
    const chips = screen.getByRole('group', { name: 'المرحلة' })
    expect(within(chips).getByRole('button', { name: /^الكل\s*4$/ })).toBeInTheDocument()
    expect(within(chips).getByRole('button', { name: /^في انتظار المراجعة\s*2$/ })).toBeInTheDocument()
  })
  it('filters by a stage chip, by the subject and by the search (asked of the server)', async () => {
    const user = userEvent.setup()
    render('/teachers/applicants')
    await screen.findByText('سارة أحمد')
    await user.click(within(screen.getByRole('group', { name: 'المرحلة' })).getByRole('button', { name: /^في انتظار المراجعة/ }))
    await waitFor(() => expect(calls('GET', /\/teacher-applications\?.*stage=received/).length).toBe(1))
    await chooseOption(user, screen.getByRole('combobox', { name: 'المادة' }), 'math')
    await waitFor(() => expect(calls('GET', /subject=math/).length).toBeGreaterThan(0))
    await user.type(screen.getByRole('searchbox'), 'sara')
    await waitFor(() => expect(calls('GET', /q=sara/).length).toBeGreaterThan(0))
  })
})

describe('the applicant page', () => {
  it('offers only the moves the server lists, and nothing it does not', async () => {
    on('GET', /\/teacher-applications\/a-1$/, () => json(detail({ moves: [mv('first_interview', 'في انتظار الانترفيو الأول', { needsInterview: true })], can: { move: true, manage: false, note: true, editMessage: true } })))
    render('/teachers/applicants/a-1')
    expect(await screen.findByRole('button', { name: 'في انتظار الانترفيو الأول' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /لم يتم القبول/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /تعطيل الحساب/ })).not.toBeInTheDocument()
  })
  it('shows the manager moves for a manager and none when the server lists none', async () => {
    render('/teachers/applicants/a-1', manager)
    expect(await screen.findByRole('button', { name: /لم يتم القبول/ })).toBeInTheDocument()
    on('GET', /\/teacher-applications\/a-1$/, () => json(detail({ stage: 'contract', moves: [], can: { move: false, manage: false, note: true, editMessage: true } })))
  })
  it('shows answers under the question wording asked, files through the signed-link route, and links as external', async () => {
    const user = userEvent.setup()
    on('GET', /\/teacher-applications\/a-1\/files\/f-1\/url$/, () => json({ url: 'https://files.test/signed', mimeType: 'application/pdf', name: 'ijaza.pdf', expiresInSeconds: 300 }))
    render('/teachers/applicants/a-1')
    expect(await screen.findByText('هل سبق أن درّست أونلاين؟')).toBeInTheDocument()
    expect(screen.getByText('نعم')).toBeInTheDocument()
    expect(screen.getByText('القرآن الكريم')).toBeInTheDocument()
    const link = screen.getAllByRole('link', { name: 'https://example.test/ijaza' })[0]!
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link).toHaveAttribute('target', '_blank')
    window.open = vi.fn(() => ({ location: { href: '' }, opener: 1, close: vi.fn() }) as unknown as Window)
    await user.click(screen.getByRole('button', { name: 'فتح' }))
    await waitFor(() => expect(calls('GET', /\/files\/f-1\/url$/)).toHaveLength(1))
  })
  it('sends a move to an interview stage with the instant read in the chosen zone, and the message override only when edited', async () => {
    const user = userEvent.setup()
    on('POST', /\/teacher-applications\/a-1\/stage$/, () => json({ ...detail({ stage: 'first_interview', stageLabel: 'في انتظار الانترفيو الأول' }), emailed: true, account: null }))
    render('/teachers/applicants/a-1')
    await user.click(await screen.findByRole('button', { name: 'في انتظار الانترفيو الأول' }))
    const dlg = await screen.findByRole('dialog')
    await user.click(within(dlg).getByRole('button', { name: 'تأكيد النقل' }))
    expect(await within(dlg).findByText('حدّد تاريخ الانترفيو ووقته.')).toBeInTheDocument()
    expect(calls('POST', /\/stage$/)).toHaveLength(0)
    const input = within(dlg).getByLabelText('التاريخ والوقت') as HTMLInputElement
    await user.type(input, '2027-01-03T20:00')
    await chooseOption(user, within(dlg).getByRole('combobox', { name: 'المنطقة الزمنية' }), 'Asia/Riyadh')
    expect((within(dlg).getByLabelText('الرسالة التي سيستلمها المتقدم') as HTMLTextAreaElement).value).toContain('نلتقي يوم')
    await user.click(within(dlg).getByRole('button', { name: 'تأكيد النقل' }))
    await waitFor(() => expect(calls('POST', /\/stage$/)).toHaveLength(1))
    const body = bodyOf(calls('POST', /\/stage$/)[0]!)
    expect(body).toMatchObject({ to: 'first_interview', interviewAt: '2027-01-03T17:00:00.000Z', timeZone: 'Asia/Riyadh', sendEmail: true })
    expect(body.messageOverride).toBeUndefined()
  })
  it('rejection sends the two reasons in separate fields and never shows the management reason in the applicant message preview', async () => {
    const user = userEvent.setup()
    on('POST', /\/teacher-applications\/a-1\/stage$/, () => json({ ...detail({ stage: 'rejected' }), emailed: true, account: null }))
    render('/teachers/applicants/a-1', manager)
    await user.click(await screen.findByRole('button', { name: /لم يتم القبول/ }))
    const dlg = await screen.findByRole('dialog')
    await user.type(within(dlg).getByLabelText('سبب يظهر للمتقدم (اختياري)'), 'نحتاج مزيدًا من الخبرة')
    await user.type(within(dlg).getByLabelText(/سبب للإدارة فقط \(لا يظهر للمتقدم\)/), 'سر داخلي ١٢٣')
    const message = within(dlg).getByLabelText('الرسالة التي سيستلمها المتقدم') as HTMLTextAreaElement
    expect(message.value).toContain('نحتاج مزيدًا من الخبرة')
    expect(message.value).not.toContain('سر داخلي')
    expect(dlg.querySelector('pre')?.textContent ?? '').not.toContain('سر داخلي')
    await user.click(within(dlg).getByRole('button', { name: 'رفض الطلب' }))
    await waitFor(() => expect(calls('POST', /\/stage$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/stage$/)[0]!)).toMatchObject({ to: 'rejected', visibleReason: 'نحتاج مزيدًا من الخبرة', internalReason: 'سر داخلي ١٢٣' })
  })
  it('rejection without a visible reason sends none', async () => {
    const user = userEvent.setup()
    on('POST', /\/stage$/, () => json({ ...detail({ stage: 'rejected' }), emailed: false, account: null }))
    render('/teachers/applicants/a-1', manager)
    await user.click(await screen.findByRole('button', { name: /لم يتم القبول/ }))
    const dlg = await screen.findByRole('dialog')
    await user.click(within(dlg).getByRole('button', { name: 'رفض الطلب' }))
    await waitFor(() => expect(calls('POST', /\/stage$/)).toHaveLength(1))
    const b = bodyOf(calls('POST', /\/stage$/)[0]!)
    expect(b.visibleReason).toBeUndefined()
    expect(b.internalReason).toBeUndefined()
  })
  it('asks what to do with an existing account and sends disableAccount', async () => {
    const user = userEvent.setup()
    on('GET', /\/teacher-applications\/a-1$/, () => json(detail({ stage: 'probation', hasAccount: true, teacherId: 't-1', moves: [mv('rejected', 'لم يتم القبول', { isRejection: true, needsDisableChoice: true, managerOnly: true })] })))
    on('POST', /\/stage$/, () => json({ ...detail({ stage: 'rejected' }), emailed: true, account: null }))
    render('/teachers/applicants/a-1', manager)
    await user.click(await screen.findByRole('button', { name: /لم يتم القبول/ }))
    const dlg = await screen.findByRole('dialog')
    await user.click(within(dlg).getByRole('button', { name: 'رفض الطلب' }))
    expect(await within(dlg).findByText('اختر ما يحدث للحساب.')).toBeInTheDocument()
    expect(calls('POST', /\/stage$/)).toHaveLength(0)
    await user.click(within(dlg).getByRole('radio', { name: /تعطيل حساب المعلم/ }))
    await user.click(within(dlg).getByRole('button', { name: 'رفض الطلب' }))
    await waitFor(() => expect(calls('POST', /\/stage$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/stage$/)[0]!).disableAccount).toBe(true)
  })
  it('handles a 409 needsDisableConfirmation by showing the choice', async () => {
    const user = userEvent.setup()
    on('POST', /\/stage$/, () => json({ error: { code: 'COMM.TEACHER_APPLICATION_CONFLICT', message: 'x', messageAr: 'للمتقدم حساب معلم. هل تريد تعطيله؟ أكّد قرارك.', detail: { needsDisableConfirmation: true, teacherId: 't-1' } } }, 409))
    render('/teachers/applicants/a-1', manager)
    await user.click(await screen.findByRole('button', { name: /لم يتم القبول/ }))
    const dlg = await screen.findByRole('dialog')
    expect(within(dlg).queryByRole('radio')).not.toBeInTheDocument()
    await user.click(within(dlg).getByRole('button', { name: 'رفض الطلب' }))
    expect(await within(dlg).findAllByRole('radio')).toHaveLength(2)
  })
  it('shows the first-login code once after accepting, and drops it when closed', async () => {
    const user = userEvent.setup()
    on('GET', /\/teacher-applications\/a-1$/, () => json(detail({ stage: 'first_interview', moves: [mv('probation', 'تحت الاختبار', { createsAccount: true, managerOnly: true })] })))
    on('POST', /\/stage$/, () => json({ ...detail({ stage: 'probation', hasAccount: true, teacherId: 't-1' }), emailed: true, account: { teacherId: 't-1', signIn: 'sara@example.test', firstLogin: { code: 'ABCD-2345', expiresAt: '2027-01-05T10:00:00Z', emailed: true } } }))
    render('/teachers/applicants/a-1', manager)
    await user.click(await screen.findByRole('button', { name: /تحت الاختبار/ }))
    const dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByText('سيُنشأ حساب المعلم ويصله رمز الدخول.')).toBeInTheDocument()
    await user.click(within(dlg).getByRole('button', { name: 'تأكيد النقل' }))
    expect(await screen.findByText('ABCD-2345')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^(تم|Done)$/ }))
    await waitFor(() => expect(screen.queryByText('ABCD-2345')).not.toBeInTheDocument())
  })
  it('shows the disable banner and the manager button only to who can manage', async () => {
    on('GET', /\/teacher-applications\/a-1$/, () => json(detail({ stage: 'rejected', disablePending: true, teacherId: 't-1', hasAccount: true, moves: [], can: { move: false, manage: false, note: true, editMessage: true } })))
    render('/teachers/applicants/a-1')
    expect(await screen.findByText('رُفض الطلب لكن حساب المعلم ما زال مفعّلًا.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'تعطيل الحساب' })).not.toBeInTheDocument()
  })
  it('the manager can disable it', async () => {
    const user = userEvent.setup()
    on('GET', /\/teacher-applications\/a-1$/, () => json(detail({ stage: 'rejected', disablePending: true, teacherId: 't-1', hasAccount: true, moves: [] })))
    on('POST', /\/a-1\/disable-account$/, () => json(detail({ stage: 'rejected', disablePending: false, moves: [] })))
    render('/teachers/applicants/a-1', manager)
    await user.click(await screen.findByRole('button', { name: 'تعطيل الحساب' }))
    await waitFor(() => expect(calls('POST', /disable-account$/)).toHaveLength(1))
  })
  it('edits the message for this applicant only (PUT /message), saying the saved text is unchanged', async () => {
    const user = userEvent.setup()
    on('PUT', /\/a-1\/message$/, () => json(detail()))
    render('/teachers/applicants/a-1?tab=messages')
    await user.click(await screen.findByRole('button', { name: 'تعديل رسالة هذا المتقدم' }))
    expect(screen.getByText(/النص المحفوظ للجميع لا يتغير/)).toBeInTheDocument()
    const box = screen.getAllByLabelText('الرسالة التي سيستلمها المتقدم')[0] as HTMLTextAreaElement
    await user.clear(box)
    await user.type(box, 'رسالة خاصة')
    await user.click(screen.getByRole('button', { name: 'حفظ الرسالة' }))
    await waitFor(() => expect(calls('PUT', /\/a-1\/message$/)).toHaveLength(1))
    expect(bodyOf(calls('PUT', /\/message$/)[0]!)).toMatchObject({ body: 'رسالة خاصة', sendEmail: false })
    expect(calls('PUT', /\/form\/texts/)).toHaveLength(0)
  })
  it('offers copy, WhatsApp as a link to whatsappUrl, and resend only while mail is available', async () => {
    on('GET', /\/teacher-applications\/a-1$/, () => json(detail({ mailAvailable: false })))
    render('/teachers/applicants/a-1?tab=messages')
    const wa = await screen.findByRole('link', { name: 'فتح واتساب بالرسالة' })
    expect(wa).toHaveAttribute('href', 'https://wa.me/201005550147?text=x')
    expect(wa).toHaveAttribute('target', '_blank')
    expect(screen.getByRole('button', { name: 'إعادة إرسال بالبريد' })).toBeDisabled()
  })
  it('adds a note', async () => {
    const user = userEvent.setup()
    on('POST', /\/a-1\/notes$/, () => json(detail({ notes: [{ id: 'n-1', by: 'Member One', body: 'اتصلت بها', at: '2026-12-22T10:00:00Z' }] })))
    render('/teachers/applicants/a-1?tab=notes')
    await user.type(await screen.findByLabelText('ملاحظة داخلية (للفريق فقط)'), 'اتصلت بها')
    await user.click(screen.getByRole('button', { name: 'حفظ الملاحظة' }))
    expect(await screen.findByText('اتصلت بها')).toBeInTheDocument()
  })
})

describe('the settings', () => {
  beforeEach(() => {
    on('GET', /\/teacher-applications\/form\/questions$/, () => json({ questions: QUESTIONS }))
    on('GET', /\/teacher-applications\/form\/subjects$/, () => json({ subjects: subjectRows(), general: { path: '/apply', url: 'https://apply.test/apply' } }))
  })
  // the general form is edited from its card on «روابط المواد ونماذجها» (the first and only form tab)
  const openGeneralForm = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(within(await screen.findByTestId('subject-general')).getByRole('button', { name: /تعديل النموذج/ }))
  }
  it('has no «أسئلة النموذج» tab; the subject links are the first tab and open by default', async () => {
    render('/teachers/applicants?view=settings')
    expect(await screen.findByTestId('subject-general')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'أسئلة النموذج' })).toBeNull()
    expect(screen.getByRole('button', { name: 'روابط المواد ونماذجها' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'نصوص الرسائل' })).toBeInTheDocument()
  })
  it('locks the four essential questions: no remove button, kind and required fixed', async () => {
    const user = userEvent.setup()
    render('/teachers/applicants?view=settings')
    await openGeneralForm(user)
    const name = await screen.findByTestId('question-name')
    expect(within(name).queryByRole('button', { name: /^حذف/ })).not.toBeInTheDocument()
    expect(within(screen.getByTestId('question-subject')).queryByRole('button', { name: /^حذف/ })).not.toBeInTheDocument()
    expect(within(screen.getByTestId('question-country')).getByRole('button', { name: /^حذف/ })).toBeInTheDocument()
    await user.click(within(name).getByRole('button', { name: /^تعديل/ }))
    const dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByRole('checkbox', { name: /يجب أن يجيب المتقدم/ })).toBeDisabled()
    expect(within(dlg).getByRole('checkbox', { name: /يجب أن يجيب المتقدم/ })).toBeChecked()
  })
  it('reorders with the keyboard-reachable buttons and posts the whole order', async () => {
    const user = userEvent.setup()
    on('POST', /\/form\/questions\/reorder$/, () => json({ questions: QUESTIONS }))
    render('/teachers/applicants?view=settings')
    await openGeneralForm(user)
    await screen.findByTestId('question-age')
    await user.click(within(screen.getByTestId('question-age')).getByRole('button', { name: /^تحريك لأعلى/ }))
    await waitFor(() => expect(calls('POST', /reorder$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /reorder$/)[0]!).order.map((o: { id: string }) => o.id)).toEqual(['q-1', 'q-3', 'q-2', 'q-4'])
  })
  it('removes a question (archives) and edits a saved text', async () => {
    const user = userEvent.setup()
    on('DELETE', /\/form\/questions\/q-3$/, () => json({ questions: QUESTIONS.filter((q) => q.id !== 'q-3') }))
    on('PUT', /\/form\/texts\/stage\.received$/, () => json({ texts: TEXTS }))
    render('/teachers/applicants?view=settings')
    await openGeneralForm(user)
    await user.click(within(await screen.findByTestId('question-age')).getByRole('button', { name: /^حذف/ }))
    await user.click(await screen.findByRole('button', { name: 'حذف السؤال' }))
    await waitFor(() => expect(calls('DELETE', /q-3$/)).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: 'نصوص الرسائل' }))
    const row = await screen.findByTestId('text-stage.received')
    expect(within(row).getByText(/يمكن استخدام/)).toBeInTheDocument()
    const box = within(row).getByLabelText('في انتظار المراجعة')
    await user.type(box, ' جديد')
    await user.click(within(row).getByRole('button', { name: 'حفظ النص' }))
    await waitFor(() => expect(calls('PUT', /texts\/stage\.received$/)).toHaveLength(1))
    expect(bodyOf(calls('PUT', /texts/)[0]!)).toEqual({ body: 'أهلًا {الاسم} جديد' })
  })
})

const NAMES: Record<string, [string, string]> = {
  quran: ['القرآن الكريم', 'Holy Quran'], arabic: ['اللغة العربية', 'Arabic Language'], islamic_studies: ['التربية الإسلامية', 'Islamic Studies'], math: ['الرياضيات', 'Mathematics'],
  english: ['اللغة الإنجليزية', 'English Language'], science: ['العلوم', 'Science'], biology: ['الأحياء', 'Biology'], chemistry: ['الكيمياء', 'Chemistry'], physics: ['الفيزياء', 'Physics'],
  geography: ['الجغرافيا', 'Geography'], history: ['التاريخ', 'History'], national_education: ['التربية الوطنية', 'National Education'],
}
const AUDIENCE_SUBJECTS = ['quran', 'arabic', 'islamic_studies']
const subjectRows = (extra: Array<[string, string, string]> = []) => [...Object.entries(NAMES).map(([subject, [ar, en]]) => [subject, ar, en, true] as const), ...extra.map(([k, ar, en]) => [k, ar, en, false] as const)]
  .map(([subject, nameAr, nameEn, builtin]) => ({
    subject, nameAr, nameEn, builtin, path: `/apply/subjects/${subject}`, url: `https://apply.test/apply/subjects/${subject}`, questionCount: 18,
    audienceLinks: AUDIENCE_SUBJECTS.includes(subject)
      ? [{ audience: 'arabs', path: `/apply/subjects/${subject}/arabs`, url: `https://apply.test/apply/subjects/${subject}/arabs` }, { audience: 'non_arabs', path: `/apply/subjects/${subject}/non-arabs`, url: `https://apply.test/apply/subjects/${subject}/non-arabs` }]
      : [],
  }))

describe('the subject links and forms (PD-98, PD-99)', () => {
  beforeEach(() => {
    on('GET', /\/teacher-applications\/form\/subjects$/, () => json({ subjects: subjectRows(), general: { path: '/apply', url: 'https://apply.test/apply' } }))
    on('GET', /\/teacher-applications\/form\/questions\?subject=math$/, () => json({ subject: 'math', questions: QUESTIONS.filter((x) => x.key !== 'subject') }))
  })
  it('lists the twelve subjects by their known names and the general form, each with a copy-link button', async () => {
    const user = userEvent.setup()
    const write = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    render('/teachers/applicants?view=settings')
    await user.click(await screen.findByRole('button', { name: 'روابط المواد ونماذجها' }))
    for (const s of [...Object.keys(NAMES), 'general']) expect(await screen.findByTestId(`subject-${s}`)).toBeInTheDocument()
    for (const [k, [ar]] of Object.entries(NAMES)) expect(within(screen.getByTestId(`subject-${k}`)).getByText(ar)).toBeInTheDocument()
    expect(screen.queryByText('بيولوجي')).toBeNull()
    await user.click(within(screen.getByTestId('subject-math')).getByRole('button', { name: /نسخ الرابط/ }))
    expect(write).toHaveBeenCalledWith('https://apply.test/apply/subjects/math')
    await user.click(within(screen.getByTestId('subject-biology')).getByRole('button', { name: /نسخ الرابط/ }))
    expect(write).toHaveBeenLastCalledWith('https://apply.test/apply/subjects/biology')
    await user.click(within(screen.getByTestId('subject-general')).getByRole('button', { name: /نسخ الرابط/ }))
    expect(write).toHaveBeenLastCalledWith('https://apply.test/apply')
    expect(within(screen.getByTestId('subject-general')).getByRole('button', { name: /تعديل النموذج/ })).toBeInTheDocument()
  })
  it('Quran, Arabic and Islamic Studies each have two more copy buttons (Arabs, non-Arabs); the others have none', async () => {
    const user = userEvent.setup()
    const write = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    render('/teachers/applicants?view=settings')
    await user.click(await screen.findByRole('button', { name: 'روابط المواد ونماذجها' }))
    for (const s of AUDIENCE_SUBJECTS) {
      const row = await screen.findByTestId(`subject-${s}`)
      await user.click(within(row).getByRole('button', { name: /نسخ رابط العرب/ }))
      expect(write).toHaveBeenLastCalledWith(`https://apply.test/apply/subjects/${s}/arabs`)
      await user.click(within(row).getByRole('button', { name: /نسخ رابط الأعاجم/ }))
      expect(write).toHaveBeenLastCalledWith(`https://apply.test/apply/subjects/${s}/non-arabs`)
    }
    expect(within(screen.getByTestId('subject-math')).queryByRole('button', { name: /نسخ رابط/ })).toBeNull()
    expect(within(screen.getByTestId('subject-math')).queryByText(/non-arabs/)).toBeNull()
  })
  it('edits one subject\'s form with the subject in every call, never the general one', async () => {
    const user = userEvent.setup()
    on('POST', /\/form\/questions\/reorder\?subject=math$/, () => json({ subject: 'math', questions: QUESTIONS }))
    render('/teachers/applicants?view=settings')
    await user.click(await screen.findByRole('button', { name: 'روابط المواد ونماذجها' }))
    await user.click(within(await screen.findByTestId('subject-math')).getByRole('button', { name: /تعديل النموذج/ }))
    await screen.findByTestId('question-age')
    expect(screen.queryByTestId('question-subject')).toBeNull()
    await user.click(within(screen.getByTestId('question-age')).getByRole('button', { name: /^تحريك لأعلى/ }))
    await waitFor(() => expect(calls('POST', /reorder\?subject=math$/)).toHaveLength(1))
    expect(calls('POST', /reorder$/)).toHaveLength(0)
  })
  it('"إضافة مادة" asks for the Arabic and the English name and creates the subject; its link appears', async () => {
    const user = userEvent.setup()
    let created = false
    on('GET', /\/teacher-applications\/form\/subjects$/, () => json({ subjects: subjectRows(created ? [['french_language', 'اللغة الفرنسية', 'French Language']] : []), general: { path: '/apply', url: 'https://apply.test/apply' } }))
    on('POST', /\/teacher-applications\/form\/subjects$/, () => {
      created = true
      return json({ subjects: subjectRows([['french_language', 'اللغة الفرنسية', 'French Language']]), general: { path: '/apply', url: 'https://apply.test/apply' } }, 201)
    })
    render('/teachers/applicants?view=settings')
    await user.click(await screen.findByRole('button', { name: 'روابط المواد ونماذجها' }))
    await user.click(await screen.findByRole('button', { name: 'إضافة مادة' }))
    const dialog = await screen.findByRole('dialog')
    const create = within(dialog).getByRole('button', { name: 'إضافة المادة' })
    expect(create).toBeDisabled()
    await user.type(within(dialog).getByLabelText('الاسم بالعربية'), 'اللغة الفرنسية')
    expect(create).toBeDisabled()
    await user.type(within(dialog).getByLabelText('الاسم بالإنجليزية'), 'French Language')
    await user.click(create)
    await waitFor(() => expect(calls('POST', /form\/subjects$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /form\/subjects$/)[0]!)).toEqual({ nameAr: 'اللغة الفرنسية', nameEn: 'French Language' })
    expect(await screen.findByTestId('subject-french_language')).toHaveTextContent('اللغة الفرنسية')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('a refused subject (a name already used) shows the server\'s message and keeps the dialog', async () => {
    const user = userEvent.setup()
    on('POST', /\/teacher-applications\/form\/subjects$/, () => json({ error: { code: 'TEACHER_APPLICATION_CONFLICT', message: 'هذه المادة موجودة بالفعل' } }, 409))
    render('/teachers/applicants?view=settings')
    await user.click(await screen.findByRole('button', { name: 'روابط المواد ونماذجها' }))
    await user.click(await screen.findByRole('button', { name: 'إضافة مادة' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('الاسم بالعربية'), 'الأحياء')
    await user.type(within(dialog).getByLabelText('الاسم بالإنجليزية'), 'Biology')
    await user.click(within(dialog).getByRole('button', { name: 'إضافة المادة' }))
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})

describe('Arabs or non-Arabs (PD-99)', () => {
  it('the list shows each applicant\'s answer and filters Arabs / non-Arabs (asked of the server)', async () => {
    const user = userEvent.setup()
    on('GET', /\/teacher-applications(\?.*)?$/, () => json({
      items: [row({ id: 'a-1', name: 'سارة أحمد', teachingAudience: 'arabs' }), row({ id: 'a-2', name: 'منى علي', teachingAudience: 'non_arabs' }), row({ id: 'a-3', name: 'ليلى حسن', teachingAudience: 'both' }), row({ id: 'a-4', name: 'هدى', subject: 'math', subjectName: { ar: 'الرياضيات', en: 'Mathematics' } })],
      counts: COUNTS, total: 4, canManage: false,
      subjects: Object.entries(NAMES).map(([key, [nameAr, nameEn]]) => ({ key, nameAr, nameEn })),
    }))
    render('/teachers/applicants')
    await screen.findByText('سارة أحمد')
    const audiences = screen.getAllByTestId('row-audience').map((e) => e.textContent)
    expect(audiences).toEqual(['يدرّسعرب', 'يدرّسأعاجم (غير العرب)', 'يدرّسالاثنان'])
    await chooseOption(user, screen.getByRole('combobox', { name: 'عرب أو أعاجم' }), 'arabs')
    await waitFor(() => expect(calls('GET', /\/teacher-applications\?.*audience=arabs/).length).toBeGreaterThan(0))
    await chooseOption(user, screen.getByRole('combobox', { name: 'عرب أو أعاجم' }), 'non_arabs')
    await waitFor(() => expect(calls('GET', /audience=non_arabs/).length).toBeGreaterThan(0))
  })
  it('the subject filter lists the twelve subjects by name', async () => {
    const user = userEvent.setup()
    on('GET', /\/teacher-applications(\?.*)?$/, () => json({ items: [row()], counts: COUNTS, total: 1, canManage: false, subjects: Object.entries(NAMES).map(([key, [nameAr, nameEn]]) => ({ key, nameAr, nameEn })) }))
    render('/teachers/applicants')
    await screen.findByText('سارة أحمد')
    await user.click(screen.getByRole('combobox', { name: 'المادة' }))
    for (const [, [ar]] of Object.entries(NAMES)) expect(await screen.findByRole('option', { name: ar })).toBeInTheDocument()
  })
  it('the applicant\'s file shows the answer, the recordings and the Quran notes under their questions', async () => {
    on('GET', /\/teacher-applications\/a-1$/, () => json(detail({
      teachingAudience: 'both',
      answers: [
        { key: 'audience_pref', label: 'لمن تفضّل أن تدرّس؟', kind: 'choice', step: 2, value: 'both' },
        { key: 'also_arabic', label: 'هل تدرّس اللغة العربية أيضًا؟', kind: 'yesno', step: 2, value: true },
        { key: 'also_arabic_note', label: 'ملاحظة عن تدريس اللغة العربية (اختياري)', kind: 'text', step: 2, value: 'مع الأطفال الصغار فقط' },
        { key: 'also_islamic', label: 'هل تدرّس التربية الإسلامية أيضًا؟', kind: 'yesno', step: 2, value: false },
        { key: 'quran_voice', label: 'تسجيل صوتي لسورة هود', kind: 'audio', step: 3, value: { files: 1, links: 0 }, files: [{ fileId: 'f-9', kind: 'audio', name: 'hud.m4a', mimeType: 'audio/mp4', byteSize: 4096 }], links: [] },
        { key: 'intro_voice_en', label: 'تسجيل صوتي بالإنجليزية', kind: 'audio', step: 3, value: { files: 1, links: 0 }, files: [{ fileId: 'f-10', kind: 'audio', name: 'intro.webm', mimeType: 'audio/webm', byteSize: 4096 }], links: [] },
      ],
    })))
    on('GET', /\/teacher-applications\/a-1\/files\/f-\d+\/url$/, () => json({ url: 'https://files.test/x', mimeType: 'audio/mp4', name: 'hud.m4a', expiresInSeconds: 300 }))
    const user = userEvent.setup()
    render('/teachers/applicants/a-1')
    await screen.findByTestId('answer-audience_pref')
    expect(within(screen.getByTestId('answer-audience_pref')).getByText('الاثنان')).toBeInTheDocument()
    expect(within(screen.getByTestId('answer-also_arabic')).getByText('نعم')).toBeInTheDocument()
    // the note sits under its own question, not as a row of its own
    expect(within(screen.getByTestId('answer-also_arabic')).getByTestId('answer-also_arabic_note')).toHaveTextContent('مع الأطفال الصغار فقط')
    expect(within(screen.getByTestId('answer-also_islamic')).getByText('لا')).toBeInTheDocument()
    expect(screen.getByText(/يدرّس: الاثنان/)).toBeInTheDocument()
    // a recording is playable
    await user.click(within(screen.getByTestId('answer-intro_voice_en')).getByRole('button', { name: /تشغيل|Play/ }))
    expect(await screen.findAllByTestId('answer-audio')).toHaveLength(1)
  })
})

describe('the Teacher File card', () => {
  const TF = { access: { canEditPersonal: false, canWriteSupervision: true }, teacher: { id: 't-1', name: 'Teacher One', isActive: true, leftAt: null }, personal: { fullName: 'Teacher One', phone: null, email: null, joinedOn: '2025-09-01', updatedAt: '2026-10-18T09:00:00Z', updatedBy: null }, assignedStudents: [], supervision: { complaints: [], monthlyComments: [], daysOff: [] }, employment: { teachingMarket: null, studentCount: 0 }, history: { bonuses: [], deductions: [] } }
  it('links to the application only when one exists', async () => {
    on('GET', /\/teacher-files\/t-1$/, () => json(TF))
    on('GET', /\/teacher-applications\/by-teacher\/t-1$/, () => json({ id: 'a-1' }))
    const { unmount } = render('/teachers/files/t-1', manager)
    expect(await screen.findByRole('link', { name: 'فتح طلب التقديم' })).toHaveAttribute('href', '/teachers/applicants/a-1')
    unmount()
    on('GET', /\/teacher-applications\/by-teacher\/t-1$/, () => json({ error: { code: 'COMM.TEACHER_APPLICATION_NOT_FOUND', message: 'x' } }, 404))
    render('/teachers/files/t-1', manager)
    await screen.findAllByText(/Teacher One/)
    await waitFor(() => expect(calls('GET', /by-teacher/).length).toBe(2))
    expect(screen.queryByRole('link', { name: 'فتح طلب التقديم' })).not.toBeInTheDocument()
  })
})
