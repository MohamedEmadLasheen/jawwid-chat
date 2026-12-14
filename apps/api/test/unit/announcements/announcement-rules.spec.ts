/**
 * PD-72 announcements: the pure rules. No database.
 *   A. the message: both languages, lengths, link kinds (typed, never a URL)
 *   B. the audience: exactly the Stories segment rules, with this feature's error code
 *   C. the estimate's counting
 *   D. who may send: the super admin (org) or a supervisor (supervisor scope); who may read (an authz method)
 *   E. the catalog: always category announcement, never marketing, never a URL
 */
import { CommError, CommErrorCode } from '@platform/errors';
import { catalogEntry } from '@communication/notifications/notification-catalog';
import {
  BODY_MAX,
  LINK_KINDS,
  TITLE_MAX,
  countEstimate,
  parseAudience,
  parseIdempotencyKey,
  parseMessage,
  parseSavedName,
  parseSegmentCreate,
  parseSegmentUpdate,
  parseTemplateCreate,
  parseTemplateUpdate,
  textFor,
} from '@communication/announcements/announcement-rules';
import { academicStaff, admin, authzWithOnDuty, financeStaff, manager, parent, teacher } from '../../support/fixtures';

const ok = {
  title: { ar: 'عنوان', en: 'Title' },
  body: { ar: 'نص', en: 'Body' },
};
const codeOf = (fn: () => unknown): string | null => {
  try { fn(); return null; } catch (e) { return e instanceof CommError ? e.code : 'other'; }
};

describe('A. the message', () => {
  it('accepts both languages and trims; the link defaults to none', () => {
    const m = parseMessage({ title: { ar: '  عنوان ', en: ' T ' }, body: ok.body });
    expect(m.title).toEqual({ ar: 'عنوان', en: 'T' });
    expect(m.linkKind).toBe('none');
  });

  it('accepts Arabic only, English only, or both; the other language stays empty', () => {
    const ar = parseMessage({ title: { ar: 'عنوان' }, body: { ar: 'نص' } });
    expect(ar.title).toEqual({ ar: 'عنوان', en: '' });
    expect(ar.body).toEqual({ ar: 'نص', en: '' });
    const en = parseMessage({ title: { en: 'Title', ar: '  ' }, body: { en: 'Body', ar: null } });
    expect(en.title).toEqual({ ar: '', en: 'Title' });
    expect(en.body).toEqual({ ar: '', en: 'Body' });
    expect(() => parseMessage(ok)).not.toThrow();
  });

  it.each([
    ['nothing written', { title: { ar: '', en: ' ' }, body: {} }],
    ['a language with a title and no body', { title: { ar: 'x' }, body: { en: 'y' } }],
    ['a language with a body and no title', { title: { ar: 'x', en: 'y' }, body: { ar: 'z' } }],
    ['a language that is not text', { title: { ar: 5 }, body: { ar: 'z' } }],
  ])('refuses %s', (_n, raw) => {
    expect(codeOf(() => parseMessage(raw))).toBe(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID);
  });

  it.each([
    ['a missing language', { ...ok, title: { ar: 'x' } }],
    ['a blank language', { ...ok, body: { ar: 'x', en: '   ' } }],
    ['a title over 80', { ...ok, title: { ar: 'x', en: 'y'.repeat(TITLE_MAX + 1) } }],
    ['a body over 300', { ...ok, body: { ar: 'z'.repeat(BODY_MAX + 1), en: 'y' } }],
    ['a third language', { ...ok, title: { ar: 'x', en: 'y', fr: 'z' } }],
    ['no title', { body: ok.body }],
    ['an unknown field', { ...ok, url: 'https://x.test' }],
    ['not an object', 'hello'],
  ])('refuses %s', (_name, raw) => {
    expect(codeOf(() => parseMessage(raw))).toBe(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID);
  });

  it('counts characters, not UTF-16 units (an emoji is one)', () => {
    expect(() => parseMessage({ ...ok, title: { ar: '😀'.repeat(TITLE_MAX), en: 'y' } })).not.toThrow();
    expect(codeOf(() => parseMessage({ ...ok, title: { ar: '😀'.repeat(TITLE_MAX + 1), en: 'y' } }))).toBe(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID);
  });

  it('maps each link kind to an existing ActionKind and refuses an unknown kind or a URL', () => {
    for (const kind of Object.keys(LINK_KINDS)) expect(parseMessage({ ...ok, link: { kind } }).linkKind).toBe(kind);
    expect(LINK_KINDS.open_payments).toBe('view_payments');
    expect(codeOf(() => parseMessage({ ...ok, link: { kind: 'open_everything' } }))).toBe(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID);
    expect(codeOf(() => parseMessage({ ...ok, link: { kind: 'none', url: 'https://x.test' } }))).toBe(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID);
    expect(codeOf(() => parseMessage({ ...ok, link: { kind: 'toString' } }))).toBe(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID);
    expect(codeOf(() => parseMessage({ ...ok, link: 'https://x.test' }))).toBe(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID);
  });

  it('writes each recipient in their language, Arabic when unknown', () => {
    const m = parseMessage(ok);
    expect(textFor(m, 'en')).toEqual({ title: 'Title', body: 'Body' });
    expect(textFor(m, 'ar')).toEqual({ title: 'عنوان', body: 'نص' });
    expect(textFor(m, 'fr')).toEqual({ title: 'عنوان', body: 'نص' });
    expect(textFor(m, null)).toEqual({ title: 'عنوان', body: 'نص' });
  });

  it('a one-language message goes to everyone in that language; a two-language one to each in their own', () => {
    const arOnly = parseMessage({ title: { ar: 'عنوان' }, body: { ar: 'نص' } });
    const enOnly = parseMessage({ title: { en: 'Title' }, body: { en: 'Body' } });
    for (const locale of ['ar', 'en', 'fr', null, undefined]) {
      expect(textFor(arOnly, locale)).toEqual({ title: 'عنوان', body: 'نص' });
      expect(textFor(enOnly, locale)).toEqual({ title: 'Title', body: 'Body' });
    }
  });

  it('the idempotency key is 8 to 128 safe characters', () => {
    expect(parseIdempotencyKey(' abcdefgh ')).toBe('abcdefgh');
    for (const bad of [undefined, 7, 'short', 'x'.repeat(129), 'has space here', 'a/b/c/d/e/f']) {
      expect(codeOf(() => parseIdempotencyKey(bad))).toBe(CommErrorCode.ANNOUNCEMENT_KEY_INVALID);
    }
  });
});

