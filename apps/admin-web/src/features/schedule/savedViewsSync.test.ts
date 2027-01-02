import { beforeEach, describe, expect, it } from 'vitest'
import { fromServer, mergeShown, planImport, readLocal, remainingAfter, writeLocal, toImportItem, type SavedView } from './savedViewsSync'

const empty = { teacherIds: [], categories: [], supervisorIds: [], learnerIds: [], statuses: [], kinds: [], weekdays: [], utilization: [] }
const v = (id: string, name: string, over: Partial<SavedView> = {}): SavedView => ({ id, name, view: 'day', lists: { ...empty, categories: ['hourly'] }, scalars: {}, ...over })

beforeEach(() => localStorage.clear())

describe('saved views: browser copy', () => {
  it('reads what the old version wrote and ignores junk', () => {
    localStorage.setItem('jawwid.schedule.views.s1', JSON.stringify([v('a', 'A'), { nope: 1 }, null]))
    expect(readLocal('s1').map((x) => x.id)).toEqual(['a'])
    localStorage.setItem('jawwid.schedule.views.s2', '{not json')
    expect(readLocal('s2')).toEqual([])
    expect(readLocal('nobody')).toEqual([])
  })
  it('writing nothing removes the key; writing views keeps them', () => {
    writeLocal('s1', [v('a', 'A')])
    expect(JSON.parse(localStorage.getItem('jawwid.schedule.views.s1')!)).toHaveLength(1)
    writeLocal('s1', [])
    expect(localStorage.getItem('jawwid.schedule.views.s1')).toBeNull()
  })
})

describe('saved views: what is sent up', () => {
  it('sends the view id as the key, only the filters that are set, and the name cut to 40', () => {
    const item = toImportItem(v('v-1', `  ${'n'.repeat(60)} `, { scalars: { timeFrom: '09:00' } }))!
    expect(item.clientKey).toBe('v-1')
    expect(item.name).toHaveLength(40)
    expect(item.lists).toEqual({ categories: ['hourly'] })
    expect(item.scalars).toEqual({ timeFrom: '09:00' })
  })
  it('a view that can never be stored is set apart, never silently mixed in', () => {
    const plan = planImport([v('a', 'A'), v('b', '   '), v('c', 'C', { view: 'year' as never })])
    expect(plan.items.map((i) => i.clientKey)).toEqual(['a'])
    expect(plan.unstorable).toEqual(['b', 'c'])
  })
})

describe('saved views: what leaves the browser', () => {
  const local = [v('a', 'A'), v('b', 'B'), v('c', 'C')]
  it('everything the server took or already had leaves; only a `limit` stays', () => {
    const rest = remainingAfter(local, { imported: ['a'], existing: ['b'], skipped: [{ clientKey: 'c', reason: 'limit' }], views: [] })
    expect(rest.map((x) => x.id)).toEqual(['c'])
  })
  it('an invalid one cannot be stored, so it does not come back on every load', () => {
    expect(remainingAfter(local, { imported: ['a', 'b'], existing: [], skipped: [{ clientKey: 'c', reason: 'invalid' }], views: [] })).toEqual([])
  })
})

describe('saved views: what is shown', () => {
  it('server views first, then browser views the server lacks; never a double', () => {
    const srv = [fromServer({ id: 's1', name: 'A', view: 'day', lists: { categories: ['hourly'] }, scalars: {}, clientKey: 'a' })]
    const shown = mergeShown(srv, new Set(['a']), [v('a', 'A'), v('z', 'Z'), v('y', 'A')])
    expect(shown.map((x) => x.name)).toEqual(['A', 'Z'])
  })
  it('a server view is completed with every filter the page expects', () => {
    expect(fromServer({ id: 's', name: 'N', view: 'week', lists: { kinds: ['trial'] }, scalars: {}, clientKey: null }).lists).toEqual({ ...empty, kinds: ['trial'] })
  })
})
