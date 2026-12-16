import { Prisma } from '@prisma/client';
import { CommError, CommErrorCode } from '../platform/errors';
import { SEARCH_MAX_CHARS, SEARCH_MIN_CHARS, SEARCH_STATUSES, SEARCH_TYPES, type SearchStatus, type SearchType } from './search-contract';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STRIPE_REF = /^(cus|pi|ch|cs|py|in|re|pm|evt)_[A-Za-z0-9_]{2,}$/i;
const NUMERIC = /^[\d\s+\-().٠-٩۰-۹]+$/;

/** What the typed text could mean. One text can mean several things at once (a name, an e-mail, an id). */
export interface ParsedSearch {
  raw: string;
  /** Words of the text, LIKE-escaped. SQL folds them (chat.search_fold) exactly as it folds the stored names. */
  words: string[];
  /** The text as a phone number (digits only, 00 and + dropped); null when it is not a number or has under 3 digits. */
  digits: string | null;
  /** The text as a piece of an e-mail address (lower case, LIKE-escaped); null for under 3 characters or a number. */
  email: string | null;
  /** A leading part of an id (6+ hex digits and dashes), lower case. */
  idPrefix: string | null;
  /** A Stripe reference, whole or in part (cus_, pi_, ch_, cs_ ...), lower case, LIKE-escaped. */
  stripe: string | null;
}

export interface SearchFilters {
  types: SearchType[];
  status: SearchStatus | null;
  department: string | null;
  supervisor: string | null;
}

const invalid = (m: string) => new CommError(CommErrorCode.VALIDATION, m, 400);
const one = (v: unknown): string => (Array.isArray(v) ? (typeof v[0] === 'string' ? v[0] : '') : typeof v === 'string' ? v : '');
export const likeEscape = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** What a typed text could mean (name, phone, e-mail, id, Stripe reference). Never throws; the caller owns any length rule. */
export function readText(textIn: string): ParsedSearch {
  const text = textIn.trim().replace(/\s+/g, ' ');
  const numeric = NUMERIC.test(text);
  const digitsOnly = text.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0)).replace(/\D/g, '').replace(/^00/, '');
  const digits = numeric && digitsOnly.length >= 3 ? digitsOnly : null;
  const lower = text.toLowerCase();
  return {
    raw: text,
    words: numeric ? [] : text.split(' ').slice(0, 6).map(likeEscape),
    digits,
    email: !numeric && text.length >= 3 && !/\s/.test(text) ? likeEscape(lower) : null,
    idPrefix: /^[0-9a-f-]{6,36}$/i.test(text) && /[a-f-]/i.test(text) ? lower : UUID.test(text) ? lower : null,
    stripe: STRIPE_REF.test(text) ? likeEscape(lower) : null,
  };
}

export function parseSearch(raw: Record<string, unknown>): { search: ParsedSearch; filters: SearchFilters } {
  const text = one(raw.q).trim().replace(/\s+/g, ' ');
  if (text.length > SEARCH_MAX_CHARS) throw invalid(`q: at most ${SEARCH_MAX_CHARS} characters`);
  if ([...text].length < SEARCH_MIN_CHARS) throw invalid(`q: at least ${SEARCH_MIN_CHARS} characters`);

  const search = readText(text);

  const typesRaw = one(raw.types);
  const types = typesRaw === '' ? [...SEARCH_TYPES] : typesRaw.split(',').map((t) => t.trim());
  for (const t of types) if (!(SEARCH_TYPES as readonly string[]).includes(t)) throw invalid('types: family, student, teacher, staff');
  const status = one(raw.status);
  if (status !== '' && !(SEARCH_STATUSES as readonly string[]).includes(status)) throw invalid('status: trial, active, paused or ended');
  const department = one(raw.department);
  if (department !== '' && !UUID.test(department)) throw invalid('department: an id');
  const supervisor = one(raw.supervisor);
  if (supervisor !== '' && !UUID.test(supervisor)) throw invalid('supervisor: an id');
  return {
    search,
    filters: {
      types: [...new Set(types)] as SearchType[],
      status: status === '' ? null : (status as SearchStatus),
      department: department === '' ? null : department,
      supervisor: supervisor === '' ? null : supervisor,
    },
  };
}

// ---------------------------------------------------------------- SQL fragments (no table of a confined module is named here)

const fold = (v: string) => Prisma.sql`chat.search_fold(${v}::text)`;

/** Every word of the text occurs in the folded column: any order, any spacing, either script. Null when there are no words. */
export function nameMatch(column: Prisma.Sql, q: ParsedSearch): Prisma.Sql | null {
  if (q.words.length === 0) return null;
  return Prisma.join(q.words.map((w) => Prisma.sql`chat.search_fold(${column}) LIKE '%' || ${fold(w)} || '%'`), ' AND ');
}

