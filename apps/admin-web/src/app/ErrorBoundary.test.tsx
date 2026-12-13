import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Link, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RootErrorBoundary, RouteErrorBoundary, errorMessageOf } from './ErrorBoundary'

function Boom({ message = 'boom' }: { message?: string }): never {
  throw new Error(message)
}

describe('error boundaries (a crashing page is never a blank page)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it('shows a message with the error instead of nothing, and logs it', () => {
    render(
      <MemoryRouter>
        <RouteErrorBoundary>
          <Boom message="Cannot read properties of undefined (reading 'ar')" />
        </RouteErrorBoundary>
      </MemoryRouter>,
    )
    expect(screen.getByTestId('error-boundary')).toBeInTheDocument()
    expect(screen.getByTestId('error-boundary-detail').textContent).toContain("reading 'ar'")
    expect(console.error).toHaveBeenCalled()
  })

  it('clears itself when the route changes, so the menu keeps working', () => {
    render(
      <MemoryRouter initialEntries={['/bad']}>
        <Link to="/good">go</Link>
        <RouteErrorBoundary>
          <Routes>
            <Route path="/bad" element={<Boom />} />
            <Route path="/good" element={<p>fine page</p>} />
          </Routes>
        </RouteErrorBoundary>
      </MemoryRouter>,
    )
    expect(screen.getByTestId('error-boundary')).toBeInTheDocument()
    fireEvent.click(screen.getByText('go'))
    expect(screen.getByText('fine page')).toBeInTheDocument()
    expect(screen.queryByTestId('error-boundary')).toBeNull()
  })

  it('"Try again" re-renders the page', () => {
    let fail = true
    function Flaky() {
      if (fail) throw new Error('first time')
      return <p>second time</p>
    }
    render(
      <MemoryRouter>
        <RouteErrorBoundary>
          <Flaky />
        </RouteErrorBoundary>
      </MemoryRouter>,
    )
    fail = false
    fireEvent.click(screen.getAllByRole('button')[0]!)
    expect(screen.getByText('second time')).toBeInTheDocument()
  })

  it('the root boundary catches a crash outside any page, in Arabic by default', () => {
    render(
      <RootErrorBoundary>
        <Boom />
      </RootErrorBoundary>,
    )
    expect(screen.getByRole('alert').textContent).toContain('تعذّر عرض هذه الصفحة')
  })

  it('reads a message from an error, a string, or nothing', () => {
    expect(errorMessageOf(new Error('x'))).toBe('x')
    expect(errorMessageOf('y')).toBe('y')
    expect(errorMessageOf(undefined)).toBe('Unknown error')
  })
})
