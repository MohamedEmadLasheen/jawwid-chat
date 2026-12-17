import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test/utils'
import { THEME_KEY, readTheme } from '@/core/theme/theme'
import { ThemeToggle } from './ThemeToggle'
import { LanguageButton } from './LanguageToggle'

describe('the theme button cycles Light, Dark, Auto', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })
  afterEach(() => document.documentElement.removeAttribute('data-theme'))

  it('starts on Auto, names the current choice, and keeps the saved preference', async () => {
    renderWithProviders(<ThemeToggle />)
    expect(readTheme()).toBe('auto')
    const btn = () => screen.getByRole('button', { name: /Appearance|المظهر/ })
    expect(btn()).toHaveAttribute('title', btn().getAttribute('aria-label'))
    await userEvent.click(btn()) // Auto -> Light
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
    expect(localStorage.getItem(THEME_KEY)).toBe('light')
    await userEvent.click(btn()) // Light -> Dark
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    await userEvent.click(btn()) // Dark -> Auto
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
    expect(localStorage.getItem(THEME_KEY)).toBeNull()
  })

  it('works from the keyboard', async () => {
    renderWithProviders(<ThemeToggle />)
    screen.getByRole('button', { name: /Appearance|المظهر/ }).focus()
    await userEvent.keyboard('{Enter}')
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
  })
})

describe('the language button', () => {
  it('shows the other language and switches on one tap', async () => {
    renderWithProviders(<LanguageButton />)
    const btn = screen.getByRole('button', { name: /Switch to|التحويل/ })
    const before = document.documentElement.lang
    expect(btn).toHaveTextContent(before === 'ar' ? 'EN' : 'ع')
    await userEvent.click(btn)
    expect(document.documentElement.lang).not.toBe(before)
  })
})
