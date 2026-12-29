/**
 * PD-10 / G-07: the Teacher File holds a teacher's phone, so it must stay
 * where the communication engine cannot reach it.
 *
 * no-contact-channel-columns.spec.ts allows exactly one phone declaration, on
 * chat.teacher_file. This guard is what makes that exception safe: only
 * src/teacher-file may name that table, its Prisma model or the phone field.
 *
 * PD-18 (2026-10-21) put payroll in the same place: salary terms, pay amounts
 * and the sealed payout account, and the key that opens it. They are confined
 * the same way, for the same reason -- the engine never holds what it cannot leak.
 *
 * PD-92 (2026-12-28): teacher applications (the applicant's name, e-mail and WhatsApp number, answers, files, notes) are
 * confined to src/teacher-file the same way.
 *
 * The supervision timeline (chat.teacher_supervision_entry) used to be guarded
 * here too. Since the PD-10/PD-11 reconciliation (2026-10-19) it is PD-11's
 * table, shared with src/lessons, and carries no contact channel -- so it is not
 * part of the phone's confinement.
 * A message, conversation, call, notification, realtime or story code path that
 * started reading it would restore the whole class of leak G-07 closes, so
 * that fails the build here.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(__dirname, '..', '..', '..', 'src');
const OWNER = 'teacher-file/';

/** The table names and the Prisma accessors / fields that reach them. Case-sensitive on purpose. */
const NAMES = /\bteacher_file\b|\bteacherFile\b|\badminOnlyPhone\b|\bTeacherFile\b(?!Module|Controller|Service|Access|EntryKind)|\bteacher_pay(?:_terms|out_account|_adjustment|_default)\b|\bteacherPay(?:Terms|outAccount|Adjustment|Default)\b|\bTeacherPay(?:Terms|outAccount|Adjustment|Default)\b|\bteacher_application(?:_question|_text|_file|_event|_message)?\b|\bhiring_(?:department|job|task|application_task|task_submission)\b|\bdetailsSealed\b|\bdetails_sealed\b|\bTEACHER_PAYOUT_KEYS\b/;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? sources(p) : p.endsWith('.ts') ? [p] : [];
  });
}

export function offenders(files: Array<{ rel: string; text: string }>): string[] {
  return files
    .filter((f) => !f.rel.startsWith(OWNER))
    .flatMap((f) =>
      f.text
        .split('\n')
        .map((line, i) => ({ line, i }))
        .filter(({ line }) => NAMES.test(line))
        .map(({ line, i }) => `${f.rel}:${i + 1}: ${line.trim()}`),
    );
}

describe('the Teacher File is read only by src/teacher-file (PD-10, G-07)', () => {
  it('no other source names its tables, models or phone field', () => {
    const files = sources(SRC).map((p) => ({ rel: relative(SRC, p), text: readFileSync(p, 'utf8') }));
    expect(files.some((f) => f.rel.startsWith(OWNER))).toBe(true);
    expect(offenders(files)).toEqual([]);
  });

  it('the guard fires on the shapes it exists to catch, and not on the module wiring', () => {
    const fires = [
      'const f = await this.prisma.teacherFile.findUnique({ where: { teacherId } });',
      'select phone from chat.teacher_file',
      'const p: TeacherFile = row;',
      'return { phone: file.adminOnlyPhone };',
      'await this.prisma.teacherPayoutAccount.findUnique({ where: { teacherId } });',
      'select amount from chat.teacher_pay_adjustment',
      'await this.prisma.teacherPayDefault.findMany();',
      'const raw = process.env.TEACHER_PAYOUT_KEYS;',
      'return row.detailsSealed;',
      'select whatsapp from chat.teacher_application',
      'delete from chat.teacher_application_file',
      'update chat.hiring_job set is_open = true',
      'select body from chat.hiring_task_submission',
    ];
    for (const text of fires) {
      expect({ text, hit: offenders([{ rel: 'communication/messages/x.ts', text }]).length }).toEqual({ text, hit: 1 });
    }
    const quiet = [
      "import { TeacherFileModule } from './teacher-file/teacher-file.module';",
      'teacherFileAccess(actor, target)',
    ];
    for (const text of quiet) {
      expect(offenders([{ rel: 'app.module.ts', text }])).toEqual([]);
    }
  });
});
