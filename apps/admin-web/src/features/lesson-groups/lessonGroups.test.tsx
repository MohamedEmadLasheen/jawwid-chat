import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { chooseOption } from '@/test/select'
import { navAreas, visibleAreas } from '@/core/permissions/capabilities'
import type { GroupDetail, GroupMember } from './api'
import { groupsApi } from './api'
import { GroupBody, GroupPage } from './GroupPage'
import { hasSingleStudentAlert, priceMark } from './model'

/** PD-94: the group page's rules, through the real components with `fetch` answered at the network boundary. Synthetic people only. */

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const member = (n: number, over: Partial<GroupMember> = {}): GroupMember => ({ learnerId: `k-${n}`, name: `طالب ${n}`, priceMinor: 20000, priceKind: 'normal' as const, renewalOn: '2026-11-05', lessonsLeft: 6, ...over })
const GROUP: GroupDetail = {
  id: 'grp-1', kind: 'monthly', name: 'فقه', subject: 'فقه', teacher: { id: 't-1', name: 'معلم' }, supervisor: { id: 's-1', name: 'مشرف' },
  studentCount: 3, maxStudents: 8, priceMinor: 20000, currency: 'EGP', startsOn: null, endsOn: null, lessonsTotal: null, trialMode: 'none',
  slots: [{ weekday: 6, startMinute: 1020, durationMinutes: 60 }], alerts: [],
  members: [member(1), member(2, { priceMinor: 0, priceKind: 'grant' }), member(3, { priceMinor: 15000, priceKind: 'offer' })],
}

let routes: Array<[string, RegExp, () => Response]>
let fetchMock: ReturnType<typeof vi.fn>
const on = (method: string, pattern: RegExp, handler: () => Response) => routes.unshift([method, pattern, handler])
const calls = (method: string, pattern: RegExp) => fetchMock.mock.calls.filter(([u, i]) => pattern.test(String(u)) && ((i as RequestInit | undefined)?.method ?? 'GET') === method)

