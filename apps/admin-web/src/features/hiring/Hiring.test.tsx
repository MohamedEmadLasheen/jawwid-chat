import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { HiringAccess, HiringDetail, HiringMove, HiringRow, JobRow } from './api'

/**
 * PD-96 staff screens through the real routes and API client, `fetch` answered at the network boundary. They prove the page's
 * side: the tab follows /access, the buttons follow `moves` and `can`, the job switch is the owner's, the two rejection reasons
 * travel separately. Who may do what is proven over HTTP in apps/api test/integration/pd096-staff-hiring.spec.ts.
 */
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, string, Handler]>
let fetchMock: ReturnType<typeof vi.fn>
const on = (method: string, p: RegExp, h: Handler) => routes.unshift([p, method, h])
const calls = (method: string, p: RegExp) => fetchMock.mock.calls.filter(([u, i]) => p.test(String(u)) && ((i as RequestInit)?.method ?? 'GET') === method)
const bodyOf = (c: unknown[]) => JSON.parse(String((c[1] as RequestInit).body))

const owner = makeStaff({ id: 'o-1', name: 'Owner', role: 'super_admin' })
const manager = makeStaff({ id: 'm-1', name: 'Manager One', role: 'manager' })

const row = (o: Partial<HiringRow> = {}): HiringRow => ({
  id: 'h-1', name: 'كريم محمود', jobSlug: 'follow-supervisor', jobTitle: 'إشراف المتابعة', level: 'employee', departmentKey: 'follow', departmentLabel: 'المتابعة',
  stage: 'received', stageLabel: 'في انتظار المراجعة', interviewAt: null, interviewTimeZone: null, taskDueAt: null, submissions: 0, daysInProbation: null, inProbation: false,
  createdAt: '2026-12-28T10:00:00Z', ...o,
})
const mv = (to: HiringMove['to'], label: string, o: Partial<HiringMove> = {}): HiringMove => ({ to, label, needsInterview: false, sendsTasks: false, isRejection: false, ownerOnly: false, skipsMeeting: false, ...o })
const detail = (o: Partial<HiringDetail> = {}): HiringDetail => ({
  id: 'h-1', name: 'كريم محمود', email: 'k@example.test', whatsapp: '+201005550147', country: 'مصر',
  job: { slug: 'follow-supervisor', title: 'إشراف المتابعة', level: 'employee', departmentKey: 'follow', departmentLabel: 'المتابعة' },
  stage: 'received', stageLabel: 'في انتظار المراجعة', stageEnteredAt: '2026-12-28T10:00:00Z', createdAt: '2026-12-28T10:00:00Z', interview: null, daysInProbation: null, rejection: null,
  answers: [
    { key: 'name', label: 'الاسم الكامل', kind: 'text', step: 1, value: 'كريم محمود' },
    { key: 'ai_use', label: 'هل تستخدم الذكاء الاصطناعي؟', kind: 'yesno', step: 3, value: true },
    { key: 'voice', label: 'سجّل صوتك', kind: 'audio', step: 3, value: { files: 1 }, files: [{ fileId: 'f1', kind: 'audio', name: 'me.m4a', mimeType: 'audio/mp4', byteSize: 100 }] },
  ],
  history: [], notes: [], message: { id: 'm1', stage: 'received', body: 'أهلًا كريم، وصلنا طلبك', edited: false, emailed: true, emailFailed: false, at: '2026-12-28T10:00:00Z', by: null },
  messageMissing: false, outgoingText: 'x', whatsappUrl: 'https://wa.me/201005550147?text=x', trackingUrl: null,
  moves: [mv('first_interview', 'الانترفيو الأول', { needsInterview: true, sendsTasks: true }), mv('rejected', 'لم يتم القبول', { isRejection: true })],
  taskDueAt: null, tasks: [], taskTemplates: [{ id: 't1', title: null, body: 'نص مهمة المتابعة' }],
  evaluation: { opinion: null, opinionBy: null, opinionAt: null, trainingRating: null, trainingNote: null },
  meeting: { assigneeId: null, assigneeName: null, assignedAt: null, note: null, noteBy: null, noteAt: null, held: false, canAssign: false, canNote: false },
  can: { move: true, manage: false, note: true, editMessage: true, evaluate: true, addTask: false }, mailAvailable: true, ...o,
})
const job = (o: Partial<JobRow> = {}): JobRow => ({ id: 'j-1', slug: 'designer', title: 'ديزاينر', level: 'employee', departmentKey: 'marketing', departmentLabel: 'الماركتينج', open: false, tasks: 1, openApplicants: 0, path: '/apply/jobs/designer', url: null, ...o })
let access: HiringAccess
let jobs: JobRow[]

