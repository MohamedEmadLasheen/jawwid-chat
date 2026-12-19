import { Component, type ErrorInfo, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { useI18nIfAny } from '@/core/i18n/I18nProvider'

/**
 * A page that throws while it renders must say so. Without a boundary React
 * unmounts the whole tree and the screen goes blank, with nothing to read and
 * nothing to press (the Parents page did exactly that for two families).
 *
 * Two layers, both here:
 *  - RouteErrorBoundary wraps the page area inside the shell: the menu stays,
 *    and it clears itself when the route changes.
 *  - RootErrorBoundary wraps the whole app, for a crash outside any page.
 * Both show the error's own message (what support needs), in Arabic and English.
 */

const TEXT = {
  title: { en: 'This page could not be shown', ar: 'تعذّر عرض هذه الصفحة' },
  body: {
    en: 'Something went wrong while drawing it. Nothing was changed. You can try again or go back to the start.',
    ar: 'حدث خطأ أثناء عرضها. لم يتغيّر شيء. يمكنك المحاولة مرة أخرى أو العودة إلى البداية.',
  },
  retry: { en: 'Try again', ar: 'حاول مرة أخرى' },
  start: { en: 'Go to the start', ar: 'العودة إلى البداية' },
  detail: { en: 'Error', ar: 'الخطأ' },
} as const

type Pair = { en: string; ar: string }

/** The language the reader chose, without needing the i18n provider to be healthy. */
function languageNow(fromContext: 'ar' | 'en' | undefined): 'ar' | 'en' {
  if (fromContext) return fromContext
  try {
    const stored = window.localStorage.getItem('jawwid.locale')
    if (stored === 'en' || stored === 'ar') return stored
  } catch {
    /* storage can be blocked; fall through */
  }
  return typeof document !== 'undefined' && document.documentElement.lang.startsWith('en') ? 'en' : 'ar'
}

export function errorMessageOf(error: unknown): string {
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return (text || 'Unknown error').slice(0, 300)
}

function Fallback({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const lang = languageNow(useI18nIfAny()?.locale)
  const pick = (p: Pair) => p[lang]
  return (
    <div className="page" dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang}>
      <div className="state state--forbidden" role="alert" data-testid="error-boundary">
        <div className="state__title">{pick(TEXT.title)}</div>
        <div className="state__body">{pick(TEXT.body)}</div>
        <p className="state__body" dir="ltr" data-testid="error-boundary-detail" style={{ fontSize: 12, opacity: 0.75, wordBreak: 'break-word' }}>
          {pick(TEXT.detail)}: {errorMessageOf(error)}
        </p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn--sm" onClick={onRetry}>
            {pick(TEXT.retry)}
          </button>
          {/* A plain link: the router may be what failed, and a reload also clears every cached state. */}
          <a className="btn btn--sm" href="/">
            {pick(TEXT.start)}
          </a>
        </div>
      </div>
    </div>
  )
}

interface Props {
  children: ReactNode
  /** When this changes the boundary clears itself (the route). */
  resetKey?: string
  root?: boolean
}
interface State {
  error: unknown
  failed: boolean
  key: string | undefined
}

class Boundary extends Component<Props, State> {
  state: State = { error: null, failed: false, key: this.props.resetKey }

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error, failed: true }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey !== state.key ? { error: null, failed: false, key: props.resetKey } : null
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    // The browser console is where a support person (or the sweep) reads it.
    console.error('[admin-web] a page crashed while rendering:', error, info.componentStack)
  }

  render(): ReactNode {
    if (this.state.failed) {
      return <Fallback error={this.state.error} onRetry={() => this.setState({ error: null, failed: false })} />
    }
    return this.props.children
  }
}

/** Inside the router: a crash on one page leaves the shell and the menu working, and clears on navigation. */
export function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  return <Boundary resetKey={pathname}>{children}</Boundary>
}

/** Outside everything: the last resort, so the screen is never blank. */
export function RootErrorBoundary({ children }: { children: ReactNode }) {
  return <Boundary root>{children}</Boundary>
}
