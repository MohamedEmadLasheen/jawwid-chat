import { CommError, CommErrorCode } from '../platform/errors';

/** PD-38: saved schedule filters. The limits are the Admin Web's (name 40, the filter names of viewState.ts) plus a cap of 50 per person. */
export const MAX_VIEWS = 50;
export const MAX_NAME = 40;
export const MAX_KEY = 64;
const MAX_LIST_ITEMS = 200;
const MAX_ITEM = 64;
const MAX_SCALAR = 32;

export const VIEW_KINDS = ['day', 'week', 'month'] as const;
export const LIST_FILTERS = ['teacherIds', 'categories', 'supervisorIds', 'learnerIds', 'statuses', 'kinds', 'weekdays', 'utilization'] as const;
export const SCALAR_FILTERS = ['timeFrom', 'timeTo', 'emptyMinutesGte', 'onlyMatching'] as const;

export interface ViewBody {
  name: string;
  view: (typeof VIEW_KINDS)[number];
  lists: Record<string, string[]>;
  scalars: Record<string, string>;
  clientKey: string | null;
}

const bad = (why: string): never => {
  throw new CommError(CommErrorCode.SCHEDULE_VIEW_INVALID, `invalid saved view: ${why}`, 400);
};
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function only(o: Record<string, unknown>, allowed: readonly string[], what: string): void {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) bad(`unknown ${what} '${k}'`);
}

function name(v: unknown): string {
  if (typeof v !== 'string') return bad('name');
  const n = v.trim();
  if (n.length < 1 || n.length > MAX_NAME) return bad(`name must be 1 to ${MAX_NAME} characters`);
  return n;
}

function clean(raw: unknown, withKey: boolean): ViewBody {
  if (!isObj(raw)) return bad('not an object');
  only(raw, ['name', 'view', 'lists', 'scalars', 'clientKey'], 'field');
  const view = raw.view;
  if (typeof view !== 'string' || !(VIEW_KINDS as readonly string[]).includes(view)) bad('view must be day, week or month');
  const listsIn = raw.lists ?? {};
  if (!isObj(listsIn)) bad('lists');
  only(listsIn as Record<string, unknown>, LIST_FILTERS, 'filter');
  const lists: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(listsIn as Record<string, unknown>)) {
    if (!Array.isArray(v) || v.length > MAX_LIST_ITEMS) bad(`filter '${k}'`);
    for (const it of v as unknown[]) if (typeof it !== 'string' || it.length < 1 || it.length > MAX_ITEM) bad(`filter '${k}' value`);
    lists[k] = v as string[];
  }
  const scIn = raw.scalars ?? {};
  if (!isObj(scIn)) bad('scalars');
  only(scIn as Record<string, unknown>, SCALAR_FILTERS, 'filter');
  const scalars: Record<string, string> = {};
  for (const [k, v] of Object.entries(scIn as Record<string, unknown>)) {
    if (typeof v !== 'string' || v.length > MAX_SCALAR) bad(`filter '${k}'`);
    scalars[k] = v as string;
  }
  let clientKey: string | null = null;
  if (raw.clientKey !== undefined && raw.clientKey !== null) {
    if (typeof raw.clientKey !== 'string' || raw.clientKey.length < 1 || raw.clientKey.length > MAX_KEY) bad('clientKey');
    clientKey = raw.clientKey as string;
  }
  if (withKey && clientKey === null) bad('clientKey is required to move a browser view up');
  return { name: name(raw.name), view: view as ViewBody['view'], lists, scalars, clientKey };
}

export const parseNewView = (raw: unknown): ViewBody => clean(raw, false);

export function parseRename(raw: unknown): string {
  if (!isObj(raw)) return bad('not an object');
  only(raw, ['name'], 'field');
  return name(raw.name);
}

/** Up to 50 views from a browser. A bad entry is reported by its key and never stops the rest. */
export function parseImport(raw: unknown): { valid: ViewBody[]; invalid: string[] } {
  if (!isObj(raw)) return bad('not an object');
  only(raw, ['views'], 'field');
  if (!Array.isArray(raw.views) || raw.views.length > MAX_VIEWS) return bad(`views must be a list of at most ${MAX_VIEWS}`);
  const valid: ViewBody[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw.views as unknown[]) {
    const key = isObj(entry) && typeof entry.clientKey === 'string' ? entry.clientKey : '';
    try {
      const v = clean(entry, true);
      if (seen.has(v.clientKey!)) continue;
      seen.add(v.clientKey!);
      valid.push(v);
    } catch (e) {
      if (!(e instanceof CommError)) throw e;
      invalid.push(key);
    }
  }
  return { valid, invalid };
}

const canon = (o: Record<string, unknown>): string =>
  JSON.stringify(Object.keys(o).sort().filter((k) => !(Array.isArray(o[k]) && (o[k] as unknown[]).length === 0)).map((k) => [k, o[k]]));

/** Two views with the same name, kind and filters are one view (an empty list filters nothing). */
export const sameContent = (a: Pick<ViewBody, 'name' | 'view' | 'lists' | 'scalars'>, b: Pick<ViewBody, 'name' | 'view' | 'lists' | 'scalars'>): boolean =>
  a.name === b.name && a.view === b.view && canon(a.lists) === canon(b.lists) && canon(a.scalars) === canon(b.scalars);
