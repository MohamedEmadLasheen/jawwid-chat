import { describe, expect, it } from 'vitest'
import { linkParts } from './linkify'

const links = (t: string) => linkParts(t).filter((p) => p.href).map((p) => p.href)

describe('linkParts', () => {
  it('finds the fixed Zoom lesson link in Arabic and English text, changing no character', () => {
    const text = 'الدرس على الرابط https://us02web.zoom.us/j/123456789?pwd=AbC123 شكرًا'
    expect(links(text)).toEqual(['https://us02web.zoom.us/j/123456789?pwd=AbC123'])
    expect(linkParts(text).map((p) => p.text).join('')).toBe(text)
  })
  it('leaves sentence punctuation and a wrapping bracket outside the address', () => {
    expect(links('Join: https://zoom.us/j/1.')).toEqual(['https://zoom.us/j/1'])
    expect(links('(https://zoom.us/j/1)')).toEqual(['https://zoom.us/j/1'])
    expect(links('see https://zoom.us/j/1،')).toEqual(['https://zoom.us/j/1'])
    expect(links('https://en.wikipedia.org/wiki/Zoom_(software)')).toEqual(['https://en.wikipedia.org/wiki/Zoom_(software)'])
  })
  it('adds https to a bare www address and finds several links', () => {
    expect(links('www.zoom.us/j/9 and http://a.example/x')).toEqual(['https://www.zoom.us/j/9', 'http://a.example/x'])
  })
  it('never makes a link of anything but http(s) or www', () => {
    expect(links('javascript:alert(1) data:text/html,x ftp://x.y/z mailto:a@b.c')).toEqual([])
    expect(links('no link here, 3.5 and e.g. this')).toEqual([])
  })
})