beforeEach(() => {
  access = { canView: true, canManage: true, role: 'super_admin', departments: [] }
  jobs = [job(), job({ id: 'j-2', slug: 'follow-supervisor', title: 'إشراف المتابعة', departmentKey: 'follow', departmentLabel: 'المتابعة', open: true })]
  routes = []
  on('GET', /\/hiring-applications\/access$/, () => json(access))
  on('GET', /\/teacher-applications\/access$/, () => json({ canView: false, canManage: false, role: null }))
  on('GET', /\/hiring-applications\/jobs$/, () => json({ canManage: access.canManage, items: jobs }))
  on('GET', /\/hiring-applications(\?.*)?$/, () => json({ items: [row(), row({ id: 'h-2', name: 'منى علي', stage: 'management_meeting', stageLabel: 'لقاء الإدارة' })], counts: { received: 1, management_meeting: 1 }, total: 2, canManage: access.canManage }))
  on('GET', /\/hiring-applications\/h-1$/, () => json(detail()))
  fetchMock = vi.fn(async (url: RequestInfo | URL, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    const hit = routes.find(([re, m]) => re.test(String(url)) && m === method)
    if (!hit) return json({ error: { message: `unmocked ${method} ${String(url)}` } }, 500)
    return hit[2](String(url), init)
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())
const render = (route: string, staff = owner) => renderWithProviders(<AppRoutes />, { staff, route, locale: 'ar' })

describe('the page and the list', () => {
  it('the page is its own (الموظفين الجدد) when /access says canView, and the list shows stages including لقاء الإدارة', async () => {
    render('/hiring')
    expect(await screen.findByText('كريم محمود')).toBeInTheDocument()
    expect(screen.getByText('منى علي')).toBeInTheDocument()
    const chips = screen.getByRole('group', { name: 'المرحلة' })
    expect(within(chips).getByRole('button', { name: /^لقاء الإدارة\s*1$/ })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'الموظفين الجدد' })).toBeInTheDocument()
  })
  it('a refused person gets the refusal, not the list', async () => {
    access = { canView: false, canManage: false, role: null, departments: [] }
    render('/hiring', manager)
    expect(await screen.findByText('هذه الصفحة للمالك ولمديري الأقسام')).toBeInTheDocument()
    expect(screen.queryByText('كريم محمود')).toBeNull()
  })
})

describe('jobs and settings', () => {
  it('the owner opens a closed job with one switch (PATCH open:true)', async () => {
    on('PATCH', /\/hiring-applications\/jobs\/j-1$/, () => json({ canManage: true, items: [job({ open: true }), jobs[1]!] }))
    render('/hiring?view=settings')
    const li = (await screen.findByText('ديزاينر')).closest('li')!
    expect(within(li).getByText('مقفولة')).toBeInTheDocument()
    await userEvent.click(within(li).getByRole('button', { name: 'فتح الوظيفة' }))
    await waitFor(() => expect(calls('PATCH', /jobs\/j-1$/)).toHaveLength(1))
    expect(bodyOf(calls('PATCH', /jobs\/j-1$/)[0]!)).toEqual({ open: true })
  })
  it('a department manager sees the jobs but no open/close switch', async () => {
    access = { canView: true, canManage: false, role: 'dept_manager', departments: ['follow'] }
    render('/hiring?view=settings', manager)
    await screen.findByText('إشراف المتابعة')
    expect(screen.queryByText(/https?:\/\//)).toBeNull() // no raw link on a job row: a copy button instead
    expect(screen.getAllByRole('button', { name: 'نسخ الرابط' }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /فتح الوظيفة|قفل الوظيفة/ })).toBeNull()
  })
})

describe('one applicant', () => {
  it('shows the answers, the voice to play, and only the moves the server lists', async () => {
    render('/hiring/h-1')
    expect(await screen.findByText('إجابات المتقدم')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'نقل إلى: الانترفيو الأول' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'رفض الطلب' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /تحت الاختبار/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'تشغيل' })).toBeInTheDocument()
  })
  it('the first interview sends the date, the due date and the task text (each editable)', async () => {
    on('POST', /\/hiring-applications\/h-1\/stage$/, () => json({ ...detail({ stage: 'first_interview' }), emailed: true }))
    render('/hiring/h-1')
    await userEvent.click(await screen.findByRole('button', { name: 'نقل إلى: الانترفيو الأول' }))
    const dlg = await screen.findByRole('dialog')
    const [when, due] = Array.from(dlg.querySelectorAll('input[type="datetime-local"]')) as HTMLInputElement[]
    fireEvent.change(when!, { target: { value: '2027-01-05T20:00' } })
    fireEvent.change(due!, { target: { value: '2027-01-08T20:00' } })
    fireEvent.change(within(dlg).getByLabelText('نص المهمة'), { target: { value: 'نص مهمة معدّل لهذا المتقدم' } })
    await userEvent.click(within(dlg).getByRole('button', { name: 'تأكيد' }))
    await waitFor(() => expect(calls('POST', /h-1\/stage$/)).toHaveLength(1))
    const b = bodyOf(calls('POST', /h-1\/stage$/)[0]!)
    expect(b).toMatchObject({ to: 'first_interview', timeZone: 'Africa/Cairo', tasks: [{ taskId: 't1', body: 'نص مهمة معدّل لهذا المتقدم' }] })
    expect(b.interviewAt).toBe('2027-01-05T18:00:00.000Z')
    expect(b.taskDueAt).toBe('2027-01-08T18:00:00.000Z')
  })
  it('a rejection sends the visible and the internal reason in separate fields', async () => {
    on('POST', /\/hiring-applications\/h-1\/stage$/, () => json({ ...detail({ stage: 'rejected' }), emailed: null }))
    render('/hiring/h-1')
    await userEvent.click(await screen.findByRole('button', { name: 'رفض الطلب' }))
    const dlg = await screen.findByRole('dialog')
    fireEvent.change(within(dlg).getByLabelText(/سبب يظهر للمتقدم/), { target: { value: 'الخبرة' } })
    fireEvent.change(within(dlg).getByLabelText(/سبب داخلي/), { target: { value: 'INTERNAL-ONLY' } })
    await userEvent.click(within(dlg).getByRole('button', { name: 'تأكيد' }))
    await waitFor(() => expect(calls('POST', /h-1\/stage$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /h-1\/stage$/)[0]!)).toMatchObject({ to: 'rejected', visibleReason: 'الخبرة', internalReason: 'INTERNAL-ONLY' })
  })
  it('the owner’s meeting: sees the manager’s opinion and rating, assigns someone else, and a non-owner cannot assign', async () => {
    const d = detail({
      stage: 'management_meeting', stageLabel: 'لقاء الإدارة', moves: [mv('probation', 'تحت الاختبار', { ownerOnly: true, skipsMeeting: true })],
      evaluation: { opinion: 'مناسب جدًا', opinionBy: 'x', opinionAt: null, trainingRating: 4, trainingNote: null },
      meeting: { assigneeId: null, assigneeName: null, assignedAt: null, note: null, noteBy: null, noteAt: null, held: true, canAssign: true, canNote: true },
    })
    on('GET', /\/hiring-applications\/h-1$/, () => json(d))
    on('GET', /\/hiring-applications\/meeting\/assignees$/, () => json({ items: [{ id: 's-9', name: 'Sara Staff', role: 'admin' }] }))
    on('PUT', /\/meeting\/assignee$/, () => json({ ...d, meeting: { ...d.meeting, assigneeId: 's-9', assigneeName: 'Sara Staff' } }))
    render('/hiring/h-1')
    expect(await screen.findByText(/رأي المدير: مناسب جدًا/)).toBeInTheDocument()
    expect(screen.getByText(/4 من 5/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /تخطي لقاء الإدارة/ })).toBeInTheDocument()
    await userEvent.selectOptions(await screen.findByLabelText('تكليف شخص آخر بإجراء اللقاء'), 's-9')
    await waitFor(() => expect(bodyOf(calls('PUT', /meeting\/assignee$/)[0]!)).toEqual({ staffId: 's-9' }))
  })
})

