import { afterEach, describe, expect, it } from 'vitest'
import { isEmbedded } from './embedded'

afterEach(() => {
  sessionStorage.clear()
  window.history.replaceState({}, '', '/')
})

describe('embedded mode', () => {
  it('is off by default', () => {
    expect(isEmbedded()).toBe(false)
  })
  it('turns on with ?embedded=1 and stays on after the address loses the query', () => {
    window.history.replaceState({}, '', '/schedule?embedded=1')
    expect(isEmbedded()).toBe(true)
    window.history.replaceState({}, '', '/payroll')
    expect(isEmbedded()).toBe(true)
  })
  it('any other value is off', () => {
    window.history.replaceState({}, '', '/schedule?embedded=0')
    expect(isEmbedded()).toBe(false)
  })
})
