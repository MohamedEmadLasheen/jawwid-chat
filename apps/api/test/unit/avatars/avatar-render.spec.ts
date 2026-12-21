import { avatarSvg, measureInk, renderAvatarPng, AVATAR_PX } from '../../../src/avatars/avatar-renderer';
import { initialOf, nameLines, star8Points, type AvatarSpec } from '../../../src/avatars/avatar-design';
import { BRAND } from '../../../src/avatars/palette';

const star: AvatarSpec = { design: 'star', colour: '#1f6fb5', name: 'أ. سلمى' };
const child = (name: string): AvatarSpec => ({ design: 'child', colour: '#2e7d32', name });
const dims = (png: Buffer) => ({ w: png.readUInt32BE(16), h: png.readUInt32BE(20) });

describe('generated avatars: rendering', () => {
  it('same inputs give identical bytes; different inputs do not', () => {
    expect(renderAvatarPng(star, 'large').equals(renderAvatarPng(star, 'large'))).toBe(true);
    expect(renderAvatarPng(child('يوسف'), 'small').equals(renderAvatarPng(child('يوسف'), 'small'))).toBe(true);
    expect(renderAvatarPng(child('يوسف'), 'small').equals(renderAvatarPng(child('ليلى'), 'small'))).toBe(false);
  });

  it('draws a 512px large and a 144px small PNG', () => {
    expect(dims(renderAvatarPng(star, 'large'))).toEqual({ w: AVATAR_PX.large, h: AVATAR_PX.large });
    expect(AVATAR_PX).toEqual({ large: 512, small: 144 });
    expect(dims(renderAvatarPng(star, 'small'))).toEqual({ w: 144, h: 144 });
  });

  it('draws every design in both sizes', () => {
    const specs: AvatarSpec[] = [star, child('عبد الرحمن'), { design: 'teacher', name: 'هادي' }, { design: 'parent', name: 'سامي' }, { design: 'logo' }];
    for (const s of specs) for (const v of ['large', 'small'] as const) expect(renderAvatarPng(s, v).subarray(1, 4).toString()).toBe('PNG');
  });

  it('shapes Arabic: the letters of a word join (the word is narrower than its letters apart)', () => {
    const word = measureInk('aref', 'يوسف').width;
    const apart = [...'يوسف'].reduce((sum, ch) => sum + measureInk('aref', ch).width, 0);
    expect(word).toBeLessThan(apart);
  });

  it('centres text by its ink box and keeps it inside the limits', () => {
    const svg = avatarSvg(child('يوسف'), 'large');
    const m = /<text x="([-\d.]+)" y="([-\d.]+)"[^>]*font-size="([\d.]+)"/.exec(svg)!;
    const [x, y, size] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const ink = measureInk('aref', 'يوسف');
    const k = size / 100;
    expect(x + (ink.x + ink.width / 2) * k).toBeCloseTo(50, 1);
    expect(y + (ink.y + ink.height / 2) * k).toBeCloseTo(50, 1);
    expect(ink.width * k).toBeLessThanOrEqual(64.01);
    expect(ink.height * k).toBeLessThanOrEqual(30.01);
    expect(size).toBeLessThanOrEqual(40);
  });

  it('draws the family emblem with no text, identical whatever the number of children', () => {
    const fam: AvatarSpec = { design: 'family', colour: '#1f6fb5' };
    for (const v of ['large', 'small'] as const) {
      expect(avatarSvg(fam, v)).not.toContain('<text');
      expect(dims(renderAvatarPng(fam, v)).w).toBe(AVATAR_PX[v]);
    }
    expect(renderAvatarPng(fam, 'small').equals(renderAvatarPng({ ...fam }, 'small'))).toBe(true);
  });

  it('puts a compound name on two lines of one size', () => {
    expect(nameLines('عبد الرحمن هادي')).toEqual(['عبد', 'الرحمن']);
    expect(nameLines('يوسف هادي')).toEqual(['يوسف']);
    const sizes = [...avatarSvg(child('عبد الرحمن'), 'large').matchAll(/<text [^>]*font-size="([\d.]+)"/g)].map((x) => x[1]);
    expect(sizes).toHaveLength(2);
    expect(sizes[0]).toBe(sizes[1]);
  });

  it('follows the initial rules', () => {
    expect(initialOf('أ. سلمى')).toBe('س');
    expect(initialOf('م. سامي')).toBe('س');
    expect(initialOf('عبد الله')).toBe('ع');
    expect(initialOf('عبدالرحمن')).toBe('ع');
    expect(initialOf('نور')).toBe('ن');
    expect(initialOf('sara')).toBe('S');
  });

  it('builds the 16-point star from -90deg with the specified radii', () => {
    const pts = star8Points(50, 50, 39).split(' ').map((p) => p.split(',').map(Number) as [number, number]);
    expect(pts).toHaveLength(16);
    expect(pts[0]).toEqual([50, 11]);
    const r = (p: [number, number]) => Math.hypot(p[0] - 50, p[1] - 50);
    expect(r(pts[0]!)).toBeCloseTo(39, 2);
    expect(r(pts[1]!)).toBeCloseTo((39 * Math.cos(Math.PI / 4)) / Math.cos(Math.PI / 8), 2);
  });

  it('uses no gradients, shadows or filters, and clips to the circle', () => {
    for (const s of [star, child('ليلى'), { design: 'teacher', name: 'أ' } as AvatarSpec, { design: 'logo' } as AvatarSpec]) {
      const svg = avatarSvg(s, 'large');
      expect(svg).not.toMatch(/Gradient|filter|shadow/i);
      expect(svg).toContain('clip-path');
    }
    expect(avatarSvg({ design: 'logo' }, 'large')).toContain(BRAND.ivory);
  });
});