describe('B. the audience (the Stories segment rules)', () => {
  it('accepts the three roles and the family narrowing', () => {
    expect(parseAudience({ who: 'everyone' }).who).toBe('everyone');
    expect(parseAudience({ who: 'teachers', planMonths: [], children: [], countries: [] }).who).toBe('teachers');
    expect(parseAudience({ who: 'families', planMonths: [3, 12], children: [2, 4], countries: ['EG'] })).toEqual({
      who: 'families', planMonths: [3, 12], children: [2, 4], countries: ['EG'],
    });
  });

  it.each([
    ['plan narrows everyone', { who: 'everyone', planMonths: [3] }],
    ['country narrows teachers', { who: 'teachers', countries: ['EG'] }],
    ['children narrow everyone', { who: 'everyone', children: [1] }],
    ['an unknown role', { who: 'staff' }],
    ['a bad plan', { who: 'families', planMonths: [2] }],
    ['a bad country', { who: 'families', countries: ['egypt'] }],
    ['an unknown field', { who: 'families', recipients: ['x'] }],
    ['a recipient list', { who: 'families', actorIds: ['x'] }],
    ['no object', null],
  ])('refuses %s with ANNOUNCEMENT_AUDIENCE_INVALID', (_name, raw) => {
    expect(codeOf(() => parseAudience(raw))).toBe(CommErrorCode.ANNOUNCEMENT_AUDIENCE_INVALID);
  });
});

describe('C. the estimate', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  it('matched -> reachable -> optedIn -> willReceive, and the reasons add up', () => {
    const c = countEstimate({ matchedIds: ids, withDevice: new Set(['a', 'b', 'c']), pushOff: new Set(['b', 'e']), families: 2 });
    expect(c).toEqual({
      matched: 5, reachable: 3, optedIn: 2, willReceive: 2, inboxOnly: 3,
      excluded: { noDevice: 2, optedOut: 1 }, families: 2,
    });
    expect(c.matched).toBe(c.willReceive + c.excluded.noDevice + c.excluded.optedOut);
  });

  it('opting out only counts for people who have a device (the person with no device is noDevice, not optedOut)', () => {
    const c = countEstimate({ matchedIds: ids, withDevice: new Set(), pushOff: new Set(ids), families: 0 });
    expect(c.excluded).toEqual({ noDevice: 5, optedOut: 0 });
    expect(c.willReceive).toBe(0);
    expect(c.inboxOnly).toBe(5);
  });

  it('carries the unknown-country and unknown-plan counts only when asked, and nothing else about anybody', () => {
    const c = countEstimate({ matchedIds: ['a'], withDevice: new Set(['a']), pushOff: new Set(), families: 1, unknownCountry: 4, unknownPlan: 0 });
    expect(c.excluded).toEqual({ noDevice: 0, optedOut: 0, unknownCountry: 4, unknownPlan: 0 });
    expect(JSON.stringify(c)).not.toMatch(/"a"/);
  });
});

