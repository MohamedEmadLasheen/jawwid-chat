import { CommError, CommErrorCode } from '@platform/errors';
import { MAX_VIEWS, MAX_NAME, parseNewView, parseImport, parseRename, sameContent } from '../../../src/schedule-views/schedule-view-rules';

const ok = { name: 'Hourly only', view: 'day', lists: { categories: ['hourly'] }, scalars: { timeFrom: '09:00' } };
const code = (fn: () => unknown): string | null => {
  try { fn(); return null; } catch (e) { return e instanceof CommError ? `${e.code}:${e.status}` : 'other'; }
};

describe('saved schedule filters: validation', () => {
  it('accepts what the web saves today and trims the name', () => {
    expect(parseNewView({ ...ok, name: '  Hourly only ' })).toEqual({ name: 'Hourly only', view: 'day', lists: { categories: ['hourly'] }, scalars: { timeFrom: '09:00' }, clientKey: null });
  });
  it('the limits are the web\'s: a name of 40, 50 views', () => {
    expect(MAX_NAME).toBe(40);
    expect(MAX_VIEWS).toBe(50);
    expect(code(() => parseNewView({ ...ok, name: 'x'.repeat(40) }))).toBeNull();
    expect(code(() => parseNewView({ ...ok, name: 'x'.repeat(41) }))).toBe(`${CommErrorCode.SCHEDULE_VIEW_INVALID}:400`);
    expect(code(() => parseNewView({ ...ok, name: '   ' }))).toBe(`${CommErrorCode.SCHEDULE_VIEW_INVALID}:400`);
  });
  it('refuses an unknown view kind, filter name, list shape, scalar type and extra field', () => {
    for (const bad of [
      { ...ok, view: 'year' },
      { ...ok, lists: { colour: ['x'] } },
      { ...ok, lists: { categories: 'hourly' } },
      { ...ok, lists: { categories: [1] } },
      { ...ok, lists: { categories: Array.from({ length: 201 }, (_, i) => `t${i}`) } },
      { ...ok, scalars: { timeFrom: 9 } },
      { ...ok, scalars: { nope: '1' } },
      { ...ok, date: '2026-10-26' },
      null,
      'x',
    ]) expect(code(() => parseNewView(bad))).toBe(`${CommErrorCode.SCHEDULE_VIEW_INVALID}:400`);
  });
  it('keeps a client key for the move-up and bounds it', () => {
    expect(parseNewView({ ...ok, clientKey: 'v-abc' }).clientKey).toBe('v-abc');
    expect(code(() => parseNewView({ ...ok, clientKey: 'k'.repeat(65) }))).toBe(`${CommErrorCode.SCHEDULE_VIEW_INVALID}:400`);
  });
  it('rename takes a name and nothing else', () => {
    expect(parseRename({ name: ' New ' })).toBe('New');
    expect(code(() => parseRename({}))).toBe(`${CommErrorCode.SCHEDULE_VIEW_INVALID}:400`);
    expect(code(() => parseRename({ name: 'a', view: 'day' }))).toBe(`${CommErrorCode.SCHEDULE_VIEW_INVALID}:400`);
  });
  it('import: up to 50, each needs a client key; one bad entry is reported, never fails the rest', () => {
    const r = parseImport({ views: [{ ...ok, clientKey: 'a' }, { ...ok, clientKey: 'b', view: 'year' }, { ...ok, clientKey: 'c', name: 'Other' }] });
    expect(r.valid.map((v) => v.clientKey)).toEqual(['a', 'c']);
    expect(r.invalid).toEqual(['b']);
    expect(code(() => parseImport({ views: Array.from({ length: 51 }, (_, i) => ({ ...ok, clientKey: `k${i}` })) }))).toBe(`${CommErrorCode.SCHEDULE_VIEW_INVALID}:400`);
    expect(code(() => parseImport({ views: 'x' }))).toBe(`${CommErrorCode.SCHEDULE_VIEW_INVALID}:400`);
  });
  it('the same content is the same view, whatever the key order or an empty list', () => {
    const a = parseNewView(ok);
    const b = parseNewView({ scalars: { timeFrom: '09:00' }, lists: { categories: ['hourly'], teacherIds: [] }, view: 'day', name: 'Hourly only' });
    expect(sameContent(a, b)).toBe(true);
    expect(sameContent(a, parseNewView({ ...ok, view: 'week' }))).toBe(false);
  });
});
