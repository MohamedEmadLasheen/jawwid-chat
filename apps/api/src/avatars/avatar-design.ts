import { BRAND } from './palette';

/**
 * The generated avatars, as SVG (viewBox 0 0 100 100). Pure: the same spec and the same measurements give the same string.
 * Nothing here reads the clock, the database or a random number.
 *
 * Text is placed by its INK box (what is actually painted), measured by the renderer: the builders take a `Measure` so they
 * stay free of the font engine and testable on their own.
 */

export type Variant = 'large' | 'small';
export type Font = 'amiri' | 'aref';

/** The painted bounds of `text` at font-size 100, relative to its origin (x = 0, baseline y = 0). y grows downward. */
export interface Ink {
  x: number;
  y: number;
  width: number;
  height: number;
}
export type Measure = (font: Font, text: string) => Ink;

export type AvatarSpec =
  | { design: 'star'; colour: string; name: string }
  | { design: 'child'; colour: string; name: string }
  | { design: 'family'; colour: string }
  | { design: 'teacher'; name: string }
  | { design: 'parent'; name: string }
  | { design: 'logo' };

const FONT_FAMILY: Record<Font, string> = { amiri: 'Amiri', aref: 'Aref Ruqaa' };

const n = (v: number): string => {
  const s = (Math.round(v * 1000) / 1000).toFixed(3).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
};

/** 16-point star: outer radius R at k*45deg, inner radius R*cos45/cos22.5 at k*45+22.5, starting at -90deg. */
export function star8Points(cx: number, cy: number, R: number): string {
  const inner = (R * Math.cos(Math.PI / 4)) / Math.cos(Math.PI / 8);
  const pts: string[] = [];
  for (let i = 0; i < 16; i++) {
    const a = ((-90 + i * 22.5) * Math.PI) / 180;
    const r = i % 2 === 0 ? R : inner;
    pts.push(`${n(cx + r * Math.cos(a))},${n(cy + r * Math.sin(a))}`);
  }
  return pts.join(' ');
}

const star8 = (cx: number, cy: number, R: number, attrs: string): string => `<polygon points="${star8Points(cx, cy, R)}" ${attrs}/>`;

function ring(variant: Variant, colour: string = BRAND.gold): string {
  return variant === 'large'
    ? `<circle cx="50" cy="50" r="46.5" fill="none" stroke="${colour}" stroke-width="1.3"/><circle cx="50" cy="50" r="44" fill="none" stroke="${colour}" stroke-width="0.5"/>`
    : `<circle cx="50" cy="50" r="45.5" fill="none" stroke="${colour}" stroke-width="2.6"/>`;
}

/** "أ." / "م." prefixes are dropped; a name starting with "عبد" is "ع"; otherwise the first letter (a whole code point). */
export function initialOf(name: string): string {
  const cleaned = name.normalize('NFC').replace(/[\u064B-\u065F\u0670\u0640]/g, '').trim().replace(/^[أم]\.\s*/, '').trim();
  if (cleaned.startsWith('عبد')) return 'ع';
  const first = Array.from(cleaned)[0];
  return first ? first.toLocaleUpperCase('en') : '•';
}

/** The first name shown on a child's group; ["عبد", "الرحمن"] when the first name is a compound "عبد ...". */
export function nameLines(name: string): string[] {
  const words = name.normalize('NFC').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['•'];
  if (words[0] === 'عبد' && words.length > 1) return [words[0]!, words[1]!];
  return [words[0]!];
}

interface Fit {
  font: Font;
  text: string;
  /** the centre the INK is placed on */
  cx: number;
  cy: number;
  size: number;
  /** ink limits at the final size */
  maxW: number;
  maxH: number;
  fill: string;
}

/** The largest size <= `size` whose ink fits the limits. */
function fitSize(m: Ink, size: number, maxW: number, maxH: number): number {
  return Math.min(size, (maxH / m.height) * 100, (maxW / m.width) * 100);
}

