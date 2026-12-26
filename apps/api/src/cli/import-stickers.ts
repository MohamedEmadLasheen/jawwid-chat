import { readFile, readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { cliPrismaClient } from './cli-prisma';
import { describeTarget } from './bootstrap-super-admin';
import { selectObjectStorage } from '../communication/attachments/storage.provider';
import { parseCsv, parseList, planImport, type ExistingSticker } from '../communication/stickers/sticker-import';

/**
 * `node dist/cli/import-stickers.js` -- PD-90: put the sticker library artwork (a folder of WebP files and a list) into storage and
 * the database. Safe to run again: it updates by id and never duplicates; stickers missing from the list are reported, never removed.
 *
 *   --folder <path>          the artwork folder: <id>.webp, optional thumbs/<id>.webp and shapes/<id>.webp
 *   --list <path>            the list (.json, or .csv for the stickers); default <folder>/list.json
 *   (default)                DRY RUN: what would be created, updated or left alone, and what is wrong; nothing is written
 *   --write                  store the files and write the rows
 *   --target <host:port/db>  REQUIRED with --write; must name DATABASE_URL's target
 *   --allow-non-local        with --write: required unless APP_ENV is EXPLICITLY local, test or ci
 */
class UsageError extends Error {}
const LOCAL_ENVS = new Set(['local', 'test', 'ci']);

export function parseArgs(argv: string[]) {
  const a = { folder: '', list: '', write: false, target: '', allowNonLocal: false };
  for (let i = 0; i < argv.length; i++) {
    const f = argv[i]!;
    const v = () => {
      const x = argv[++i];
      if (!x || x.startsWith('--')) throw new UsageError(`${f} needs a value`);
      return x;
    };
    if (f === '--folder') a.folder = v();
    else if (f === '--list') a.list = v();
    else if (f === '--write') a.write = true;
    else if (f === '--dry-run') a.write = false;
    else if (f === '--target') a.target = v();
    else if (f === '--allow-non-local') a.allowNonLocal = true;
    else throw new UsageError(`unknown option ${f}`);
  }
  if (!a.folder) throw new UsageError('give the --folder');
  if (!a.list) a.list = join(a.folder, 'list.json');
  return a;
}

async function filesIn(dir: string): Promise<Map<string, { bytes: Buffer }>> {
  const out = new Map<string, { bytes: Buffer }>();
  let names: string[] = [];
  try { names = await readdir(dir); } catch { return out; }
  for (const n of names) if (extname(n).toLowerCase() === '.webp') out.set(n.slice(0, -5), { bytes: await readFile(join(dir, n)) });
  return out;
}

async function main(): Promise<void> {
  const a = parseArgs(process.argv.slice(2));
  const rawText = await readFile(a.list, 'utf8');
  const raw = a.list.toLowerCase().endsWith('.csv') ? { stickers: parseCsv(rawText) } : JSON.parse(rawText);
  const { list, problems: listProblems } = parseList(raw);
  const files = await filesIn(a.folder);
  const thumbs = await filesIn(join(a.folder, 'thumbs'));
  const shapeFiles = await filesIn(join(a.folder, 'shapes'));

  let target = '(dry run: no database used)';
  const prisma = process.env.DATABASE_URL ? cliPrismaClient() : null;
  try {
    const existing = new Map<string, ExistingSticker>();
    let storedSections = new Set<string>();
    if (prisma) {
      storedSections = new Set((await prisma.stickerSection.findMany({ select: { slug: true } })).map((r) => r.slug));
      const rows = await prisma.sticker.findMany({ where: { kind: 'library' }, include: { section: true } });
      for (const r of rows) existing.set(r.libraryKey!, { libraryKey: r.libraryKey!, sectionName: r.section?.nameAr ?? null, sortOrder: r.sortOrder, text: r.text, version: r.version, audience: r.audience, style: r.style, byteSize: r.byteSize });
    }
    const plan = planImport(list, files, existing);
    const shapeProblems = list.shapes.filter((s) => !shapeFiles.has(s.id)).map((s) => ({ id: s.id, problem: `file shapes/${s.id}.webp is missing` }));
    const problems = [...listProblems, ...plan.problems, ...shapeProblems];
    const count = (x: string) => plan.items.filter((i) => i.action === x).length;
    // A section name the database does not hold yet would become a NEW section: say so (the dry run is where to catch a typo).
    const newSections = prisma ? [...new Set(list.stickers.map((x) => x.section))].filter((n) => !storedSections.has(n)) : [];
    const summary = { newSections, create: count('create'), update: count('update'), unchanged: count('unchanged'), shapes: list.shapes.length, problems, missingFromList: plan.missingFromList };

    if (!a.write) {
      process.stdout.write(`${JSON.stringify({ dryRun: true, ...summary }, null, 2)}\n`);
      process.exitCode = problems.length ? 1 : 0;
      return;
    }
    if (problems.length) throw new UsageError(`refusing to write while the list has problems (run without --write to see them): ${problems.length}`);
    if (!prisma || !process.env.DATABASE_URL) throw new UsageError('DATABASE_URL is not set');
    target = describeTarget(process.env.DATABASE_URL);
    if (a.target !== target) throw new UsageError(`--target ${a.target || '(missing)'} does not match DATABASE_URL (${target})`);
    const appEnv = (process.env.APP_ENV ?? '').trim().toLowerCase();
    if (!LOCAL_ENVS.has(appEnv) && !a.allowNonLocal) throw new UsageError(`APP_ENV=${appEnv || '(unset)'}; it must be local, test or ci, or pass --allow-non-local`);
    const storage = selectObjectStorage().storage;
    if (!storage.put) throw new UsageError('this storage cannot be written by the importer');

    const sectionIds = new Map<string, string>();
    const sectionNames = [...new Set(list.stickers.map((s) => s.section))];
    for (const [i, name] of sectionNames.entries()) {
      const row = await prisma.stickerSection.upsert({ where: { slug: name }, create: { slug: name, nameAr: name, sortOrder: i }, update: { nameAr: name, active: true } });
      sectionIds.set(name, row.id);
    }
    for (const s of list.stickers) {
      const objectKey = `stickers/library/${s.id}`;
      const bytes = files.get(s.id)!.bytes;
      await storage.put(objectKey, 'image/webp', bytes);
      let thumbKey: string | null = null;
      const t = thumbs.get(s.id);
      if (t) { thumbKey = `stickers/library/thumbs/${s.id}`; await storage.put(thumbKey, 'image/webp', t.bytes); }
      const data = { sectionId: sectionIds.get(s.section)!, sortOrder: s.order, text: s.text, version: s.version, audience: s.audience, style: s.style, objectKey, thumbObjectKey: thumbKey, byteSize: bytes.length, width: 512, height: 512, active: true, updatedAt: new Date() };
      await prisma.sticker.upsert({ where: { libraryKey: s.id }, create: { kind: 'library', libraryKey: s.id, ...data }, update: data });
    }
    for (const h of list.shapes) {
      const objectKey = `stickers/shapes/${h.id}`;
      await storage.put(objectKey, 'image/webp', shapeFiles.get(h.id)!.bytes);
      const data = { nameAr: h.name, objectKey, textX: h.textX, textY: h.textY, textW: h.textW, textH: h.textH, textColor: h.textColor, sortOrder: h.order, active: true };
      await prisma.stickerShape.upsert({ where: { shapeKey: h.id }, create: { shapeKey: h.id, ...data }, update: data });
    }
    process.stdout.write(`${JSON.stringify({ target, written: true, ...summary }, null, 2)}\n`);
  } finally {
    await prisma?.$disconnect();
  }
}

if (require.main === module) {
  main().catch((e: unknown) => {
    process.stderr.write(`import-stickers: ${e instanceof UsageError ? 'USAGE: ' : ''}${(e as Error).message}\n`);
    process.exitCode = 2;
  });
}
