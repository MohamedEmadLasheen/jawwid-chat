import { Navigate, useLocation } from 'react-router-dom'

/**
 * The old addresses of the three pages that became the Today page. Each keeps its query:
 * `/tasks?tab=team&overdue=true` becomes `/today?tab=team&overdue=true`.
 * Escalations' own `?tab=mine|department` is `view` there, because `tab` names the page's tab.
 */
export function todayAddress(from: 'tasks' | 'cases' | 'dashboard', search: string): string {
  const q = new URLSearchParams(search)
  const out = new URLSearchParams()
  if (from === 'tasks') out.set('tab', q.get('tab') || 'mine')
  if (from === 'cases') {
    out.set('tab', 'cases')
    const view = q.get('tab')
    if (view) out.set('view', view)
  }
  q.delete('tab')
  q.forEach((value, key) => out.set(key, value))
  const text = out.toString()
  return `/today${text ? `?${text}` : ''}`
}

export function ToToday({ from }: { from: 'tasks' | 'cases' | 'dashboard' }) {
  const { search } = useLocation()
  return <Navigate to={todayAddress(from, search)} replace />
}