function textAt(measure: Measure, f: Fit, size = fitSize(measure(f.font, f.text), f.size, f.maxW, f.maxH)): string {
  const m = measure(f.font, f.text);
  const k = size / 100;
  // origin so that the scaled ink box is centred on (cx, cy)
  const x = f.cx - (m.x + m.width / 2) * k;
  const y = f.cy - (m.y + m.height / 2) * k;
  return `<text x="${n(x)}" y="${n(y)}" font-family="${FONT_FAMILY[f.font]}" font-weight="700" font-size="${n(size)}" fill="${f.fill}" xml:space="preserve">${escapeXml(f.text)}</text>`;
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function wrap(body: string, variant: Variant): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100" data-variant="${variant}">` +
    `<defs><clipPath id="c"><circle cx="50" cy="50" r="50"/></clipPath></defs><g clip-path="url(#c)">${body}</g></svg>`
  );
}

function star(spec: Extract<AvatarSpec, { design: 'star' }>, variant: Variant, measure: Measure): string {
  const L = variant === 'large';
  const dots = L
    ? Array.from({ length: 8 }, (_, k) => {
        const a = ((k * 45 + 22.5) * Math.PI) / 180;
        return `<circle cx="${n(50 + 40.5 * Math.cos(a))}" cy="${n(50 + 40.5 * Math.sin(a))}" r="1" fill="${BRAND.gold}"/>`;
      }).join('')
    : '';
  const body =
    `<circle cx="50" cy="50" r="50" fill="${spec.colour}"/>` +
    ring(variant) +
    (L
      ? star8(50, 50, 39, `fill="none" stroke="${BRAND.gold}" stroke-width="1.2"`) +
        star8(50, 50, 35, `fill="${BRAND.ivory}" fill-opacity="0.14" stroke="${BRAND.gold}" stroke-width="0.5"`) +
        dots
      : star8(50, 50, 38, `fill="${BRAND.ivory}" fill-opacity="0.16" stroke="${BRAND.gold}" stroke-width="2.2"`)) +
    textAt(measure, { font: 'amiri', text: initialOf(spec.name), cx: 50, cy: 50, size: L ? 40 : 46, maxW: 60, maxH: L ? 30 : 36, fill: BRAND.ivory });
  return wrap(body, variant);
}

function child(spec: Extract<AvatarSpec, { design: 'child' }>, variant: Variant, measure: Measure): string {
  const L = variant === 'large';
  const lines = nameLines(spec.name);
  const maxW = L ? 64 : 76;
  const limitH = L ? 30 : 40;
  let text: string;
  if (lines.length === 1) {
    text = textAt(measure, { font: 'aref', text: lines[0]!, cx: 50, cy: 50, size: 40, maxW, maxH: limitH, fill: BRAND.ivory });
  } else {
    // Two lines at one shared size, each line within 0.72 x the limit, centred at 50 -/+ 0.58 x line limit.
    const lineH = 0.72 * limitH;
    const size = Math.min(...lines.map((t) => fitSize(measure('aref', t), 40, maxW, lineH)));
    const dy = 0.58 * lineH;
    text = lines.map((t, i) => textAt(measure, { font: 'aref', text: t, cx: 50, cy: i === 0 ? 50 - dy : 50 + dy, size: 40, maxW, maxH: lineH, fill: BRAND.ivory }, size)).join('');
  }
  const mark =
    L && lines.length === 1
      ? star8(50, 25, 4.2, `fill="${BRAND.gold}"`) + `<path d="M30 72 H70" stroke="${BRAND.gold}" stroke-width="0.8" fill="none"/>`
      : '';
  const body =
    `<circle cx="50" cy="50" r="50" fill="${spec.colour}"/>` +
    star8(50, 50, 47, `fill="${BRAND.ivory}" fill-opacity="0.10"`) +
    ring(variant) +
    mark +
    text;
  return wrap(body, variant);
}

/**
 * A family group (more than one child): the same Shamsa, with a fixed emblem in place of any letter -- three interlaced
 * eight-point stars. It depends on nothing but the colour, so it never changes when a child is added or removed.
 */
