/**
 * The payslip as a PNG, drawn on a canvas (no library): what the manager sees on the payslip screen, line by line, so the teacher reads
 * the same numbers. Right-to-left for Arabic. Pure drawing: the rows come from slipRows.ts.
 */
export interface SlipImageInput {
  rtl: boolean
  brand: string
  title: string
  name: string
  sub: string
  rows: Array<{ label: string; calc: string | null; amountText: string; negative: boolean }>
  totals: Array<{ label: string; text: string; strong?: boolean }>
  /** Highlighted lines (KPIs added, grant added), drawn apart from the rows, above the totals. */
  highlights?: Array<{ label: string; amountText: string }>
  notes: string[]
}

const W = 780
const SCALE = 2
const PAD = 40
const FONT = '"Segoe UI", "Noto Naskh Arabic", Tahoma, Arial, sans-serif'

/** Words wrapped to a width (a long line never runs off the image). */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word
    if (line && ctx.measureText(next).width > max) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line) lines.push(line)
  return lines
}

export async function renderSlipImage(input: SlipImageInput, doc: Document = document): Promise<{ blob: Blob; width: number; height: number }> {
  const canvas = doc.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas is not available')
  const side = (x: number) => (input.rtl ? W - x : x)
  const amountW = 190
  const textMax = W - PAD * 2 - amountW - 16

  // Pass 1: the height. Pass 2: the drawing.
  const draw = (paint: boolean): number => {
    let y = PAD
    ctx.direction = input.rtl ? 'rtl' : 'ltr'
    const text = (s: string, x: number, align: 'start' | 'end', font: string, color: string) => {
      if (!paint) return
      ctx.font = font
      ctx.fillStyle = color
      ctx.textAlign = align === 'start' ? (input.rtl ? 'right' : 'left') : input.rtl ? 'left' : 'right'
      ctx.fillText(s, x, y)
    }
    text(input.brand, side(PAD), 'start', `700 30px ${FONT}`, '#0b6b4f')
    y += 44
    text(input.title, side(PAD), 'start', `700 26px ${FONT}`, '#111')
    y += 38
    text(input.name, side(PAD), 'start', `700 30px ${FONT}`, '#111')
    y += 36
    text(input.sub, side(PAD), 'start', `400 22px ${FONT}`, '#555')
    y += 30
    if (paint) {
      ctx.fillStyle = '#ddd'
      ctx.fillRect(PAD, y, W - PAD * 2, 2)
    }
    y += 26
    for (const r of input.rows) {
      ctx.font = `600 24px ${FONT}`
      const label = wrap(ctx, r.label, textMax)
      ctx.font = `400 20px ${FONT}`
      const calc = r.calc ? wrap(ctx, r.calc, textMax) : []
      const top = y
      for (const l of label) {
        text(l, side(PAD), 'start', `600 24px ${FONT}`, '#111')
        y += 32
      }
      for (const l of calc) {
        text(l, side(PAD), 'start', `400 20px ${FONT}`, '#666')
        y += 28
      }
      const mid = top + 0
      const yy = y
      y = mid
      text(r.amountText, side(W - PAD), 'end', `700 24px ${FONT}`, r.negative ? '#b3261e' : '#111')
      y = yy + 10
      if (paint) {
        ctx.fillStyle = '#eee'
        ctx.fillRect(PAD, y - 4, W - PAD * 2, 1)
      }
      y += 12
    }
    y += 6
    for (const h of input.highlights ?? []) {
      if (paint) {
        ctx.fillStyle = '#fff4cc'
        ctx.fillRect(PAD, y - 30, W - PAD * 2, 52)
        ctx.fillStyle = '#e0a800'
        ctx.fillRect(input.rtl ? W - PAD - 6 : PAD, y - 30, 6, 52)
      }
      text(h.label, side(PAD + 18), 'start', `700 24px ${FONT}`, '#5c4300')
      text(h.amountText, side(W - PAD - 18), 'end', `700 24px ${FONT}`, '#5c4300')
      y += 62
    }
    for (const t of input.totals) {
      const size = t.strong ? 30 : 24
      text(t.label, side(PAD), 'start', `${t.strong ? 700 : 600} ${size}px ${FONT}`, '#111')
      text(t.text, side(W - PAD), 'end', `700 ${size}px ${FONT}`, t.strong ? '#0b6b4f' : '#111')
      y += t.strong ? 48 : 38
    }
    for (const note of input.notes) {
      ctx.font = `400 20px ${FONT}`
      for (const l of wrap(ctx, note, W - PAD * 2)) {
        text(l, side(PAD), 'start', `400 20px ${FONT}`, '#666')
        y += 28
      }
    }
    return y + PAD - 10
  }

  canvas.width = W * SCALE
  canvas.height = 10
  ctx.scale(SCALE, SCALE)
  const height = Math.ceil(draw(false))
  canvas.width = W * SCALE
  canvas.height = height * SCALE
  ctx.scale(SCALE, SCALE)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, W, height)
  draw(true)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('the image could not be made')
  return { blob, width: W * SCALE, height: height * SCALE }
}
