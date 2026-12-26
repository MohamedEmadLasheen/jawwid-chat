import { isWebp, STICKER_LIBRARY_MAX_BYTES } from './sticker.service';

/**
 * PD-90: the sticker library import. The artwork arrives as a folder of WebP files plus a list; this is the pure part
 * (parse, validate, plan). It writes nothing. `cli/import-stickers.ts` stores the files and rows from the plan.
 *
 * LIST (JSON, or CSV with the same column names):
 *   stickers: id (text: "18", "18-f", "18-b"), section (name), order (number), text (Arabic), version (boy|girl|both),
 *             audience, style
 *   shapes:   id, name, text_x, text_y, text_w, text_h (fractions 0..1), text_color (#RRGGBB), order
 * FILES: <folder>/<id>.webp for each sticker (512x512 transparent, up to 100 KB); optional small previews in
 *        <folder>/thumbs/<id>.webp; <folder>/shapes/<id>.webp for each shape.
 */
export interface ListSticker {
  id: string;
  section: string;
  order: number;
  text: string | null;
  version: 'boy' | 'girl' | 'both';
  audience: string | null;
  style: string | null;
}
export interface ListShape {
  id: string;
  name: string | null;
  textX: number;
  textY: number;
  textW: number;
  textH: number;
  textColor: string;
  order: number;
}
export interface StickerList {
  stickers: ListSticker[];
  shapes: ListShape[];
}

export const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** A minimal CSV reader (quotes, commas inside quotes, doubled quotes). Enough for a spreadsheet export. */
export function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  const head = (rows.shift() ?? []).map((h) => h.trim().toLowerCase());
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

export interface Problem { id: string; problem: string }

/** Turn the raw list (JSON object or CSV rows of stickers) into a validated one. Problems are listed, never thrown. */
export function parseList(raw: unknown): { list: StickerList; problems: Problem[] } {
  const problems: Problem[] = [];
  const obj = (Array.isArray(raw) ? { stickers: raw } : raw) as { stickers?: unknown[]; shapes?: unknown[] };
  const stickers: ListSticker[] = [];
  const seen = new Set<string>();
  for (const [index, r] of ((obj?.stickers ?? []) as Array<Record<string, unknown>>).entries()) {
    const id = String(r?.id ?? '').trim();
    const label = id || `#${index + 1}`;
    if (!ID_PATTERN.test(id)) { problems.push({ id: label, problem: 'id must be letters, digits, . _ - (up to 64)' }); continue; }
    if (seen.has(id)) { problems.push({ id, problem: 'id appears twice in the list' }); continue; }
    seen.add(id);
    const section = String(r.section ?? '').trim();
    if (!section) { problems.push({ id, problem: 'section is missing' }); continue; }
    const version = String(r.version ?? 'both').trim().toLowerCase() || 'both';
    if (!['boy', 'girl', 'both'].includes(version)) { problems.push({ id, problem: `version "${version}" is not boy, girl or both` }); continue; }
    const order = Number(r.order ?? index);
    if (!Number.isFinite(order)) { problems.push({ id, problem: 'order is not a number' }); continue; }
    const text = String(r.text ?? '').trim();
    stickers.push({
      id, section, order, text: text || null, version: version as ListSticker['version'],
      audience: String(r.audience ?? '').trim() || null, style: String(r.style ?? '').trim() || null,
    });
  }
  const shapes: ListShape[] = [];
  for (const r of ((obj?.shapes ?? []) as Array<Record<string, unknown>>)) {
    const id = String(r?.id ?? '').trim();
    const [x, y, w, h] = [r.text_x, r.text_y, r.text_w, r.text_h].map(Number);
    const color = String(r.text_color ?? '#000000').trim();
    if (!ID_PATTERN.test(id) || seen.has(`shape:${id}`)) { problems.push({ id: id || '(shape)', problem: 'shape id is missing, invalid or repeated' }); continue; }
    seen.add(`shape:${id}`);
    if (![x, y, w, h].every((n) => Number.isFinite(n)) || x! < 0 || y! < 0 || w! <= 0 || h! <= 0 || x! + w! > 1.0001 || y! + h! > 1.0001) {
      problems.push({ id, problem: 'the text area must be fractions of the picture (0..1) and inside it' }); continue;
    }
    if (!/^#[0-9A-Fa-f]{6}$/.test(color)) { problems.push({ id, problem: 'text_color must be #RRGGBB' }); continue; }
    shapes.push({ id, name: String(r.name ?? '').trim() || null, textX: x!, textY: y!, textW: w!, textH: h!, textColor: color, order: Number(r.order ?? shapes.length) || 0 });
  }
  return { list: { stickers, shapes }, problems };
}

export interface ExistingSticker { libraryKey: string; sectionName: string | null; sortOrder: number; text: string | null; version: string | null; audience: string | null; style: string | null; byteSize: number }

export type Action = 'create' | 'update' | 'unchanged';
export interface PlanItem { id: string; action: Action; changes: string[] }

/**
 * What a run would do, comparing the list (and the files' sizes) with what is stored. Re-running the same input gives
 * `unchanged` for everything: the import updates by id and never duplicates. Stickers stored but absent from the list are
 * REPORTED, never removed.
 */
export function planImport(
  list: StickerList,
  files: ReadonlyMap<string, { bytes: Buffer }>,
  existing: ReadonlyMap<string, ExistingSticker>,
): { items: PlanItem[]; problems: Problem[]; missingFromList: string[] } {
  const problems: Problem[] = [];
  const items: PlanItem[] = [];
  for (const s of list.stickers) {
    const file = files.get(s.id);
    if (!file) { problems.push({ id: s.id, problem: `file ${s.id}.webp is missing` }); continue; }
    if (file.bytes.length > STICKER_LIBRARY_MAX_BYTES) { problems.push({ id: s.id, problem: `file is ${file.bytes.length} bytes; the limit is ${STICKER_LIBRARY_MAX_BYTES}` }); continue; }
    if (!isWebp(file.bytes.subarray(0, 16))) { problems.push({ id: s.id, problem: 'file is not a WebP picture' }); continue; }
    const have = existing.get(s.id);
    if (!have) { items.push({ id: s.id, action: 'create', changes: [] }); continue; }
    const changes: string[] = [];
    if (have.sectionName !== s.section) changes.push('section');
    if (have.sortOrder !== s.order) changes.push('order');
    if ((have.text ?? null) !== s.text) changes.push('text');
    if ((have.version ?? null) !== s.version) changes.push('version');
    if ((have.audience ?? null) !== s.audience) changes.push('audience');
    if ((have.style ?? null) !== s.style) changes.push('style');
    if (have.byteSize !== file.bytes.length) changes.push('picture');
    items.push({ id: s.id, action: changes.length ? 'update' : 'unchanged', changes });
  }
  const listed = new Set(list.stickers.map((s) => s.id));
  return { items, problems, missingFromList: [...existing.keys()].filter((k) => !listed.has(k)).sort() };
}