function family(spec: Extract<AvatarSpec, { design: 'family' }>, variant: Variant): string {
  const L = variant === 'large';
  const R = L ? 17 : 19;
  const off = L ? 12 : 12.5;
  const stars = [-90, 30, 150]
    .map((deg) => {
      const a = (deg * Math.PI) / 180;
      return star8(50 + off * Math.cos(a), 50 + off * Math.sin(a), R, `fill="${BRAND.ivory}" fill-opacity="${L ? 0.16 : 0.2}" stroke="${BRAND.gold}" stroke-width="${L ? 1.1 : 2.4}" stroke-linejoin="round"`);
    })
    .join('');
  const body =
    `<circle cx="50" cy="50" r="50" fill="${spec.colour}"/>` +
    star8(50, 50, 47, `fill="${BRAND.ivory}" fill-opacity="0.10"`) +
    ring(variant) +
    stars +
    `<circle cx="50" cy="50" r="${L ? 2.2 : 3.2}" fill="${BRAND.ivory}"/>`;
  return wrap(body, variant);
}

function teacher(spec: Extract<AvatarSpec, { design: 'teacher' }>, variant: Variant, measure: Measure): string {
  const L = variant === 'large';
  const count = L ? 48 : 24;
  const rays = Array.from({ length: count }, (_, i) => {
    const a = ((-90 + (i * 360) / count) * Math.PI) / 180;
    const r2 = i % 2 === 0 ? 45 : 40;
    return `M${n(50 + 33 * Math.cos(a))} ${n(50 + 33 * Math.sin(a))}L${n(50 + r2 * Math.cos(a))} ${n(50 + r2 * Math.sin(a))}`;
  }).join('');
  const body =
    `<circle cx="50" cy="50" r="50" fill="${BRAND.teal}"/>` +
    `<path d="${rays}" fill="none" stroke="${BRAND.gold}" stroke-width="${L ? 0.9 : 2.4}" stroke-linecap="round"/>` +
    (L ? `<circle cx="50" cy="50" r="46.5" fill="none" stroke="${BRAND.gold}" stroke-width="0.6"/>` : '') +
    `<circle cx="50" cy="50" r="31" fill="${BRAND.tealDark}" stroke="${BRAND.gold}" stroke-width="${L ? 1.4 : 2.6}"/>` +
    (L ? `<circle cx="50" cy="50" r="28" fill="none" stroke="${BRAND.gold}" stroke-width="0.5"/>` : '') +
    textAt(measure, { font: 'amiri', text: initialOf(spec.name), cx: 50, cy: 50, size: L ? 34 : 40, maxW: 40, maxH: L ? 26 : 30, fill: BRAND.ivory });
  return wrap(body, variant);
}

function parent(spec: Extract<AvatarSpec, { design: 'parent' }>, variant: Variant, measure: Measure): string {
  const L = variant === 'large';
  const body =
    `<circle cx="50" cy="50" r="50" fill="${BRAND.ivory}"/>` +
    ring(variant, BRAND.goldDark) +
    textAt(measure, { font: 'amiri', text: initialOf(spec.name), cx: 50, cy: 50, size: L ? 40 : 46, maxW: 60, maxH: L ? 32 : 38, fill: BRAND.teal });
  return wrap(body, variant);
}

/** The official logo centred on ivory, inside a 1.5% gold-dark inner ring. `logoDataUri` is the transparent PNG. */
function logo(variant: Variant, logoDataUri: string, aspect: number): string {
  const w = 62;
  const h = w / aspect;
  const body =
    `<circle cx="50" cy="50" r="50" fill="${BRAND.ivory}"/>` +
    `<circle cx="50" cy="50" r="48.25" fill="none" stroke="${BRAND.goldDark}" stroke-width="1.5"/>` +
    `<image x="${n(50 - w / 2)}" y="${n(50 - h / 2)}" width="${w}" height="${n(h)}" href="${logoDataUri}" preserveAspectRatio="xMidYMid meet"/>`;
  return wrap(body, variant);
}

export interface DesignAssets {
  measure: Measure;
  logoDataUri: string;
  logoAspect: number;
}

export function buildSvg(spec: AvatarSpec, variant: Variant, assets: DesignAssets): string {
  switch (spec.design) {
    case 'star':
      return star(spec, variant, assets.measure);
    case 'child':
      return child(spec, variant, assets.measure);
    case 'family':
      return family(spec, variant);
    case 'teacher':
      return teacher(spec, variant, assets.measure);
    case 'parent':
      return parent(spec, variant, assets.measure);
    case 'logo':
      return logo(variant, assets.logoDataUri, assets.logoAspect);
  }
}