describe('D. who may send', () => {
  const authz = authzWithOnDuty();
  const superAdmin = () => admin('super-1', 'super_admin');

  it('the super admin may', () => {
    expect(authz.canSendAnnouncement(superAdmin()).allowed).toBe(true);
  });

  it('nobody else may: admin, coverage, manager, finance, academic, a teacher, a parent', () => {
    for (const actor of [admin(), admin('c-1', 'coverage'), manager(), financeStaff(), academicStaff(), teacher(), parent()]) {
      const d = authz.canSendAnnouncement(actor);
      expect(d.allowed).toBe(false);
      if (!d.allowed) expect(d.code).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
    }
  });

  it('an inactive super admin, or one with no organization, may not', () => {
    expect(authz.canSendAnnouncement({ ...superAdmin(), isActive: false }).allowed).toBe(false);
    expect(authz.canSendAnnouncement({ ...superAdmin(), organizationId: undefined }).allowed).toBe(false);
  });
});

describe('D2. the two-mode scope decision (supervisor is a fact read from the database, never a role)', () => {
  const authz = authzWithOnDuty();
  const superAdmin = () => admin('super-1', 'super_admin');

  it('the super admin is org scope whether or not she supervises anyone', () => {
    expect(authz.announcementSendScope(superAdmin(), false)).toEqual({ allowed: true, scope: 'org' });
    expect(authz.announcementSendScope(superAdmin(), true)).toEqual({ allowed: true, scope: 'org' });
  });

  it('owner 2026-12-14: the Operations / Teachers department manager has his own scope, by the stable department kind', () => {
    expect(authz.announcementSendScope(manager(), false, 'operations')).toEqual({ allowed: true, scope: 'operations_manager' });
    expect(authz.announcementSendScope(manager(), false, 'teachers')).toEqual({ allowed: true, scope: 'teachers_manager' });
    // the manager scope wins over a supervisor one (no union)
    expect(authz.announcementSendScope(manager(), true, 'operations')).toEqual({ allowed: true, scope: 'operations_manager' });
    expect(authz.announcementSendScope(manager(), true, 'teachers')).toEqual({ allowed: true, scope: 'teachers_manager' });
  });

  it('a manager of any other department (sales) is refused, even if he supervises', () => {
    for (const supervises of [false, true]) {
      const d = authz.announcementSendScope(manager(), supervises, 'sales');
      expect(d.allowed).toBe(false);
      if (!d.allowed) expect(d.code).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
    }
  });

  it('a department kind never opens the door for a teacher, a parent, an inactive or org-less actor, or the super admin\'s scope', () => {
    for (const actor of [teacher(), parent(), { ...manager(), isActive: false }, { ...manager(), organizationId: undefined }]) {
      expect(authz.announcementSendScope(actor, false, 'operations').allowed).toBe(false);
    }
    expect(authz.announcementSendScope(superAdmin(), false, 'teachers')).toEqual({ allowed: true, scope: 'org' });
  });

  it('any staff role that supervises someone is supervisor scope; the same role without learners is refused', () => {
    for (const actor of [admin(), admin('c-1', 'coverage'), manager(), financeStaff(), academicStaff()]) {
      expect(authz.announcementSendScope(actor, true)).toEqual({ allowed: true, scope: 'supervisor' });
      const d = authz.announcementSendScope(actor, false);
      expect(d.allowed).toBe(false);
      if (!d.allowed) expect(d.code).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
    }
  });

  it('a teacher or a parent is refused even if the fact were somehow true; an inactive or org-less actor too', () => {
    for (const actor of [teacher(), parent()]) expect(authz.announcementSendScope(actor, true).allowed).toBe(false);
    expect(authz.announcementSendScope({ ...admin(), isActive: false }, true).allowed).toBe(false);
    expect(authz.announcementSendScope({ ...admin(), organizationId: undefined }, true).allowed).toBe(false);
  });

  it('read scope: the super admin sees all, a department manager his department, a supervisor her own, others nothing', () => {
    const none = { supervises: false, managesDepartment: false };
    expect(authz.announcementReadScope(superAdmin(), none)).toEqual({ allowed: true, scope: 'org' });
    expect(authz.announcementReadScope(manager(), { supervises: false, managesDepartment: true })).toEqual({ allowed: true, scope: 'department' });
    expect(authz.announcementReadScope(admin(), { supervises: true, managesDepartment: false })).toEqual({ allowed: true, scope: 'own' });
    for (const actor of [admin(), admin('c-1', 'coverage'), manager(), teacher(), parent()]) {
      const d = authz.announcementReadScope(actor, none);
      expect(d.allowed).toBe(false);
      if (!d.allowed) expect(d.code).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
    }
  });
});

