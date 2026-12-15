/**
 * PD-38: the supervisor colors. The server stores only a key (the CHECK on
 * chat.staff_calendar_color); every fill, border and text color lives here, for
 * the light and the dark scheme, and the CSS is generated from this one table
 * (paletteCss), so no second copy can drift.
 *
 * Owner, 2026-12-15: strong, solid fills (a lesson is filled with its supervisor's color, its name in white), and no
 * red-like shade (red, peach, pink, brown): red on the calendar means free time and orange means a clash, so no
 * supervisor may wear either. Those four keys stay valid on the server (rows already stored keep working, no migration)
 * but are RETIRED: never offered, and shown as no color until a supervisor is given another.
 *
 * Contrast is a requirement, measured by palette.test.ts (WCAG 2.1):
 *   - text on its fill >= 4.5:1 (a lesson's label sits on the fill);
 *   - the border >= 3:1 against the page surface.
 * A lesson is never identified by color alone: the supervisor's name is in the
 * legend and in the lesson's details, and the status is a line style or a mark.
 */

export const PALETTE_KEYS = ['sky', 'green', 'purple', 'teal', 'amber', 'indigo', 'olive', 'slate'] as const

/** Valid on the server, never offered: red-like shades (red = free time, orange = a clash). */
export const RETIRED_KEYS = ['red', 'peach', 'pink', 'brown'] as const

export type PaletteKey = (typeof PALETTE_KEYS)[number]

export interface Swatch {
  fill: string
  border: string
  text: string
}

const W = '#ffffff'
export const PALETTE: Record<PaletteKey, { light: Swatch; dark: Swatch; name: { en: string; ar: string } }> = {
  sky: { light: { fill: '#1f6fb5', border: '#134a7c', text: W }, dark: { fill: '#1f6fb5', border: '#8fc0ea', text: W }, name: { en: 'Blue', ar: 'أزرق' } },
  green: { light: { fill: '#2e7d32', border: '#1b5220', text: W }, dark: { fill: '#2e7d32', border: '#92cf96', text: W }, name: { en: 'Green', ar: 'أخضر' } },
  purple: { light: { fill: '#7a4cb0', border: '#52307f', text: W }, dark: { fill: '#7a4cb0', border: '#c5a8e8', text: W }, name: { en: 'Purple', ar: 'بنفسجي' } },
  teal: { light: { fill: '#0f766e', border: '#084c47', text: W }, dark: { fill: '#0f766e', border: '#7fd0c8', text: W }, name: { en: 'Teal', ar: 'فيروزي' } },
  amber: { light: { fill: '#946200', border: '#5f3f00', text: W }, dark: { fill: '#946200', border: '#e6bd62', text: W }, name: { en: 'Gold', ar: 'ذهبي' } },
  indigo: { light: { fill: '#3b4cb8', border: '#26327c', text: W }, dark: { fill: '#3b4cb8', border: '#a4aeee', text: W }, name: { en: 'Indigo', ar: 'نيلي' } },
  olive: { light: { fill: '#617016', border: '#3d4709', text: W }, dark: { fill: '#617016', border: '#bccb6a', text: W }, name: { en: 'Olive', ar: 'زيتوني' } },
  slate: { light: { fill: '#52646b', border: '#34434a', text: W }, dark: { fill: '#52646b', border: '#a9bcc3', text: W }, name: { en: 'Slate', ar: 'رمادي مزرق' } },
}

export function isPaletteKey(v: unknown): v is PaletteKey {
  return typeof v === 'string' && (PALETTE_KEYS as readonly string[]).includes(v)
}

/** The class that sets --sc-fill / --sc-border / --sc-text for a key (or none). */
export function swatchClass(key: string | null | undefined): string {
  return isPaletteKey(key) ? `sc-c-${key}` : 'sc-c-none'
}

const vars = (s: Swatch) => `--sc-fill:${s.fill};--sc-border:${s.border};--sc-text:${s.text};`

/**
 * The palette as CSS, with the same dark-scheme selectors as tokens.css (the OS
 * preference unless the page pins light, and an explicit dark theme).
 */
export function paletteCss(): string {
  const light = PALETTE_KEYS.map((k) => `.sc-c-${k}{${vars(PALETTE[k].light)}}`).join('')
  const darkOs = PALETTE_KEYS.map((k) => `:root:not([data-theme='light']) .sc-c-${k}{${vars(PALETTE[k].dark)}}`).join('')
  const darkPinned = PALETTE_KEYS.map((k) => `:root[data-theme='dark'] .sc-c-${k}{${vars(PALETTE[k].dark)}}`).join('')
  return `${light}@media (prefers-color-scheme: dark){${darkOs}}${darkPinned}`
}

/** Mounted once by the pages that show supervisor colors. */
export function PaletteStyle() {
  return <style data-pd38-palette="">{paletteCss()}</style>
}

/** WCAG 2.1 contrast ratio of two #rrggbb colors. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    const f = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!)
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}
