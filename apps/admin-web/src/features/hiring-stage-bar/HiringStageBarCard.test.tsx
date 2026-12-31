import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { AudienceSettings, StageBarSettings } from './api'

/** The top-of-app bars section of Settings: the main switch, each bar and the celebration, per audience, with previews and a restore. */

const superAdmin = makeStaff({ id: 'owner_o', name: 'Owner O', role: 'super_admin' })
const manager = makeStaff({ id: 'mgr_m', name: 'Manager M', role: 'manager' })

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const audience = (): AudienceSettings => ({
  training: { enabled: true, type: 'normal', textAr: 'أنت الآن في فترة التدريب', textEn: 'You are now in your training period' },
  probation: { enabled: true, type: 'normal', textAr: 'أنت الآن في فترة الاختبار', textEn: 'You are now in your probation period' },
  celebration: { enabled: true, titleAr: 'مبارك انضمامك لأسرة جَوِّد', titleEn: 'Congratulations on joining the Jawwid family' },
})
const DEFAULTS: StageBarSettings = { master: true, teacher: audience(), employee: audience() }

function server(saved: StageBarSettings = structuredClone(DEFAULTS), failSave?: { status: number; code: string }) {
  const puts: StageBarSettings[] = []
  const fn = vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(String(input), 'http://x').pathname.replace(/^.*\/api\/v1/, '')
    const key = `${(init?.method ?? 'GET').toUpperCase()} ${path}`
    if (key === 'GET /hiring-stage/settings') return json({ settings: saved, defaults: DEFAULTS })
    if (key === 'PUT /hiring-stage/settings') {
      if (failSave) return json({ error: { code: failSave.code, message: 'no' } }, failSave.status)
      const body = JSON.parse(String(init?.body)) as StageBarSettings
      puts.push(body)
      saved = body
      return json({ settings: body, defaults: DEFAULTS })
    }
    return json({ error: { code: 'NOT_FOUND', message: key } }, 404)
  })
  return Object.assign(fn, { puts })
}
const render = (locale: 'en' | 'ar' = 'ar', staff = superAdmin) => renderWithProviders(<AppRoutes />, { staff, route: '/settings/app-top-bars', locale })
const block = (name: string) => screen.getByRole('group', { name })

