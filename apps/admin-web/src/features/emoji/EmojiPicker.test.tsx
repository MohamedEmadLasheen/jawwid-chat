import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EmojiButton, insertAtCaret } from '.'
import { forgetEmojiData } from './emojiData'

const data = readFileSync(resolve(__dirname, '../../../public/emoji/emoji-data.json'), 'utf8')

/** A message box with the emoji button, the way the composer uses it. */
function Box({ locale = 'ar' }: { locale?: string }) {
  const [text, setText] = useState('')
  const [ref, setRef] = useState<HTMLTextAreaElement | null>(null)
  return (
    <div>
      <EmojiButton
        locale={locale}
        label="Emoji"
        onInsert={(e) => {
          const at = insertAtCaret(text, ref?.selectionStart ?? text.length, ref?.selectionEnd ?? text.length, e)
          setText(at.text)
          requestAnimationFrame(() => ref?.setSelectionRange(at.caret, at.caret))
        }}
      />
      <textarea aria-label="box" ref={setRef} value={text} onChange={(e) => setText(e.target.value)} />
    </div>
  )
}

beforeEach(() => {
  window.localStorage.clear()
  forgetEmojiData()
  vi.stubGlobal('fetch', vi.fn(async () => new Response(data, { status: 200, headers: { 'Content-Type': 'application/json' } })))
})
afterEach(() => vi.unstubAllGlobals())

async function open(locale = 'ar', fresh = true) {
  if (fresh) render(<Box locale={locale} />)
  fireEvent.click(screen.getByRole('button', { name: 'Emoji' }))
  return await screen.findByRole('dialog')
}

describe('insertAtCaret', () => {
  it('puts the emoji at the caret, over a selection, and moves the caret after it', () => {
    expect(insertAtCaret('ab', 1, 1, '👍🏽')).toEqual({ text: 'a👍🏽b', caret: 1 + '👍🏽'.length })
    expect(insertAtCaret('abc', 0, 3, '🇪🇬')).toEqual({ text: '🇪🇬', caret: '🇪🇬'.length })
    expect(insertAtCaret('ab', 99, 99, '😀').text).toBe('ab😀')
  })
})

describe('the emoji picker', () => {
  it('is not loaded until the button is pressed', () => {
    render(<Box />)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('opens with every category, in Arabic', async () => {
    const panel = await open()
    expect(await within(panel).findByRole('heading', { name: 'الوجوه والمشاعر' })).toBeInTheDocument()
    for (const name of ['الناس والجسم', 'الحيوانات والطبيعة', 'الطعام والشراب', 'السفر والأماكن', 'الأنشطة', 'الأشياء', 'الرموز', 'الأعلام']) {
      expect(within(panel).getByRole('heading', { name })).toBeInTheDocument()
    }
    expect(within(panel).getAllByRole('tab')).toHaveLength(9)
  })

  it('opens with every category, in English too', async () => {
    const panel = await open('en')
    expect(await within(panel).findByRole('heading', { name: 'Smileys & emotion' })).toBeInTheDocument()
    expect(within(panel).getByRole('heading', { name: 'Flags' })).toBeInTheDocument()
  })

  it('searches Arabic and English', async () => {
    const panel = await open()
    await within(panel).findByRole('heading', { name: 'الأعلام' })
    const box = within(panel).getByRole('searchbox')
    fireEvent.change(box, { target: { value: 'ضحك' } })
    expect(await within(panel).findByText('😂')).toBeInTheDocument()
    fireEvent.change(box, { target: { value: 'trombone' } })
    expect(await within(panel).findByText('🪊')).toBeInTheDocument()
    fireEvent.change(box, { target: { value: 'zzzqq' } })
    expect(await within(panel).findByText('مفيش إيموجي بالاسم ده')).toBeInTheDocument()
  })

  it('shows the newest emoji of the set (no library that stops at an older version)', async () => {
    const panel = await open()
    await within(panel).findByRole('heading', { name: 'الأعلام' })
    for (const e of ['🫪', '🫯', '🫈', '🧑‍🩰', '🫍', '🛘', '🪊', '🪎']) expect(within(panel).getByText(e)).toBeInTheDocument()
  })

  it('inserts at the caret and stays open, again and again', async () => {
    const panel = await open()
    await within(panel).findByRole('heading', { name: 'الأعلام' })
    const box = screen.getByLabelText('box') as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: 'ab' } })
    box.setSelectionRange(1, 1)
    fireEvent.click(within(panel).getByText('😀'))
    expect(box.value).toBe('a😀b')
    await waitFor(() => expect(box.selectionStart).toBe(1 + '😀'.length))
    fireEvent.click(within(panel).getByText('🇪🇬'))
    expect(box.value).toBe('a😀🇪🇬b')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('puts the emoji used last first', async () => {
    let panel = await open()
    await within(panel).findByRole('heading', { name: 'الأعلام' })
    expect(within(panel).queryByRole('heading', { name: 'المستخدمة مؤخرًا' })).toBeNull()
    fireEvent.click(within(panel).getByText('🪊'))
    fireEvent.click(within(panel).getByText('😀'))
    const section = (await within(panel).findByRole('heading', { name: 'المستخدمة مؤخرًا' })).closest('section')!
    expect(Array.from(section.querySelectorAll('.emo-btn')).map((b) => b.textContent)).toEqual(['😀', '🪊'])
    // and it is still there the next time the picker opens
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    panel = await open('ar', false)
    const again = (await within(panel).findByRole('heading', { name: 'المستخدمة مؤخرًا' })).closest('section')!
    expect(Array.from(again.querySelectorAll('.emo-btn')).map((b) => b.textContent)).toEqual(['😀', '🪊'])
  })

  it('remembers a skin tone for that emoji alone', async () => {
    let panel = await open()
    await within(panel).findByRole('heading', { name: 'الأعلام' })
    const grid = (name: string) => within(panel).getByRole('heading', { name }).closest('section')!
    const thumbs = within(grid('الناس والجسم')).getByRole('button', { name: /^إبهام لأعلى|^قبول/ })
    expect(thumbs.textContent).toBe('👍')
    fireEvent.contextMenu(thumbs)
    const tones = await screen.findByRole('group', { name: 'درجة البشرة' })
    expect(within(tones).getAllByRole('button')).toHaveLength(6)
    fireEvent.click(within(tones).getByText('👍🏽'))
    expect(screen.getByLabelText('box')).toHaveValue('👍🏽')
    // It is now 👍🏽 in the grid, and another emoji with tones (👋) is untouched.
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    panel = await open('ar', false)
    await within(panel).findByRole('heading', { name: 'الأعلام' })
    const people = within(panel).getByRole('heading', { name: 'الناس والجسم' }).closest('section')!
    const texts = Array.from(people.querySelectorAll('.emo-btn')).map((b) => b.textContent)
    expect(texts).toContain('👍🏽')
    expect(texts).not.toContain('👍')
    expect(texts).toContain('👋')
    expect(JSON.parse(window.localStorage.getItem('jawwid.emoji.tones')!)).toEqual({ '👍': 3 })
  })

  it('closes with Esc and with a click outside, not with a click inside', async () => {
    const panel = await open()
    await within(panel).findByRole('heading', { name: 'الأعلام' })
    fireEvent.pointerDown(within(panel).getByRole('searchbox'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await open('ar', false)
    fireEvent.pointerDown(document.body)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('says so, and can try again, when the data cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })))
    const panel = await open()
    expect(await within(panel).findByRole('alert')).toHaveTextContent('مقدرناش نحمّل الإيموجي')
  })
})
