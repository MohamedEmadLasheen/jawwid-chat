import { parseArgs } from '../../../src/cli/import-stickers';
import { parseCsv, parseList, planImport, type ExistingSticker } from '../../../src/communication/stickers/sticker-import';
import { isWebp, stickerGroup, STICKER_LIBRARY_MAX_BYTES, STICKER_MAX_BYTES } from '../../../src/communication/stickers/sticker.service';
import { messagePreview } from '../../../src/communication/notifications/push-details';

const webp = (n = 100) => Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(n)]);
const sticker = (id: string, extra: Record<string, unknown> = {}) => ({ id, section: 'عام', order: 1, text: 'مبروك', version: 'both', audience: 'all', style: 'plain', ...extra });

describe('sticker import: the list', () => {
  it('reads ids like 18, 18-f, 18-b and groups the boy and girl versions', () => {
    const { list, problems } = parseList({ stickers: [sticker('18'), sticker('18-f', { version: 'girl' }), sticker('18-b', { version: 'boy' })] });
    expect(problems).toEqual([]);
    expect(list.stickers.map((s) => s.id)).toEqual(['18', '18-f', '18-b']);
    expect(stickerGroup('18-f')).toBe('18');
    expect(stickerGroup('18-b')).toBe('18');
    expect(stickerGroup('18')).toBe('18');
  });

  it('pairs the animated boy and girl versions, and never merges them with the still ones', () => {
    expect(stickerGroup('18-a')).toBe('18-a');
    expect(stickerGroup('18-b-a')).toBe('18-a');
    expect(stickerGroup('18-f-a')).toBe('18-a');
    expect(stickerGroup('18-b-f-a')).toBe('18-b-a'); // pairs with its own still twin's group, 18-b-f -> 18-b
    expect(stickerGroup('18-b-f')).toBe('18-b');
    expect(stickerGroup('badge-juz-21-a')).toBe('badge-juz-21-a');
    expect(stickerGroup('18-a')).not.toBe(stickerGroup('18'));
    expect(stickerGroup(null)).toBeNull();
  });

  it('names every problem and skips only that row: a repeated id, a bad version, a missing section, a bad order', () => {
    const { list, problems } = parseList({ stickers: [sticker('a'), sticker('a'), sticker('b', { version: 'kid' }), sticker('c', { section: '' }), sticker('d', { order: 'x' }), sticker('../e')] });
    expect(list.stickers.map((s) => s.id)).toEqual(['a']);
    expect(problems.map((p) => p.id).sort()).toEqual(['../e', 'a', 'b', 'c', 'd']);
  });

  it('reads a CSV export with quoted commas and Arabic', () => {
    const rows = parseCsv('\uFEFFid,section,order,text,version,audience,style\n18,"عام, أول",1,"قال ""تمام""",both,all,plain\n');
    expect(rows).toEqual([{ id: '18', section: 'عام, أول', order: '1', text: 'قال "تمام"', version: 'both', audience: 'all', style: 'plain' }]);
    expect(parseList({ stickers: rows }).problems).toEqual([]);
  });

  it('reads the empty shapes list: text area as fractions, text colour #RRGGBB', () => {
    const ok = parseList({ stickers: [], shapes: [{ id: 'cloud', text_x: 0.1, text_y: 0.2, text_w: 0.8, text_h: 0.5, text_color: '#112233' }] });
    expect(ok.problems).toEqual([]);
    expect(ok.list.shapes[0]).toMatchObject({ id: 'cloud', textW: 0.8, textColor: '#112233' });
    const bad = parseList({ stickers: [], shapes: [{ id: 'a', text_x: 0.5, text_y: 0, text_w: 0.9, text_h: 0.5 }, { id: 'b', text_x: 0, text_y: 0, text_w: 1, text_h: 1, text_color: 'red' }] });
    expect(bad.problems.map((p) => p.id)).toEqual(['a', 'b']);
  });
});

