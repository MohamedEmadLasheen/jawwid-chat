import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'

// PD-94 also keeps unsent text per account and chat on the device; one test's draft must not open the next.
// ADMIN-008: a language picked while signed in is remembered per account. Tests
// reuse staff ids, so one test's pick must not open the next test in its language.
afterEach(() => {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith('jawwid.locale.account.') || key.startsWith('jawwid.admin.draft.')) localStorage.removeItem(key)
  } catch {
    // No storage: nothing was remembered.
  }
})