beforeEach(() => {
  routes = []
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const method = (init.method ?? 'GET').toUpperCase()
    for (const [m, p, h] of routes) if (m === method && p.test(String(input))) return h()
    return json({ error: { code: 'unrouted', message: String(input) } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'a', refreshToken: 'r' })
  on('GET', /\/lesson-groups(\?|$)/, () => json({ groups: [] }))
  on('GET', /\/learners\?/, () => json({ students: [{ id: 'k-9', name: 'طالب جديد', family: { displayName: 'أسرة' } }], filters: { supervisors: [] } }))
  on('GET', /\/teachers\/candidates$/, () => json({ teachers: [] }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const staff = makeStaff({ role: 'admin' })
const show = (g: GroupDetail) => renderWithProviders(<GroupBody group={g} />, { staff, locale: 'ar', route: '/lesson-groups/grp-1' })

describe('the group page', () => {
  it('marks a grant "منحة" and an offer "عرض", and a full price with nothing', async () => {
    show(GROUP)
    const rows = await screen.findAllByRole('row')
    const row = (name: string) => rows.find((r) => within(r).queryByText(name))!
    expect(within(row('طالب 2')).getByText('منحة')).toBeInTheDocument()
    expect(within(row('طالب 3')).getByText('عرض')).toBeInTheDocument()
    expect(within(row('طالب 1')).queryByText('منحة')).toBeNull()
    expect(within(row('طالب 1')).queryByText('عرض')).toBeNull()
    // Monthly: each student's own renewal date and lessons left are columns.
    expect(screen.getByRole('columnheader', { name: 'يجدد في' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'الحصص المتبقية' })).toBeInTheDocument()
  })

  it('priceMark: zero is a grant and a cut is an offer even when the server left the kind unmarked', () => {
    expect(priceMark({ priceKind: 'normal', priceMinor: 0 }, 20000)).toBe('grant')
    expect(priceMark({ priceKind: 'normal', priceMinor: 100 }, 20000)).toBe('offer')
    expect(priceMark({ priceKind: 'normal', priceMinor: 20000 }, 20000)).toBeNull()
  })

  it('shows the late-join calculation BEFORE the student is added; confirm adds only after it', async () => {
    on('GET', /\/join-preview\?/, () => json({ lessonsLeft: 3, pricePerLessonMinor: 2500, amountDueMinor: 7500 }))
    on('POST', /\/members$/, () => json({ ...GROUP }))
    show(GROUP)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'إضافة طالب' }))
    const dlg = await screen.findByRole('dialog')
    const confirm = within(dlg).getByRole('button', { name: 'تأكيد وإضافة' })
    expect(confirm).toBeDisabled()
    await chooseOption(user, within(dlg).getByRole('combobox', { name: 'الطالب' }), 'k-9')
    const preview = await within(dlg).findByTestId('lg-join-preview')
    expect(await within(preview).findByText('سعر الحصة')).toBeInTheDocument()
    expect(preview).toHaveTextContent(/75/)
    expect(calls('POST', /\/members$/)).toHaveLength(0)
    await waitFor(() => expect(confirm).toBeEnabled())
    await user.click(confirm)
    await waitFor(() => expect(calls('POST', /\/members$/)).toHaveLength(1))
    expect(calls('GET', /\/join-preview\?/).length).toBeGreaterThan(0)
  })

  it('removing a student who still has paid lessons warns with their count before anything is sent', async () => {
    on('DELETE', /\/members\//, () => json(GROUP))
    show(GROUP)
    const user = userEvent.setup()
    await user.click((await screen.findAllByRole('button', { name: 'إزالة' }))[0]!)
    expect(await screen.findByText(/لسه للطالب 6 حصة مدفوعة/)).toBeInTheDocument()
    expect(calls('DELETE', /\/members\//)).toHaveLength(0)
  })

  it('a student with no lessons left (or below zero) is marked "محتاج تجديد"; one with lessons is not', async () => {
    show({ ...GROUP, members: [member(1, { lessonsLeft: -1 }), member(2, { lessonsLeft: 4 })] })
    expect(await screen.findAllByText('محتاج تجديد')).toHaveLength(1)
  })

  it('editing a group can change its weekly times: the new times go to the times route, the teacher is not re-sent when unchanged', async () => {
    on('PATCH', /\/lesson-groups\/grp-1$/, () => json(GROUP))
    on('PUT', /\/lesson-groups\/grp-1\/slots$/, () => json(GROUP))
    show(GROUP)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'تعديل' }))
    const minutes = await screen.findByRole('spinbutton', { name: 'الدقائق' })
    await user.clear(minutes)
    await user.type(minutes, '90')
    await user.click(screen.getByRole('button', { name: 'حفظ' }))
    await waitFor(() => expect(calls('PUT', /\/slots$/)).toHaveLength(1))
    expect(JSON.parse(String((calls('PUT', /\/slots$/)[0]![1] as RequestInit).body))).toEqual({ slots: [{ weekday: 6, startMinute: 1020, durationMinutes: 90 }] })
    expect(JSON.parse(String((calls('PATCH', /\/lesson-groups\/grp-1$/)[0]![1] as RequestInit).body))).not.toHaveProperty('teacherId')
  })

  it('the student and supervisor pickers never ask for more than 100 per page (the server answers 400 above that) and read every page', async () => {
    const page = (ids: number[]) => json({ students: ids.map((n) => ({ id: `k-${n}`, name: `طالب ${n}`, family: { displayName: 'أسرة' } })), filters: { supervisors: [{ id: 's-1', name: 'مشرف' }] }, total: 4 })
    on('GET', /\/learners\?.*page=2/, () => page([101, 102]))
    on('GET', /\/learners\?.*page=1/, () => page([1, 2]))
    const all = await groupsApi.learners()
    expect(all.students.map((s) => s.id)).toEqual(['k-1', 'k-2', 'k-101', 'k-102'])
    for (const [u] of fetchMock.mock.calls) expect(Number(new URL(String(u), 'http://x').searchParams.get('limit'))).toBeLessThanOrEqual(100)
    expect(all.filters.supervisors).toHaveLength(1)
  })

  it('"طلب دفع" asks for a number of lessons first (a renewal at 0 left starts at a full month) and sends it', async () => {
    on('GET', /\/join-preview/, () => json({ lessonsLeft: 0, lessonsInFull: 4, pricePerLessonMinor: 12500, amountDueMinor: 0 }))
    on('POST', /\/payment-requests$/, () => json({ request: { id: 'r-1' } }, 201))
    show(GROUP)
    const user = userEvent.setup()
    await user.click((await screen.findAllByRole('button', { name: 'طلب دفع' }))[0]!)
    const dlg = await screen.findByRole('dialog')
    const count = await within(dlg).findByRole('spinbutton', { name: 'عدد الحصص' })
    await waitFor(() => expect(count).toHaveValue(4))
    expect(calls('POST', /\/payment-requests$/)).toHaveLength(0)
    await user.click(within(dlg).getByRole('button', { name: 'طلب دفع' }))
    await waitFor(() => expect(calls('POST', /\/payment-requests$/)).toHaveLength(1))
    expect(JSON.parse(String((calls('POST', /\/payment-requests$/)[0]![1] as RequestInit).body))).toEqual({ learnerId: 'k-1', lessons: 4 })
  })

  it('a viewer refused the group but allowed to read its teacher rate (the Teachers manager) gets the rate panel alone', async () => {
    on('GET', /\/lesson-groups\/grp-1$/, () => json({ error: { code: 'COMM.FORBIDDEN', message: 'no' } }, 403))
    on('GET', /\/teacher-rate$/, () => json({ hourlyRate: 60, currency: 'EGP', effectiveFrom: '2026-11-01' }))
    renderWithProviders(<Routes><Route path="/lesson-groups/:id" element={<GroupPage />} /></Routes>, { staff, locale: 'ar', route: '/lesson-groups/grp-1' })
    expect(await screen.findByTestId('lg-rate-panel')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'إضافة طالب' })).toBeNull()
  })

  it('moving to private lessons asks for the new private lesson price first and sends it with the move', async () => {
    on('POST', /\/moves\/preview$/, () => json({ remainingLessons: 4, remainingValueMinor: 50000, totalLessons: 4, extraToPayMinor: 0, currency: 'EGP' }))
    show(GROUP)
    const user = userEvent.setup()
    await user.click((await screen.findAllByRole('button', { name: 'نقل' }))[0]!)
    const dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByRole('button', { name: 'عرض الحساب' })).toBeDisabled()
    await user.type(within(dlg).getByLabelText('سعر الحصة الخاصة الجديدة'), '150')
    await user.click(within(dlg).getByRole('button', { name: 'عرض الحساب' }))
    await waitFor(() => expect(calls('POST', /\/moves\/preview$/)).toHaveLength(1))
    expect(JSON.parse(String((calls('POST', /\/moves\/preview$/)[0]![1] as RequestInit).body)).to).toEqual({ type: 'private', pricePerLessonMinor: 15000 })
  })

  it('alerts the supervisor when one student is left, with choices and nothing moved by itself', async () => {
    const alone = { ...GROUP, studentCount: 1, members: [member(1)], alerts: [{ kind: 'single_student' }] }
    on('POST', /\/moves/, () => json({ ok: true }))
    show(alone)
    const alert = await screen.findByTestId('lg-single-alert')
    expect(within(alert).getByText('بقي طالب واحد فقط في هذا الجروب.')).toBeInTheDocument()
    expect(within(alert).getByRole('button', { name: 'إضافة طلاب' })).toBeInTheDocument()
    expect(within(alert).getByRole('button', { name: 'نقل الطالب' })).toBeInTheDocument()
    expect(calls('POST', /\/moves/)).toHaveLength(0)
  })

  it('no alert with several students; the rule also reads the count when the server sends no alert', () => {
    expect(hasSingleStudentAlert(GROUP)).toBe(false)
    expect(hasSingleStudentAlert({ ...GROUP, members: [member(1)], alerts: [] })).toBe(true)
    expect(hasSingleStudentAlert({ ...GROUP, members: [member(1)], alerts: [], closed: true })).toBe(false)
  })

  it('the move shows the calculation first; confirm stays off until it has been read', async () => {
    on('GET', /\/lesson-groups(\?|$)/, () => json({ groups: [] }))
    on('POST', /\/moves\/preview$/, () => json({ remainingLessons: 4, remainingValueMinor: 10000, pricePerLessonMinor: 2500, totalLessons: 5, leftoverValueMinor: 500, extraToPayMinor: 2500, canConfirm: true }))
    on('POST', /\/moves$/, () => json({ ok: true }))
    show(GROUP)
    const user = userEvent.setup()
    const row = (await screen.findAllByRole('row')).find((r) => within(r).queryByText('طالب 1'))!
    await user.click(within(row).getByRole('button', { name: 'نقل' }))
    const dlg = await screen.findByRole('dialog')
    const confirm = within(dlg).getByRole('button', { name: 'تأكيد النقل' })
    expect(confirm).toBeDisabled()
    await user.type(within(dlg).getByLabelText('سعر الحصة الخاصة الجديدة'), '25')
    await user.click(within(dlg).getByRole('button', { name: 'عرض الحساب' }))
    const calc = await within(dlg).findByLabelText('الحساب')
    expect(calc).toHaveTextContent('الفرق المطلوب دفعه')
    expect(calc).toHaveTextContent('قيمة متبقية')
    expect(calc).not.toHaveTextContent('ليس رقمًا')
    expect(calls('POST', /\/moves$/)).toHaveLength(0)
    await waitFor(() => expect(confirm).toBeEnabled())
    await user.click(confirm)
    await waitFor(() => expect(calls('POST', /\/moves$/)).toHaveLength(1))
  })
})