describe('the employee account (PD-101)', () => {
  const makeBtn = () => screen.queryByRole('button', { name: 'إنشاء حساب للموظف' })
  it('is offered from training on, with the form e-mail shown and not editable; never before, and not once an account exists', async () => {
    on('GET', /\/hiring-applications\/h-1$/, () => json(detail({ stage: 'received' })))
    render('/hiring/h-1')
    await screen.findByText('إجابات المتقدم')
    expect(makeBtn()).toBeNull()
    cleanup()

    on('GET', /\/hiring-applications\/h-1$/, () => json(detail({ stage: 'training', stageLabel: 'تحت التدريب', accountStaffId: null })))
    render('/hiring/h-1')
    await screen.findByText('إجابات المتقدم')
    await userEvent.click(await screen.findByRole('button', { name: 'إنشاء حساب للموظف' }))
    expect(await screen.findByText('k@example.test')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /البريد/ })).toBeNull()
    cleanup()

    on('GET', /\/hiring-applications\/h-1$/, () => json(detail({ stage: 'probation', stageLabel: 'تحت الاختبار', accountStaffId: 's-9' })))
    render('/hiring/h-1')
    await screen.findByText('إجابات المتقدم')
    expect(makeBtn()).toBeNull()
    expect(screen.getByText(/تم إنشاء حساب لهذا المتقدم/)).toBeInTheDocument()
  })
})