describe('E. the catalog', () => {
  it('announcement_custom is category announcement (never marketing), with the announcement templates', () => {
    const e = catalogEntry(null, 'announcement_custom');
    expect(e.category).toBe('announcement');
    expect(e.inbox).toBe('inbox.announcement_custom');
    expect(e.action).toBeUndefined();
  });

  it('every link kind is a typed action kind, never a URL', () => {
    for (const action of Object.values(LINK_KINDS)) expect(action === null || /^[a-z_]+$/.test(action)).toBe(true);
  });
});

describe('F. phase 2: payType, saved segments, templates', () => {
  const T = { who: 'teachers' };
  it('payType: shift or hourly, teachers only, omitted when absent', () => {
    expect(parseAudience({ ...T, payType: 'shift' })).toEqual({ who: 'teachers', planMonths: [], children: [], countries: [], payType: 'shift' });
    expect(parseAudience({ ...T, payType: 'hourly' }).payType).toBe('hourly');
    expect('payType' in parseAudience(T)).toBe(false);
    expect('payType' in parseAudience({ ...T, payType: null })).toBe(false);
    for (const bad of ['full_shift', 'SHIFT', 3, true, {}]) {
      expect(codeOf(() => parseAudience({ ...T, payType: bad }))).toBe(CommErrorCode.ANNOUNCEMENT_AUDIENCE_INVALID);
    }
    expect(codeOf(() => parseAudience({ who: 'families', payType: 'shift' }))).toBe(CommErrorCode.ANNOUNCEMENT_AUDIENCE_INVALID);
    expect(codeOf(() => parseAudience({ who: 'everyone', payType: 'hourly' }))).toBe(CommErrorCode.ANNOUNCEMENT_AUDIENCE_INVALID);
    expect(codeOf(() => parseAudience({ ...T, amount: 5 }))).toBe(CommErrorCode.ANNOUNCEMENT_AUDIENCE_INVALID);
  });

  it('saved name: trimmed, whitespace collapsed, 1 to 60 characters', () => {
    expect(parseSavedName('  Egypt   plan 3 ')).toBe('Egypt plan 3');
    expect(parseSavedName('ا'.repeat(60))).toHaveLength(60);
    for (const bad of ['', '   ', 'x'.repeat(61), 5, null, undefined]) {
      expect(codeOf(() => parseSavedName(bad))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_INVALID);
    }
  });

  it('segment create/update: a name and a valid filter, nothing else', () => {
    expect(parseSegmentCreate({ name: 'A', audience: { who: 'families', countries: ['EG'] } }).audience.countries).toEqual(['EG']);
    expect(codeOf(() => parseSegmentCreate({ name: 'A', audience: { who: 'nobody' } }))).toBe(CommErrorCode.ANNOUNCEMENT_AUDIENCE_INVALID);
    expect(codeOf(() => parseSegmentCreate({ name: 'A', audience: { who: 'families' }, recipients: ['x'] }))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_INVALID);
    expect(codeOf(() => parseSegmentCreate({ audience: { who: 'families' } }))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_INVALID);
    expect(codeOf(() => parseSegmentUpdate({}))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_INVALID);
    expect(parseSegmentUpdate({ name: 'B' })).toEqual({ name: 'B' });
  });

  it('template: the message rules of parseMessage (one language or both, 80 / 300), name, link kind', () => {
    const t = parseTemplateCreate({ name: 'Ramadan', message: { title: { ar: 'عنوان' }, body: { ar: 'نص' }, link: { kind: 'open_stories' } } });
    expect(t.message.linkKind).toBe('open_stories');
    expect(t.message.title).toEqual({ ar: 'عنوان', en: '' });
    expect(codeOf(() => parseTemplateCreate({ name: 'x', message: { title: { en: 'a'.repeat(TITLE_MAX + 1) }, body: { en: 'b' } } }))).toBe(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID);
    expect(codeOf(() => parseTemplateCreate({ name: 'x', message: { title: { en: 'a' }, body: { en: 'b'.repeat(BODY_MAX + 1) } } }))).toBe(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID);
    expect(codeOf(() => parseTemplateCreate({ name: 'x', message: { title: { en: 'a' }, body: {} } }))).toBe(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID);
    expect(codeOf(() => parseTemplateCreate({ name: 'x', message: { title: { en: 'a' }, body: { en: 'b' }, link: { kind: 'https://x' } } }))).toBe(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID);
    expect(codeOf(() => parseTemplateCreate({ name: 'x', message: ok, audience: {} }))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_INVALID);
    expect(codeOf(() => parseTemplateUpdate({}))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_INVALID);
  });

  it('the estimate carries unknownPayType only when asked for', () => {
    const base = { matchedIds: ['a', 'b'], withDevice: new Set(['a']), pushOff: new Set<string>(), families: 0 };
    expect(countEstimate(base).excluded).toEqual({ noDevice: 1, optedOut: 0 });
    expect(countEstimate({ ...base, unknownPayType: 3 }).excluded.unknownPayType).toBe(3);
  });
});
