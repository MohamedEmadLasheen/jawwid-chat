/**
 * PD-75: today's EGP per USD, from a free source that really lists EGP (checked 2026-12-15).
 *
 *   1. Open Exchange Rates -- needs an app id (OXR_APP_ID); skipped when it is not set. Its free plan has EGP with USD as base.
 *   2. open.er-api.com     -- keyless, EGP present.
 *   3. currency-api (jsDelivr) -- keyless, EGP present.
 * Frankfurter (the ECB) has no EGP and is not used.
 *
 * A provider's answer is parsed by a pure function (tested on fixtures) and kept only when it is a believable number: inside a wide
 * band, and within 30% of the last rate we hold. A bad answer makes the next provider run, never a bad rate enter the history.
 */
export type RateSource = 'open_exchange_rates' | 'open_er_api' | 'currency_api';
export interface FetchedRate {
  unitsPerUsd: number;
  source: RateSource;
}

export const EGP_BAND = { min: 10, max: 500 } as const;
export const MAX_DAILY_MOVE = 0.3;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

export function parseOpenExchangeRates(body: unknown): number | null {
  const b = body as { base?: unknown; rates?: Record<string, unknown> } | null;
  if (!b || typeof b !== 'object' || b.base !== 'USD') return null;
  return num(b.rates?.EGP);
}
export function parseOpenErApi(body: unknown): number | null {
  const b = body as { result?: unknown; base_code?: unknown; rates?: Record<string, unknown> } | null;
  if (!b || typeof b !== 'object' || b.result !== 'success' || b.base_code !== 'USD') return null;
  return num(b.rates?.EGP);
}
export function parseCurrencyApi(body: unknown): number | null {
  const b = body as { usd?: Record<string, unknown> } | null;
  if (!b || typeof b !== 'object') return null;
  return num(b.usd?.egp);
}

/** Believable? `previous` is the last rate we hold (if any). */
export function plausibleEgp(rate: number | null, previous: number | null): rate is number {
  if (rate === null || !(rate >= EGP_BAND.min && rate <= EGP_BAND.max)) return false;
  if (previous !== null && Math.abs(rate - previous) / previous > MAX_DAILY_MOVE) return false;
  return true;
}

export type HttpGet = (url: string) => Promise<unknown>;

const defaultGet: HttpGet = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

export interface FetchOutcome {
  rate: FetchedRate | null;
  /** One line per provider that was tried and failed; never carries a key. */
  failures: string[];
}

export async function fetchEgpPerUsd(previous: number | null, opts: { appId?: string; get?: HttpGet } = {}): Promise<FetchOutcome> {
  const get = opts.get ?? defaultGet;
  const failures: string[] = [];
  const providers: { source: RateSource; url: string; parse: (b: unknown) => number | null }[] = [];
  if (opts.appId) {
    providers.push({
      source: 'open_exchange_rates',
      url: `https://openexchangerates.org/api/latest.json?app_id=${encodeURIComponent(opts.appId)}&symbols=EGP`,
      parse: parseOpenExchangeRates,
    });
  }
  providers.push(
    { source: 'open_er_api', url: 'https://open.er-api.com/v6/latest/USD', parse: parseOpenErApi },
    { source: 'currency_api', url: 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json', parse: parseCurrencyApi },
  );
  for (const p of providers) {
    try {
      const value = p.parse(await get(p.url));
      if (plausibleEgp(value, previous)) return { rate: { unitsPerUsd: value, source: p.source }, failures };
      failures.push(`${p.source}: answer not believable`);
    } catch (e) {
      failures.push(`${p.source}: ${e instanceof Error ? e.message.replace(/app_id=[^&\s]+/g, 'app_id=***') : 'failed'}`);
    }
  }
  return { rate: null, failures };
}
