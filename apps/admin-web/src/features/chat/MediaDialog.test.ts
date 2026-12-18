import { describe, expect, it } from 'vitest'
import type { ChatMessage } from './chatApi'
import { dayParams } from './chatApi'
import { groupByMonth, linksIn, sharedItemsOf } from './MediaDialog'

const m = (id: string, createdAt: string, over: Partial<ChatMessage> = {}) =>
  ({ id, conversationId: 'c1', seq: '1', type: 'text', body: '', createdAt, attachments: [], ...over }) as unknown as ChatMessage

describe('media, files and links helpers', () => {
  it('finds links, drops trailing punctuation, and gives a bare www. link https://', () => {
    expect(linksIn('see https://a.example/x, and www.b.example. ok')).toEqual(['https://a.example/x', 'https://www.b.example'])
    expect(linksIn('nothing')).toEqual([])
    expect(linksIn(null)).toEqual([])
  })

  it('each tab keeps only its own kind', () => {
    const at = '2026-12-01T10:00:00.000Z'
    const att = (id: string, kind: string) => ({ id, kind, mimeType: 'x', url: 'u' })
    const messages = [
      m('1', at, { attachments: [att('a', 'image'), att('b', 'video')] }),
      m('2', at, { attachments: [att('c', 'file')] }),
      m('3', at, { attachments: [att('d', 'voice')] }),
      m('4', at, { body: 'look https://x.example' }),
    ]
    expect(sharedItemsOf('media', messages)).toHaveLength(2)
    expect(sharedItemsOf('files', messages).map((i) => i.attachment?.id)).toEqual(['c'])
    expect(sharedItemsOf('voice', messages).map((i) => i.attachment?.id)).toEqual(['d'])
    expect(sharedItemsOf('links', messages).map((i) => i.url)).toEqual(['https://x.example'])
  })

  it('groups by calendar month, keeping the newest-first order', () => {
    const items = ['2026-12-20T12:00:00', '2026-12-02T12:00:00', '2026-11-30T12:00:00', '2025-12-05T12:00:00'].map((d, i) => ({ message: m(String(i), d) }))
    expect(groupByMonth(items).map((g) => [g.key, g.items.length])).toEqual([['2026-12', 2], ['2026-11', 1], ['2025-12', 1]])
  })

  it('a picked day is the local day, as two instants; nothing picked sends nothing', () => {
    const r = dayParams('2026-12-18')
    expect(new Date(r.since!).getTime()).toBe(new Date(2026, 11, 18).getTime())
    expect(new Date(r.until!).getTime()).toBe(new Date(2026, 11, 19).getTime())
    expect(dayParams(undefined)).toEqual({})
    expect(dayParams('not a date')).toEqual({})
  })
})
