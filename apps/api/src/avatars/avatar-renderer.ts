import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { buildSvg, type AvatarSpec, type DesignAssets, type Font, type Ink, type Variant } from './avatar-design';

const ASSETS = join(__dirname, '..', '..', 'assets');
const FONT_FILES = [join(ASSETS, 'fonts', 'Amiri-Bold.ttf'), join(ASSETS, 'fonts', 'ArefRuqaa-Bold.ttf')];
const LOGO_PATH = join(ASSETS, 'brand', 'jawwid-logo.png');

/** Pixel sizes: the large (detailed) variant and the small one. The small one is what a single-slot reader gets. */
export const AVATAR_PX: Record<Variant, number> = { large: 512, small: 144 };

const FONT_OPTIONS = { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: 'Amiri' };
const FAMILY: Record<Font, string> = { amiri: 'Amiri', aref: 'Aref Ruqaa' };

// Ink measuring: the text is drawn at font-size 100 on a canvas and its painted (alpha > 0) pixels are scanned, at 4x so
// the error is a quarter of a pixel at 100 units to the em. Cached: the same text measures the same every time.
const ZOOM = 4;
const CANVAS = { w: 700, h: 400, ox: 250, oy: 250 };
const inkCache = new Map<string, Ink>();

export function measureInk(font: Font, text: string): Ink {
  const key = `${font}\u0000${text}`;
  const hit = inkCache.get(key);
  if (hit) return hit;
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS.w}" height="${CANVAS.h}" viewBox="0 0 ${CANVAS.w} ${CANVAS.h}">` +
    `<text x="${CANVAS.ox}" y="${CANVAS.oy}" font-family="${FAMILY[font]}" font-weight="700" font-size="100" xml:space="preserve">${esc}</text></svg>`;
  const img = new Resvg(svg, { font: FONT_OPTIONS, fitTo: { mode: 'zoom', value: ZOOM } }).render();
  const { width, height, pixels } = img;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixels[(y * width + x) * 4 + 3]! > 8) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) throw new Error(`no ink for ${JSON.stringify(text)} in ${font}: the font has no glyph for it`);
  const ink: Ink = {
    x: minX / ZOOM - CANVAS.ox,
    y: minY / ZOOM - CANVAS.oy,
    width: (maxX + 1 - minX) / ZOOM,
    height: (maxY + 1 - minY) / ZOOM,
  };
  inkCache.set(key, ink);
  return ink;
}

let assets: DesignAssets | null = null;
function loadAssets(): DesignAssets {
  if (assets) return assets;
  const png = readFileSync(LOGO_PATH);
  // PNG IHDR: width at byte 16, height at 20 (big endian)
  const aspect = png.readUInt32BE(16) / png.readUInt32BE(20);
  assets = { measure: measureInk, logoDataUri: `data:image/png;base64,${png.toString('base64')}`, logoAspect: aspect };
  return assets;
}

export function avatarSvg(spec: AvatarSpec, variant: Variant): string {
  return buildSvg(spec, variant, loadAssets());
}

/** The PNG of one avatar. Deterministic: the same spec gives the same bytes. */
export function renderAvatarPng(spec: AvatarSpec, variant: Variant): Buffer {
  const px = AVATAR_PX[variant];
  const r = new Resvg(avatarSvg(spec, variant), { font: FONT_OPTIONS, fitTo: { mode: 'width', value: px } });
  return Buffer.from(r.render().asPng());
}
