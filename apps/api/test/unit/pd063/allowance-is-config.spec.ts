/**
 * PD-63 stage 3: the apology allowance is ONE number, and it lives in chat.config (`lessons.apology_allowance_per_month`), so
 * it changes without a deploy. This fails the day the number is spelled anywhere else -- a constant in code, a default beside
 * a config read, a comparison against a digit in a function, or a number written into a card's words.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const API = join(__dirname, '..', '..', '..');
const REPO = join(API, '..', '..');
const MIGRATIONS = join(REPO, 'supabase', 'migrations');
const KEY = 'lessons.apology_allowance_per_month';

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
const sources = files(join(API, 'src'), /\.ts$/);
const migrations = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).map((f) => join(MIGRATIONS, f));

describe('the allowance number', () => {
  it('is given a value in exactly one place: one seed row in one migration', () => {
    const seeds = migrations.flatMap((f) => {
      const hits = [...read(f).matchAll(new RegExp(`\\(\\s*'${KEY.replace(/\./g, '\\.')}'\\s*,\\s*'?(\\d+)'?`, 'g'))];
      return hits.map(() => rel(f));
    });
    expect(seeds).toHaveLength(1);
  });

  it('no source file spells a number beside the allowance, as a constant, a default or a comparison', () => {
    const offenders: string[] = [];
    for (const f of sources) {
      const text = read(f);
      if (/allowance\w*\s*[:=]\s*\d/i.test(text)) offenders.push(`${rel(f)}: a constant`);
      if (new RegExp(`${KEY.replace(/\./g, '\\.')}[^\\n]*(\\?\\?|\\|\\|)\\s*\\d`).test(text)) offenders.push(`${rel(f)}: a default`);
      if (/\b(ordinal|prior|apologies)\w*\s*(<|<=|>|>=|===)\s*\d/.test(text)) offenders.push(`${rel(f)}: a comparison`);
    }
    expect(offenders).toEqual([]);
  });

  it('no migration function compares an apology count against a digit; they read chat.config', () => {
    const offenders = migrations.filter((f) => /v_prior\s*(<|<=|>|>=|=)\s*\d/.test(read(f))).map(rel);
    expect(offenders).toEqual([]);
    const fn = read(join(MIGRATIONS, '20261210120000_chat_apology_allowance.sql'));
    expect(fn).toContain(`chat.config_num('${KEY}')`);
  });

  it('the card words never spell the number', () => {
    const card = read(join(API, 'src', 'lessons', 'lesson-card.ts'));
    const sentence = card.slice(card.indexOf('function madeUpLine'), card.indexOf('/** PD-63 stage 2: a reason'));
    expect(sentence).toBeTruthy();
    expect(sentence).not.toMatch(/\b(two|2|second|twice)\b|اثنين|اثنتين|ثاني|[٢2]/i);
  });
});
