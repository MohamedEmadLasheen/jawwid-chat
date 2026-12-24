import { parseArgs } from '../../../src/cli/import-stickers';
import { parseCsv, parseList, planImport, type ExistingSticker } from '../../../src/communication/stickers/sticker-import';
import { isWebp, stickerGroup, STICKER_MAX_BYTES } from '../../../src/communication/stickers/sticker.service';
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

  it('refuses a missing file, a file over 100 KB, and a file that is not WebP', () => {
    const plan = planImport(list, new Map([['1', { bytes: webp(STICKER_MAX_BYTES) }], ['2', { bytes: Buffer.from('<svg/>') }]]), new Map());
    expect(plan.problems.map((p) => p.id)).toEqual(['1', '2']);
    expect(planImport(list, new Map(), new Map()).problems).toHaveLength(2);
    expect(isWebp(webp())).toBe(true);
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
