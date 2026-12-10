/**
 * PD-63 stage 2: the reasons an absence, an apology and a counting decision are filed under are DATA -- chat.lesson_reason,
 * read by LessonReasonService. No source file may keep its own list of them, its own words for one, or a database CHECK on
 * them (the old ones were dropped by 20261210110000). This fails the day a reason list appears in code again.
 *
 * (Other fixed lists -- why a child is transferred or suspended -- are a different feature and not covered here.)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const API = join(__dirname, '..', '..', '..');
const REPO = join(API, '..', '..');
const SEED_MIGRATION = '20261210110000_chat_lesson_reasons.sql';

function files(dir: string, ext: RegExp, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files(path, ext, out);
    else if (ext.test(name)) out.push(path);
  }
  return out;
}
const read = (p: string) => readFileSync(p, 'utf8');
const rel = (p: string) => relative(REPO, p);

/** Every code the seed carries, read from the seed itself: the guard knows no list of its own. */
const SEED = read(join(REPO, 'supabase', 'migrations', SEED_MIGRATION));
const SEEDED_CODES = [...new Set([...SEED.matchAll(/^\s*\('(?:absence|counting)',\s*'(?:student|teacher|supervisor)',\s*'([a-z_]+)'/gm)].map((m) => m[1]))];
const SEEDED_ARABIC = [...SEED.matchAll(/^\s*\('(?:absence|counting)',\s*'[a-z]+',\s*'[a-z_]+',\s*'([^']+)'/gm)].map((m) => m[1]).filter((w) => w !== 'أخرى');

const sources = files(join(API, 'src'), /\.ts$/);

describe('the seed is read correctly (so the guard below is not vacuous)', () => {
  it('finds the student, teacher and counting codes', () => {
    for (const c of ['illness', 'travel', 'exams', 'family', 'internet', 'emergency', 'technical_problem', 'goodwill', 'report_completed']) {
      expect(SEEDED_CODES).toContain(c);
    }
    expect(SEEDED_ARABIC.length).toBeGreaterThan(15);
  });
});

describe('no reason list in code', () => {
  it('no source file lists two or more reason codes in one array, set or union', () => {
    const quoted = SEEDED_CODES.map((c) => `'${c}'`);
    const offenders: string[] = [];
    for (const f of sources) {
      for (const line of read(f).split('\n')) {
        if (line.trim().startsWith('//') || line.trim().startsWith('*')) continue;
        if (quoted.filter((q) => line.includes(q)).length >= 2 && /[[(|]/.test(line)) offenders.push(`${rel(f)}: ${line.trim().slice(0, 90)}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('the old lists and their label tables are gone, under any name', () => {
    const names = /\b(EXCUSE_CATEGORIES|COUNT_REASONS|COUNT_REASON_LABELS|ExcuseCategory|excuseCategoryLabel|countReasonLabel|excuseCategoryField)\b/;
    const offenders = sources.filter((f) => names.test(read(f))).map(rel);
    expect(offenders).toEqual([]);
  });

  it('no source file keeps the words of a reason (the table has them)', () => {
    const offenders: string[] = [];
    for (const f of sources) {
      const text = read(f);
      for (const w of SEEDED_ARABIC) if (text.includes(`'${w}'`) || text.includes(`"${w}"`)) offenders.push(`${rel(f)}: ${w}`);
    }
    expect(offenders).toEqual([]);
  });

  it('no migration after the seed puts a CHECK back on the reason columns', () => {
    const dir = join(REPO, 'supabase', 'migrations');
    const later = readdirSync(dir).filter((n) => n > SEED_MIGRATION && n.endsWith('.sql'));
    // Why a child's study is paused or stopped (chat.learner_suspension.reason_code) is a different feature, as the header says:
    // its CHECK list is allowed, and only its statements are set aside here.
    const withoutSuspensions = (sql: string) => sql.split(';').filter((stmt) => !/learner_suspension/i.test(stmt)).join(';');
    const offenders = later.filter((n) => /check\s*\(\s*(excuse_category|reason_code)\s+in\s*\(/i.test(withoutSuspensions(read(join(dir, n)))));
    expect(offenders).toEqual([]);
  });

  it('the cards read words from the payload the table filled, and the one reader is LessonReasonService', () => {
    const card = read(join(API, 'src', 'lessons', 'lesson-card.ts'));
    expect(card).toMatch(/reasonLabelAr/);
    const readers = sources.filter((f) => /\blessonReason\./.test(read(f))).map(rel);
    expect(readers).toEqual([rel(join(API, 'src', 'lessons', 'lesson-reason.service.ts'))]);
  });
});
