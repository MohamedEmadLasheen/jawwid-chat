import { LIST_FILTERS, SCALAR_FILTERS, type ViewState } from './viewState'

/**
 * Saved views, browser side. The list lives on the server (per person); what an older version kept in this browser's
 * localStorage is moved up once, without loss: a view leaves the browser only after the server confirmed it has it.
 * Pure helpers here, so every rule is unit-tested without a page.
 */
export interface SavedView { id: string; name: string; view: ViewState['view']; lists: ViewState['lists']; scalars: ViewState['scalars'] }

/** A view as the server sends it (GET /me/schedule-views). */
export interface ServerView { id: string; name: string; view: ViewState['view']; lists: Partial<ViewState['lists']>; scalars: ViewState['scalars']; clientKey: string | null }

export interface ImportItem { clientKey: string; name: string; view: ViewState['view']; lists: Partial<ViewState['lists']>; scalars: ViewState['scalars'] }
export interface ImportResult {
  imported: string[]
  existing: string[]
  skipped: { clientKey: string; reason: 'limit' | 'invalid' }[]
  views: ServerView[]
}

export const MAX_NAME = 40
export const localKey = (staffId: string) => `jawwid.schedule.views.${staffId}`

const VIEWS = ['day', 'week', 'month']
const emptyLists = (): ViewState['lists'] => Object.fromEntries(LIST_FILTERS.map((k) => [k, []])) as unknown as ViewState['lists']

export function readLocal(staffId: string): SavedView[] {
  try {
    const raw = JSON.parse(localStorage.getItem(localKey(staffId)) ?? '[]')
    return Array.isArray(raw) ? raw.filter((v) => v && typeof v.id === 'string' && typeof v.name === 'string') : []
  } catch {
    return []
  }
}

/** Write what is still only on this browser; nothing left removes the key. A blocked store keeps it for this visit only. */
export function writeLocal(staffId: string, views: SavedView[]): void {
  try {
    if (views.length === 0) localStorage.removeItem(localKey(staffId))
    else localStorage.setItem(localKey(staffId), JSON.stringify(views))
  } catch { /* private mode */ }
}

/** The server's lists are sparse (only the filters set); the page wants every filter present. */
export function fromServer(v: ServerView): SavedView {
  const lists = emptyLists()
  for (const k of LIST_FILTERS) if (Array.isArray(v.lists?.[k])) lists[k] = v.lists[k] as string[]
  return { id: v.id, name: v.name, view: v.view, lists, scalars: v.scalars ?? {} }
}

/** What the server accepts, from what an older browser kept. null = can never be stored (no name, unknown kind). */
export function toImportItem(v: SavedView): ImportItem | null {
  const name = String(v.name ?? '').trim().slice(0, MAX_NAME)
  if (!name || !VIEWS.includes(v.view)) return null
  const lists: Partial<ViewState['lists']> = {}
  for (const k of LIST_FILTERS) {
    const l = (v.lists as Partial<ViewState['lists']> | undefined)?.[k]
    if (Array.isArray(l) && l.length > 0) lists[k] = l.filter((x) => typeof x === 'string' && x.length > 0 && x.length <= 64).slice(0, 200)
  }
  const scalars: ViewState['scalars'] = {}
  for (const k of SCALAR_FILTERS) {
    const s = (v.scalars as ViewState['scalars'] | undefined)?.[k]
    if (typeof s === 'string' && s.length <= 32) scalars[k] = s
  }
  return { clientKey: v.id.slice(0, 64), name, view: v.view, lists, scalars }
}

export interface Plan { items: ImportItem[]; unstorable: string[] }
/** Split a browser's list into what can be sent and what can never be stored. */
export function planImport(local: SavedView[]): Plan {
  const items: ImportItem[] = []
  const unstorable: string[] = []
  for (const v of local) {
    const item = toImportItem(v)
    if (item) items.push(item)
    else unstorable.push(v.id)
  }
  return { items, unstorable }
}

/** After the server's answer: what stays on the browser. Only a view the server refused for the cap (`limit`) stays; everything else it holds or can never hold. */
export function remainingAfter(local: SavedView[], result: ImportResult): SavedView[] {
  const keep = new Set(result.skipped.filter((s) => s.reason === 'limit').map((s) => s.clientKey))
  return local.filter((v) => keep.has(v.id.slice(0, 64)))
}

/**
 * What the person sees: the server's list, then any browser view the server does not hold yet (not moved up yet, or the
 * server was unreachable), so the list never shrinks. A browser view the server already has (same key, or the same name and filters) is not doubled.
 */
export function mergeShown(server: SavedView[], serverKeys: Set<string>, local: SavedView[]): SavedView[] {
  const sig = (v: SavedView) => JSON.stringify([v.name.trim(), v.view, ...LIST_FILTERS.map((k) => v.lists?.[k] ?? []), ...SCALAR_FILTERS.map((k) => v.scalars?.[k] ?? null)])
  const seen = new Set(server.map(sig))
  const extra = local.filter((v) => {
    if (serverKeys.has(v.id.slice(0, 64)) || seen.has(sig(v))) return false
    seen.add(sig(v))
    return true
  })
  return [...server, ...extra]
}
