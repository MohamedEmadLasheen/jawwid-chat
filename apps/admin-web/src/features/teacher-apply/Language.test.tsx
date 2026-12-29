import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { renderWithProviders } from '@/test/utils'
import { JobApplyPage } from './JobApplyPage'
import { JobsPage } from './JobsPage'
import { resetApplyLang, setApplyLang, getApplyLang } from './lang'
import type { FormDefinition } from './api'

/** 2026-12-29: both public forms in Arabic (default, RTL) and English (LTR), with typed answers kept across a switch. */
const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } })
const LIMITS = { image: { mimes: [], maxBytes: 1 }, file: { mimes: [], maxBytes: 1 }, video: { mimes: [], maxBytes: 1 }, maxFilesPerQuestion: 1 }
const base = { id: 'n', key: 'name', step: 1, kind: 'text' as const, options: [], required: true, locked: false }
const AR_FORM: FormDefinition = { formToken: 't.n', minFillMs: 0, closed: false, job: null, steps: [{ step: 1, title: 'بياناتك' }], limits: LIMITS, questions: [{ ...base, label: 'الاسم الكامل', help: null }] }
const EN_FORM: FormDefinition = { ...AR_FORM, steps: [{ step: 1, title: 'About you' }], questions: [{ ...base, label: 'Full name', help: null }] }

let urls: string[]
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  resetApplyLang()
  urls = []
  vi.stubGlobal('fetch', vi.fn(async (u: string) => {
    urls.push(String(u))
    if (/\/apply\/jobs/.test(String(u))) return json({ jobs: [{ slug: 'designer', title: /lang=en/.test(String(u)) ? 'Graphic designer' : 'مصمم جرافيك', department: 'marketing', departmentLabel: 'x', level: 'employee', open: true }] })
    return json(/lang=en/.test(String(u)) ? EN_FORM : AR_FORM)
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  setApplyLang('ar')
})

const form = () => renderWithProviders(<Routes><Route path="/apply/jobs/:slug" element={<JobApplyPage />} /></Routes>, { locale: 'ar', route: '/apply/jobs/designer' })

describe('the language switch', () => {
  it('starts in Arabic RTL, switches to English LTR, asks the server for English and keeps what was typed', async () => {
    form()
    const name = await screen.findByLabelText(/الاسم الكامل/)
    fireEvent.change(name, { target: { value: 'Karim' } })
    expect(document.documentElement.dir).toBe('rtl')
    await userEvent.click(screen.getAllByRole('button', { name: 'English' })[0]!)
    expect(await screen.findByLabelText(/Full name/)).toHaveValue('Karim')
    expect(document.documentElement.dir).toBe('ltr')
    expect(document.documentElement.lang).toBe('en')
    expect(screen.getByRole('button', { name: /Next|Submit application/ })).toBeInTheDocument()
    expect(urls.some((u) => /lang=en/.test(u))).toBe(true)
    await userEvent.click(screen.getAllByRole('button', { name: 'العربية' })[0]!)
    await waitFor(() => expect(screen.getByLabelText(/الاسم الكامل/)).toHaveValue('Karim'))
    expect(document.documentElement.dir).toBe('rtl')
  })

  it('remembers the choice on this device and shows English job names', async () => {
    setApplyLang('en')
    expect(localStorage.getItem('jawwid.apply.lang')).toBe('en')
    renderWithProviders(<Routes><Route path="/apply/jobs" element={<JobsPage />} /></Routes>, { locale: 'ar', route: '/apply/jobs' })
    expect(await screen.findByText('Graphic designer')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Apply now' })).toBeInTheDocument()
    expect(getApplyLang()).toBe('en')
  })

  it('the light/dark button saves the choice and starts from the phone setting', async () => {
    form()
    await screen.findByLabelText(/الاسم الكامل/)
    await userEvent.click(screen.getAllByRole('button', { name: /الوضع الغامق/ })[0]!)
    expect(localStorage.getItem('jawwid.theme')).toBe('dark')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    await userEvent.click(screen.getAllByRole('button', { name: /الوضع الفاتح/ })[0]!)
    expect(localStorage.getItem('jawwid.theme')).toBe('light')
    document.documentElement.removeAttribute('data-theme')
  })
})

describe('Gulf-students experience minimum', () => {
  it('refuses 0 with a kind message in Arabic and English, accepts 1', async () => {
    const { validateStep } = await import('./form')
    const q = [{ ...base, id: 'g', key: 'gulf_experience_years', kind: 'number' as const, step: 1, label: 'x', help: null }]
    resetApplyLang()
    expect(validateStep(q, { gulf_experience_years: '0' }, 1).gulf_experience_years).toBe('نشترط خبرة سنة واحدة على الأقل مع الطلاب الخليجيين')
    expect(validateStep(q, { gulf_experience_years: '1' }, 1).gulf_experience_years).toBeUndefined()
    setApplyLang('en')
    expect(validateStep(q, { gulf_experience_years: '0' }, 1).gulf_experience_years).toBe('We need at least one year of experience with Gulf students')
    resetApplyLang()
  })
})
