import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Every profile photo the console draws (a person's, a child's, a group's own) is an <img> whose src is
 * a signed link on the API's origin (`/media/avatars/...`, a different host from the console). The
 * default policy therefore has to allow that origin in `img-src`, or the browser blocks the picture and
 * the initials show instead, however correct the data is.
 */
const template = readFileSync(resolve(__dirname, '../../../infra-nginx/default.conf.template'), 'utf8')
const defaultPolicy = template.split('\n').find((l) => /^\s*default\s+"default-src/.test(l)) ?? ''
const imgSrc = defaultPolicy.match(/img-src ([^;]*);/)?.[1] ?? ''

describe("the console's default Content-Security-Policy", () => {
  it('lets an <img> load from the API origin, where signed profile photos are served', () => {
    expect(imgSrc).toContain('${API_ORIGIN}')
  })
  it('still allows only named origins for images (never a bare https: or *)', () => {
    expect(imgSrc.split(/\s+/)).not.toContain('*')
    expect(imgSrc.split(/\s+/)).not.toContain('https:')
  })
})