beforeEach(() => tokenStore.set({ accessToken: 'a', refreshToken: 'r' }))
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('App top bars section', () => {
  it('shows the main switch, both stage bars and the celebration, each with a preview in Arabic and English', async () => {
    vi.stubGlobal('fetch', server())
    render('ar')
    expect(await screen.findByRole('switch', { name: 'إظهار أشرطة المرحلة' })).toBeChecked()
    expect(block('شريط التدريب')).toBeInTheDocument()
    expect(block('شريط الاختبار')).toBeInTheDocument()
    expect(block('شاشة التهنئة')).toBeInTheDocument()
    expect(screen.getByTestId('hsb-preview-teacher-training-ar')).toHaveTextContent('أنت الآن في فترة التدريب')
    expect(screen.getByTestId('hsb-preview-teacher-training-en')).toHaveTextContent('You are now in your training period')
    expect(screen.getByTestId('hsb-preview-teacher-celebration-ar')).toHaveTextContent('مبارك انضمامك لأسرة جَوِّد')
    // The reassurance that hiding a bar changes only what the app shows.
    expect(screen.getByText(/مش بيغيّر مرحلة الشخص الحقيقية/)).toBeInTheDocument()
  })

  it('nothing is sent until Save, and Save is off while nothing changed', async () => {
    const f = server()
    vi.stubGlobal('fetch', f)
    render('en')
    await screen.findByRole('switch', { name: 'Show the stage bars' })
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.click(screen.getByRole('switch', { name: 'Show the stage bars' }))
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
    expect(f.puts).toHaveLength(0)
  })

  it('the main switch hides every bar: saves master=false and leaves the rest untouched', async () => {
    const f = server()
    vi.stubGlobal('fetch', f)
    render('en')
    await userEvent.click(await screen.findByRole('switch', { name: 'Show the stage bars' }))
    expect(screen.getByTestId('hsb-master-state')).toHaveTextContent('Off')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(f.puts).toHaveLength(1))
    expect(f.puts[0]).toEqual({ ...DEFAULTS, master: false })
    expect(await screen.findByRole('status')).toHaveTextContent('Saved')
  })

  it('each stage bar and the celebration switch off on their own, for teachers only', async () => {
    const f = server()
    vi.stubGlobal('fetch', f)
    render('en')
    await screen.findByRole('switch', { name: 'Show the stage bars' })
    await userEvent.click(within(block('Training bar')).getByRole('switch'))
    await userEvent.click(within(block('Celebration screen')).getByRole('switch'))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(f.puts).toHaveLength(1))
    expect(f.puts[0]!.teacher.training.enabled).toBe(false)
    expect(f.puts[0]!.teacher.probation.enabled).toBe(true)
    expect(f.puts[0]!.teacher.celebration.enabled).toBe(false)
    expect(f.puts[0]!.employee).toEqual(DEFAULTS.employee)
  })

  it('employees are a separate tab with their own settings and a note that only applicants with an account made from their application see it', async () => {
    const f = server()
    vi.stubGlobal('fetch', f)
    render('en')
    await screen.findByRole('switch', { name: 'Show the stage bars' })
    await userEvent.click(screen.getByRole('tab', { name: 'Employees' }))
    expect(screen.getByText(/account was made from their hiring application/)).toBeInTheDocument()
    await userEvent.click(within(block('Probation bar')).getByRole('switch'))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(f.puts).toHaveLength(1))
    expect(f.puts[0]!.employee.probation.enabled).toBe(false)
    expect(f.puts[0]!.teacher.probation.enabled).toBe(true)
  })

  it('edited text shows in the preview before saving, then is saved', async () => {
    const f = server()
    vi.stubGlobal('fetch', f)
    render('en')
    await screen.findByRole('switch', { name: 'Show the stage bars' })
    const ar = within(block('Training bar')).getByLabelText('Arabic text')
    fireEvent.change(ar, { target: { value: 'أهلًا بك في التدريب' } })
    expect(screen.getByTestId('hsb-preview-teacher-training-ar')).toHaveTextContent('أهلًا بك في التدريب')
    expect(f.puts).toHaveLength(0)
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(f.puts).toHaveLength(1))
    expect(f.puts[0]!.teacher.training.textAr).toBe('أهلًا بك في التدريب')
  })

  it('normal and important: the type is a choice, defaults to normal, and the preview shows the X only for normal', async () => {
    const f = server()
    vi.stubGlobal('fetch', f)
    render('ar')
    await screen.findByRole('switch', { name: 'إظهار أشرطة المرحلة' })
    const probation = block('شريط الاختبار')
    expect(within(probation).getByRole('radio', { name: 'عادي' })).toBeChecked()
    expect(screen.getByTestId('hsb-preview-teacher-probation-ar')).toHaveTextContent('✕')
    await userEvent.click(within(probation).getByRole('radio', { name: 'مهم' }))
    expect(screen.getByTestId('hsb-preview-teacher-probation-ar')).not.toHaveTextContent('✕')
    await userEvent.click(screen.getByRole('button', { name: 'حفظ' }))
    await waitFor(() => expect(f.puts).toHaveLength(1))
    expect(f.puts[0]!.teacher.probation.type).toBe('important')
    expect(f.puts[0]!.teacher.training.type).toBe('normal')
  })

  it('"restore the original text" brings back the original wording of that bar only', async () => {
    const saved = structuredClone(DEFAULTS)
    saved.teacher.training.textAr = 'نص معدّل'
    saved.teacher.probation.textAr = 'نص معدّل تاني'
    vi.stubGlobal('fetch', server(saved))
    render('ar')
    await screen.findByRole('switch', { name: 'إظهار أشرطة المرحلة' })
    const training = block('شريط التدريب')
    await userEvent.click(within(training).getByRole('button', { name: 'استرجاع النص الأصلي' }))
    expect(within(training).getByLabelText('النص بالعربي')).toHaveValue('أنت الآن في فترة التدريب')
    expect(within(block('شريط الاختبار')).getByLabelText('النص بالعربي')).toHaveValue('نص معدّل تاني')
    // Nothing is original any more in the training bar: the button is off.
    expect(within(training).getByRole('button', { name: 'استرجاع النص الأصلي' })).toBeDisabled()
  })

  it('an empty or too long text cannot be saved', async () => {
    const f = server()
    vi.stubGlobal('fetch', f)
    render('en')
    await screen.findByRole('switch', { name: 'Show the stage bars' })
    const field = within(block('Training bar')).getByLabelText('English text')
    fireEvent.change(field, { target: { value: '   ' } })
    expect(screen.getByText('This text cannot be empty.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.change(field, { target: { value: 'x'.repeat(121) } })
    expect(screen.getByText('At most 120 characters.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(f.puts).toHaveLength(0)
  })

  it('a server refusal (the academy misspelt) shows its message and keeps the draft', async () => {
    vi.stubGlobal('fetch', server(undefined, { status: 400, code: 'COMM.HIRING_STAGE_INVALID' }))
    render('ar')
    await screen.findByRole('switch', { name: 'إظهار أشرطة المرحلة' })
    await userEvent.click(screen.getByRole('switch', { name: 'إظهار أشرطة المرحلة' }))
    await userEvent.click(screen.getByRole('button', { name: 'حفظ' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('جَوِّد')
    expect(screen.getByRole('switch', { name: 'إظهار أشرطة المرحلة' })).not.toBeChecked()
  })

  it('works in English too, and discarding returns to what is saved', async () => {
    vi.stubGlobal('fetch', server())
    render('en')
    await userEvent.click(await screen.findByRole('switch', { name: 'Show the stage bars' }))
    await userEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
    expect(screen.getByRole('switch', { name: 'Show the stage bars' })).toBeChecked()
    expect(screen.getByTestId('hsb-preview-teacher-probation-en')).toHaveTextContent('You are now in your probation period')
  })

  it('the Operations manager does not get this section', async () => {
    vi.stubGlobal('fetch', server())
    render('ar', manager)
    await waitFor(() => expect(screen.queryByTestId('hiring-stage-bar-card')).not.toBeInTheDocument())
  })
})
