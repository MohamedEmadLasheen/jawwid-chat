/**
 * PD-63: whether a lesson counts (is taken from the package and paid to the teacher) is ONE rule -- chat.lesson_counts.
 * The package balance, the teacher's pay and the statistics read it; none keeps its own list of outcomes.
 *
 * This fails the day any of the three grows a copy again -- a list of `held` and `student_no_show` in code or in a later
 * migration, a pay query that filters on outcomes, or a function that stops reading the rule.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const API = join(__dirname, '..', '..', '..');
const REPO = join(API, '..', '..');
const MIGRATIONS = join(REPO, 'supabase', 'migrations');
/** The ONE migration allowed to spell the rule out: it defines chat.lesson_counts_default (stage 1 spelled it from outcomes; stage 3 from the basis). */
const RULE_MIGRATION = '20261210120000_chat_apology_allowance.sql';

function files(dir: string, ext: RegExp, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files(path, ext, out);
    else if (ext.test(name)) out.push(path);
  }
  return out;
}

/** A list that is exactly the two consuming outcomes, in either order: [...] / (...) / Set([...]). */
const CONSUMING_PAIR = new RegExp(
  [
    // stage 1's rule: the outcomes that consume
    `[[(]\\s*'held'\\s*,\\s*'student_no_show'\\s*[\\])]`,
    `[[(]\\s*'student_no_show'\\s*,\\s*'held'\\s*[\\])]`,
    // stage 3's rule: the bases that consume
    `'unapologised'\\s*,\\s*'apology_over_allowance'`,
    `'apology_over_allowance'\\s*,\\s*'unapologised'`,
  ].join('|'),
);

const read = (path: string) => readFileSync(path, 'utf8');
const src = (rel: string) => read(join(API, 'src', rel));

/** The body of the LAST migration's definition of a function, from `create ... function <name>` to its closing `$$;`. */
function lastDefinition(name: string): { file: string; body: string } {
  let found: { file: string; body: string } | null = null;
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    const text = read(join(MIGRATIONS, file));
    const at = text.search(new RegExp(`create (or replace )?function ${name.replace('.', '\\.')}\\(`, 'i'));
    if (at < 0) continue;
    const open = text.indexOf('$$', at);
    const close = text.indexOf('$$', open + 2);
    found = { file, body: text.slice(at, close + 2) };
  }
  if (!found) throw new Error(`no migration defines ${name}`);
  return found;
}

describe('PD-63: one rule for "this lesson counts"', () => {
  it('no source file keeps its own list of the consuming outcomes', () => {
    const offenders = files(join(API, 'src'), /\.ts$/)
      .filter((f) => CONSUMING_PAIR.test(read(f)))
      .map((f) => relative(REPO, f));
    expect(offenders).toEqual([]);
  });

  it('no migration after the rule\'s own keeps a copy of it', () => {
    const offenders = readdirSync(MIGRATIONS)
      .filter((f) => f.endsWith('.sql') && f > RULE_MIGRATION)
      .filter((f) => CONSUMING_PAIR.test(read(join(MIGRATIONS, f))));
    expect(offenders).toEqual([]);
  });

  it('the rule is defined once: chat.lesson_counts_default spells it, in the PD-63 migration', () => {
    const def = lastDefinition('chat.lesson_counts_default');
    expect(def.file).toBe(RULE_MIGRATION);
    expect(CONSUMING_PAIR.test(def.body)).toBe(true);
    // From the basis, not from a counter: the rule reads p_basis.
    expect(def.body).toContain('p_basis');
  });

  it.each(['chat.learner_lessons_used', 'chat.teacher_lesson_stats'])('%s reads the rule and lists no outcomes', (fn) => {
    const { body } = lastDefinition(fn);
    expect(body).toContain('chat.lesson_counts(');
    expect(body).not.toMatch(/'held'|'student_no_show'|'unapologised'|'apology_over_allowance'/);
  });

  it('the teacher\'s pay reads the rule and lists no outcomes', () => {
    const payroll = src('teacher-file/teacher-payroll.service.ts');
    expect(payroll).toContain('chat.lesson_counts(l)');
    expect(payroll).not.toMatch(/PAID_OUTCOMES|'student_no_show'|outcome\s*=\s*ANY/);
  });

  it('the statistics take `counted` from the database rows and never from an outcome list', () => {
    const stats = src('lessons/stats.service.ts');
    expect(stats).toMatch(/counted, lessons, minutes\s+FROM chat\.teacher_lesson_stats/);
    expect(stats).toMatch(/consumed:\s*sum\(mine\.filter\(\(r\) => r\.counted\)\)/);
    expect(stats).toMatch(/consumed: n\(\(r\) => r\.counted\)/);
  });
});