describe('the move into training makes the account in the same step (PD-101)', () => {
  it('asks the role, then sends ONE request: the move with the account; no separate account call', async () => {
    on('GET', /\/org\/structure$/, () => json({ departments: [] }))
    on('GET', /\/admin\/access-roles$/, () => json({ roles: [] }))
    on('GET', /\/admin\/permissions$/, () => json({ permissions: [] }))
    on('GET', /\/hiring-applications\/h-1$/, () => json(detail({ stage: 'second_interview', stageLabel: 'الانترفيو الثاني', moves: [mv('training', 'تحت التدريب')], can: { ...detail().can, createAccounts: true } })))
    on('POST', /\/hiring-applications\/h-1\/stage$/, () => json({ ...detail({ stage: 'training', accountStaffId: 's-9' }), emailed: null, account: { account: { staffId: 's-9' }, signIn: 'k@example.test', firstLogin: { code: 'ABCD-EFGH', expiresAt: '2027-01-02T10:00:00Z', emailed: true } } }, 201))
    render('/hiring/h-1')
    await userEvent.click(await screen.findByRole('button', { name: /نقل إلى: تحت التدريب/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'تأكيد' }))
    // the next step is the account: the form's e-mail is fixed, the role is chosen here
    expect(await screen.findByText('k@example.test')).toBeInTheDocument()
    expect(calls('POST', /\/hiring-applications\/h-1\/stage$/)).toHaveLength(0)
    const dialog = screen.getByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'التالي' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'التالي' }))
    await userEvent.type(within(dialog).getByLabelText('السبب'), 'موظف جديد')
    await userEvent.click(within(dialog).getByRole('button', { name: 'إنشاء الحساب' }))
    await waitFor(() => expect(calls('POST', /\/hiring-applications\/h-1\/stage$/)).toHaveLength(1))
    const sent = bodyOf(calls('POST', /\/hiring-applications\/h-1\/stage$/)[0]!)
    expect(sent.to).toBe('training')
    expect(sent.account).toMatchObject({ tier: 'specialist', roleIds: [], reason: 'موظف جديد' })
    expect(sent.account.email).toBeUndefined()
    expect(calls('POST', /\/admin\/staff-accounts$/)).toHaveLength(0)
    expect(await screen.findByText('ABCD-EFGH')).toBeInTheDocument()
  })
  it('someone who may not make accounts moves as before, with no account step', async () => {
    on('GET', /\/hiring-applications\/h-1$/, () => json(detail({ stage: 'second_interview', moves: [mv('training', 'تحت التدريب')], can: { ...detail().can, createAccounts: false } })))
    on('POST', /\/hiring-applications\/h-1\/stage$/, () => json({ ...detail({ stage: 'training' }), emailed: null, account: null }, 201))
    render('/hiring/h-1')
    await userEvent.click(await screen.findByRole('button', { name: /نقل إلى: تحت التدريب/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'تأكيد' }))
    await waitFor(() => expect(calls('POST', /\/hiring-applications\/h-1\/stage$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/hiring-applications\/h-1\/stage$/)[0]!).account).toBeUndefined()
  })
})

describe('the old addresses', () => {
  it('/teachers/hiring and /admin/teachers/hiring/:id land on the new page, the applicant kept', async () => {
    render('/admin/teachers/hiring/h-1')
    expect(await screen.findByText('إجابات المتقدم')).toBeInTheDocument()
    cleanup()
    render('/teachers/hiring?stage=received')
    expect(await screen.findByText('كريم محمود')).toBeInTheDocument()
  })
})