describe('the teacher rate panel', () => {
  it('is absent when the server refuses (Operations, Sales): no panel, no pay words', async () => {
    on('GET', /\/teacher-rate$/, () => json({ error: { code: 'COMM.FORBIDDEN', message: 'no' } }, 403))
    show(GROUP)
    await screen.findByRole('table')
    await waitFor(() => expect(calls('GET', /\/teacher-rate$/)).toHaveLength(1))
    expect(screen.queryByTestId('lg-rate-panel')).toBeNull()
    expect(screen.queryByText(/أجر المعلم بالساعة/)).toBeNull()
  })
  it('is shown when the server answers (the Teachers manager, the super admin)', async () => {
    on('GET', /\/teacher-rate$/, () => json({ hourlyRate: 60, currency: 'EGP', effectiveFrom: '2026-11-01' }))
    show(GROUP)
    expect(await screen.findByTestId('lg-rate-panel')).toBeInTheDocument()
  })
})

describe('a course with several subjects and several supervisors', () => {
  const COURSE: GroupDetail = {
    ...GROUP,
    subjects: [
      { id: null, subject: 'فقه', teacher: { id: 't-1', name: 'معلم الفقه' }, primary: true, slots: [{ weekday: 6, startMinute: 1020, durationMinutes: 60 }] },
      { id: 'sub-2', subject: 'عقيدة', teacher: { id: 't-2', name: 'معلم العقيدة' }, primary: false, slots: [{ weekday: 2, startMinute: 1080, durationMinutes: 45 }] },
    ],
    supervisors: [
      { staffId: 's-1', name: 'مشرفة المواعيد', responsibility: 'المواعيد والدفع', primary: true },
      { staffId: 's-2', name: 'مشرفة المتابعة', responsibility: 'متابعة الطلاب', primary: false },
    ],
  }

  it('the page lists each subject with its teacher and times, and each supervisor with what they are responsible for', async () => {
    show(COURSE)
    const subjects = await screen.findAllByTestId('lg-subject')
    expect(subjects).toHaveLength(2)
    expect(subjects[1]).toHaveTextContent('عقيدة')
    expect(subjects[1]).toHaveTextContent('معلم العقيدة')
    const sups = screen.getAllByTestId('lg-supervisor')
    expect(sups).toHaveLength(2)
    expect(sups[0]).toHaveTextContent('المواعيد والدفع')
    expect(sups[1]).toHaveTextContent('متابعة الطلاب')
  })

  it('a single-subject, single-supervisor group keeps its short form: no extra block until it is asked for', async () => {
    show(GROUP)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'تعديل' }))
    await screen.findByRole('dialog')
    expect(screen.queryByTestId('lg-extra-subject')).toBeNull()
    expect(screen.queryByTestId('lg-extra-supervisor')).toBeNull()
    expect(screen.queryByText('مسؤولية هذا المشرف (ملاحظة مكتوبة)')).toBeNull()
  })

  it('adding another subject sends it (its teacher and times) to the subjects route; the group itself is not re-sent a teacher', async () => {
    on('GET', /\/teachers\/candidates$/, () => json({ teachers: [{ id: 't-1', name: 'معلم الفقه', isActive: true }, { id: 't-2', name: 'معلم العقيدة', isActive: true }] }))
    on('PATCH', /\/lesson-groups\/grp-1$/, () => json(GROUP))
    on('POST', /\/lesson-groups\/grp-1\/subjects$/, () => json(COURSE))
    show(GROUP)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'تعديل' }))
    await user.click(await screen.findByRole('button', { name: /إضافة مادة أخرى/ }))
    const block = await screen.findByTestId('lg-extra-subject')
    await user.type(within(block).getByRole('textbox', { name: 'المادة' }), 'عقيدة')
    await chooseOption(user, within(block).getAllByRole('combobox')[0]!, 't-2')
    await user.click(screen.getByRole('button', { name: 'حفظ' }))
    await waitFor(() => expect(calls('POST', /\/subjects$/)).toHaveLength(1))
    const body = JSON.parse(String((calls('POST', /\/subjects$/)[0]![1] as RequestInit).body))
    expect(body).toMatchObject({ subject: 'عقيدة', teacherId: 't-2' })
    expect(body.slots).toHaveLength(1)
    expect(JSON.parse(String((calls('PATCH', /\/lesson-groups\/grp-1$/)[0]![1] as RequestInit).body))).not.toHaveProperty('teacherId')
  })

  it('adding a second supervisor with a note sends the whole list, the group\'s own supervisor first', async () => {
    on('GET', /\/learners\?/, () => json({ students: [], filters: { supervisors: [{ id: 's-1', name: 'مشرف' }, { id: 's-2', name: 'مشرفة المتابعة' }] } }))
    on('PATCH', /\/lesson-groups\/grp-1$/, () => json(GROUP))
    show(GROUP)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'تعديل' }))
    await user.click(await screen.findByRole('button', { name: 'إضافة مشرف آخر' }))
    const row = await screen.findByTestId('lg-extra-supervisor')
    await chooseOption(user, within(row).getByRole('combobox'), 's-2')
    await user.type(within(row).getByRole('textbox'), 'متابعة الطلاب')
    await user.click(screen.getByRole('button', { name: 'حفظ' }))
    await waitFor(() => expect(calls('PATCH', /\/lesson-groups\/grp-1$/)).toHaveLength(1))
    const body = JSON.parse(String((calls('PATCH', /\/lesson-groups\/grp-1$/)[0]![1] as RequestInit).body))
    expect(body.supervisors).toEqual([{ staffId: 's-1', responsibility: null }, { staffId: 's-2', responsibility: 'متابعة الطلاب' }])
  })

  it('the same supervisor twice is refused before anything is sent', async () => {
    on('GET', /\/learners\?/, () => json({ students: [], filters: { supervisors: [{ id: 's-1', name: 'مشرف' }] } }))
    on('PATCH', /\/lesson-groups\/grp-1$/, () => json(GROUP))
    show(GROUP)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'تعديل' }))
    await user.click(await screen.findByRole('button', { name: 'إضافة مشرف آخر' }))
    const row = await screen.findByTestId('lg-extra-supervisor')
    await chooseOption(user, within(row).getByRole('combobox'), 's-1')
    await user.click(screen.getByRole('button', { name: 'حفظ' }))
    expect(await screen.findByText('كل مشرف يظهر مرة واحدة فقط.')).toBeInTheDocument()
    expect(calls('PATCH', /\/lesson-groups\/grp-1$/)).toHaveLength(0)
  })

  it('a subject can have a fixed substitute; the form never offers the subject\'s own teacher as its substitute; saving sends only what changed', async () => {
    on('GET', /\/teachers\/candidates$/, () => json({ teachers: [{ id: 't-1', name: 'معلم الفقه', isActive: true }, { id: 't-2', name: 'معلم العقيدة', isActive: true }] }))
    on('PATCH', /\/lesson-groups\/grp-1$/, () => json(GROUP))
    show(GROUP)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'تعديل' }))
    const select = await screen.findByRole('combobox', { name: 'معلم بديل ثابت (اختياري)' })
    await user.click(select)
    expect(screen.queryByRole('option', { name: 'معلم الفقه' })).toBeNull() // t-1 is the teacher of this group's subject
    await user.keyboard('{Escape}')
    await chooseOption(user, select, 't-2')
    await user.click(screen.getByRole('button', { name: 'حفظ' }))
    await waitFor(() => expect(calls('PATCH', /\/lesson-groups\/grp-1$/)).toHaveLength(1))
    expect(JSON.parse(String((calls('PATCH', /\/lesson-groups\/grp-1$/)[0]![1] as RequestInit).body))).toMatchObject({ substituteTeacherId: 't-2' })
  })

  it('the group page names a subject\'s fixed substitute', async () => {
    show({ ...COURSE, subjects: COURSE.subjects!.map((x, i) => (i === 1 ? { ...x, substitute: { id: 't-1', name: 'معلم الفقه' } } : x)) })
    expect((await screen.findAllByTestId('lg-subject'))[1]).toHaveTextContent('البديل الثابت: معلم الفقه')
  })

  it('the rate screen has one rate for the group and one for each extra subject\'s teacher; a rate saved for them names the teacher', async () => {
    on('GET', /\/teacher-rate$/, () => json({
      groupId: 'grp-1', current: { hourlyRate: '60.00', currency: 'EGP', effectiveFrom: '2026-11-01' }, history: [], byTeacher: [],
      teachers: [{ teacherId: 't-1', name: 'معلم الفقه', subject: 'فقه', first: true }, { teacherId: 't-2', name: 'معلم العقيدة', subject: 'عقيدة', first: false }],
    }))
    on('PUT', /\/teacher-rate$/, () => json({}))
    show(COURSE)
    const panels = await screen.findAllByTestId('lg-rate-panel')
    expect(panels).toHaveLength(2)
    expect(panels[1]).toHaveTextContent('معلم العقيدة')
    const user = userEvent.setup()
    await user.type(within(panels[1]!).getByLabelText('الأجر بالساعة'), '80')
    await user.type(within(panels[1]!).getByLabelText('يسري من'), '2026-12-01')
    await user.click(within(panels[1]!).getByRole('button', { name: 'حفظ الأجر' }))
    await waitFor(() => expect(calls('PUT', /\/teacher-rate$/)).toHaveLength(1))
    expect(JSON.parse(String((calls('PUT', /\/teacher-rate$/)[0]![1] as RequestInit).body))).toMatchObject({ hourlyRate: 80, teacherId: 't-2' })
  })
})

describe('who sees the page', () => {
  it('Operations and Sales (and the super admin) are offered it; nobody else', () => {
    for (const role of ['admin', 'manager', 'super_admin'] as const) {
      expect(visibleAreas(role)).toContain('lesson-groups')
      expect(navAreas(role, { sales: true })).toContain('lesson-groups')
      expect(navAreas(role, { operations: true })).toContain('lesson-groups')
      expect(navAreas(role, { lessonManager: true, calendar: true })).not.toContain('lesson-groups')
    }
    for (const role of ['finance', 'technical', 'academic', 'specialist'] as const) expect(visibleAreas(role)).not.toContain('lesson-groups')
  })
})