describe('sticker import: the plan (safe to re-run, updates by id, dry run)', () => {
  const list = parseList({ stickers: [sticker('1'), sticker('2')] }).list;
  const files = new Map([['1', { bytes: webp() }], ['2', { bytes: webp() }]]);
  const stored = (id: string, extra: Partial<ExistingSticker> = {}): [string, ExistingSticker] =>
    [id, { libraryKey: id, sectionName: 'عام', sortOrder: 1, text: 'مبروك', version: 'both', audience: 'all', style: 'plain', byteSize: webp().length, ...extra }];

  it('a new library creates everything', () => {
    expect(planImport(list, files, new Map()).items.map((i) => i.action)).toEqual(['create', 'create']);
  });

  it('running it again changes nothing', () => {
    expect(planImport(list, files, new Map([stored('1'), stored('2')])).items.map((i) => i.action)).toEqual(['unchanged', 'unchanged']);
  });

  it('updates by id and says what changed; stickers missing from the list are reported, never removed', () => {
    const plan = planImport(list, files, new Map([stored('1', { text: 'قديم', sortOrder: 5 }), stored('2'), stored('old')]));
    expect(plan.items[0]).toEqual({ id: '1', action: 'update', changes: ['order', 'text'] });
    expect(plan.missingFromList).toEqual(['old']);
  });

  it('refuses a missing file, a library file over 500 KB, and a file that is not WebP', () => {
    const plan = planImport(list, new Map([['1', { bytes: webp(STICKER_LIBRARY_MAX_BYTES) }], ['2', { bytes: Buffer.from('<svg/>') }]]), new Map());
    expect(plan.problems.map((p) => p.id)).toEqual(['1', '2']);
    expect(planImport(list, new Map(), new Map()).problems).toHaveLength(2);
    expect(isWebp(webp())).toBe(true);
  });

  it('the two size limits: a library file may be up to 500 KB, a sticker a person makes stays at 100 KB', () => {
    expect(STICKER_MAX_BYTES).toBe(100 * 1024);
    expect(STICKER_LIBRARY_MAX_BYTES).toBe(500 * 1024);
    const header = webp(0).length;
    const fits = (n: number) => planImport(list, new Map([['1', { bytes: webp(n - header) }], ['2', { bytes: webp() }]]), new Map()).problems.length === 0;
    expect(fits(STICKER_MAX_BYTES + 1)).toBe(true); // over the made-sticker limit, fine for the library
    expect(fits(STICKER_LIBRARY_MAX_BYTES)).toBe(true);
    expect(fits(STICKER_LIBRARY_MAX_BYTES + 1)).toBe(false);
  });

  it('an animated sticker beside its still twin: same section, same place, a re-run changes nothing', () => {
    const both = parseList({ stickers: [sticker('18', { order: 18 }), sticker('18-a', { order: 18 })] }).list;
    const bytes = new Map([['18', { bytes: webp() }], ['18-a', { bytes: webp(300 * 1024) }]]);
    const first = planImport(both, bytes, new Map([stored('18', { sortOrder: 18 })]));
    expect(first.problems).toEqual([]);
    expect(first.items).toEqual([{ id: '18', action: 'unchanged', changes: [] }, { id: '18-a', action: 'create', changes: [] }]);
    const again = planImport(both, bytes, new Map([stored('18', { sortOrder: 18 }), stored('18-a', { sortOrder: 18, byteSize: 300 * 1024 + webp(0).length })]));
    expect(again.items.map((i) => i.action)).toEqual(['unchanged', 'unchanged']);
  });

  it('the command is a dry run unless --write, which needs --target', () => {
    expect(parseArgs(['--folder', 'x']).write).toBe(false);
    expect(parseArgs(['--folder', 'x', '--write', '--target', 'h:1/d']).write).toBe(true);
    expect(() => parseArgs([])).toThrow();
    expect(() => parseArgs(['--folder', 'x', '--bogus'])).toThrow();
  });
});

describe('push words', () => {
  it('a sticker is "ستيكر" in a push whatever its words say', () => {
    expect(messagePreview({ type: 'image', body: 'مبروك', sticker: true, attachment: { kind: 'image' } })).toBe('ستيكر');
    expect(messagePreview({ type: 'image', body: null, attachment: { kind: 'image' } })).toBe('صورة');
  });
});
