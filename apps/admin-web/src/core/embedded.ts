/**
 * Embedded mode: Admin Web shown inside the Jawwid mobile app (a WebView) opens with `?embedded=1`.
 * The app already has its own bottom bar, so the web leaves out its own tab bar and keeps its menu
 * (the off-canvas navigation) as the way to People, Finance and Payroll.
 *
 * Cosmetic only: it removes no page and grants nothing; the server answers every request. The flag lives
 * in sessionStorage (the WebView's own, wiped on sign-out of the app), so it survives in-page navigation.
 */
const KEY = 'jawwid.admin.embedded'

export function isEmbedded(): boolean {
  try {
    if (new URLSearchParams(globalThis.location?.search ?? '').get('embedded') === '1') {
      globalThis.sessionStorage?.setItem(KEY, '1')
      return true
    }
    return globalThis.sessionStorage?.getItem(KEY) === '1'
  } catch {
    return false
  }
}