/** How near the folded column is to the whole text: 1 equal, 2 starts with, 3 contains. For ordering only. */
export function nameRank(column: Prisma.Sql, q: ParsedSearch): Prisma.Sql {
  const whole = fold(q.words.join(' '));
  return Prisma.sql`CASE WHEN chat.search_fold(${column}) = ${whole} THEN 1
                         WHEN chat.search_fold(${column}) LIKE ${whole} || '%' THEN 2 ELSE 3 END`;
}

/**
 * A phone number in any format. 7+ digits: the last seven digits are the key (indexed), and the shorter of the two
 * numbers (without leading zeros) must end the longer, so 0501234567, +971501234567 and 00971501234567 all meet.
 * 3-6 digits: those digits anywhere in the number.
 */
export function phoneMatch(column: Prisma.Sql, q: ParsedSearch): Prisma.Sql | null {
  if (!q.digits) return null;
  const d = q.digits.replace(/^0+/, '');
  if (q.digits.length >= 7 && d.length >= 7) {
    return Prisma.sql`(right(chat.phone_digits(${column}), 7) = right(${d}::text, 7)
      AND length(ltrim(chat.phone_digits(${column}), '0')) >= 7
      AND (ltrim(chat.phone_digits(${column}), '0') LIKE '%' || ${d}::text OR ${d}::text LIKE '%' || ltrim(chat.phone_digits(${column}), '0')))`;
  }
  return Prisma.sql`chat.phone_digits(${column}) LIKE '%' || ${q.digits}::text || '%'`;
}

export const emailMatch = (column: Prisma.Sql, q: ParsedSearch): Prisma.Sql | null =>
  q.email ? Prisma.sql`lower(${column}) LIKE '%' || ${q.email}::text || '%'` : null;

export const idMatch = (column: Prisma.Sql, q: ParsedSearch): Prisma.Sql | null =>
  q.idPrefix ? Prisma.sql`${column}::text LIKE ${likeEscape(q.idPrefix)}::text || '%'` : null;

export const stripeMatch = (column: Prisma.Sql, q: ParsedSearch): Prisma.Sql | null =>
  q.stripe ? Prisma.sql`lower(${column}) LIKE '%' || ${q.stripe}::text || '%'` : null;

/** "…4567": a phone is shown by its last four digits only. */
export const maskedTail = (phone: string | null): string => `…${(phone ?? '').replace(/\D/g, '').slice(-4)}`;

/** A text used for names only (a directory's own box): no length rule, no phone, e-mail or id reading. */
export function nameOnly(text: string): ParsedSearch {
  const t = text.trim().replace(/\s+/g, ' ');
  return { raw: t, words: t === '' ? [] : t.split(' ').slice(0, 6).map(likeEscape), digits: null, email: null, idPrefix: null, stripe: null };
}

/**
 * The one rule for a directory's own box (Parents, Students, ...): the typed text may be a name (folded, Arabic or Latin),
 * a phone in any format (full, or its last 3+ digits), an e-mail piece or an id. `parts` are the places to look, each
 * built with nameMatch / phoneMatch / emailMatch / idMatch; null parts are skipped. An empty text matches everything.
 */
export function anyMatch(text: string, build: (q: ParsedSearch) => Array<Prisma.Sql | null>): Prisma.Sql {
  const q = readText(text.slice(0, 80));
  if (q.raw === '') return Prisma.sql`TRUE`;
  const parts = build(q).filter((p): p is Prisma.Sql => p !== null);
  return parts.length === 0 ? Prisma.sql`FALSE` : Prisma.sql`(${Prisma.join(parts.map((p) => Prisma.sql`(${p})`), ' OR ')})`;
}

/** The columns a directory box may read, by table: a whitelist, so no caller can name a table or column of its own. */
const FOLDED_COLUMNS = {
  staff: ['name'], teacher: ['name'], contact: ['name'], family: ['display_name'], learner: ['name'],
  trial_prospect: ['display_name'], appreciation_certificate: ['printed_name', 'title'], material_item: ['title_ar', 'title_en', 'external_ref'],
} as const;

/**
 * Ids of the rows of one organization whose name column (any of the table's listed ones) matches the typed text by the
 * shared folding, for the boxes whose list is a Prisma filter: `where: { id: { in: await foldedIds(...) } }`.
 * Names only; a phone or an e-mail is never read here.
 */
export async function foldedIds(
  db: { $queryRaw: <T>(q: TemplateStringsArray | Prisma.Sql, ...v: unknown[]) => Prisma.PrismaPromise<T> },
  table: keyof typeof FOLDED_COLUMNS,
  orgId: string,
  text: string,
): Promise<string[]> {
  const rows = await db.$queryRaw<Array<{ id: string }>>(
    Prisma.sql`SELECT t.id::text AS id FROM ${Prisma.raw(`chat.${table}`)} t
                WHERE t.organization_id = ${orgId}::uuid
                  AND ${anyMatch(text, (q) => FOLDED_COLUMNS[table].map((c) => nameMatch(Prisma.raw(`t.${c}`), q)))}
                LIMIT 2000`,
  );
  return rows.map((r) => r.id);
}
