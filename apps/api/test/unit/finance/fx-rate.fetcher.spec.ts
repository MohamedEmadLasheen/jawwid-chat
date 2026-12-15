/**
 * PD-75: the EGP rate source. Provider answers are fixtures (no network): the parsers, the sanity band and the fallback order.
 */
import {
  fetchEgpPerUsd,
  parseCurrencyApi,
  parseOpenErApi,
  parseOpenExchangeRates,
  plausibleEgp,
  type HttpGet,
} from '../../../src/finance/fx-rate.fetcher';

const oxr = { base: 'USD', rates: { EGP: 54.1 } };
const erApi = { result: 'success', base_code: 'USD', rates: { EGP: 54.257702, AED: 3.6725 } };
const jsd = { date: '2026-12-15', usd: { egp: 54.3175, aed: 3.6725 } };

describe('parsers', () => {
  it('read EGP from each provider and refuse a wrong base or a failed answer', () => {
    expect(parseOpenExchangeRates(oxr)).toBe(54.1);
    expect(parseOpenExchangeRates({ ...oxr, base: 'EUR' })).toBeNull();
    expect(parseOpenErApi(erApi)).toBe(54.257702);
    expect(parseOpenErApi({ result: 'error' })).toBeNull();
    expect(parseCurrencyApi(jsd)).toBe(54.3175);
    expect(parseCurrencyApi({ usd: {} })).toBeNull();
    expect(parseCurrencyApi('nonsense')).toBeNull();
  });
});

describe('believable rates', () => {
  it('inside a band, and within 30% of the last rate we hold', () => {
    expect(plausibleEgp(54.2, null)).toBe(true);
    expect(plausibleEgp(54.2, 53)).toBe(true);
    expect(plausibleEgp(1, null)).toBe(false);
    expect(plausibleEgp(5400, null)).toBe(false);
    expect(plausibleEgp(80, 54)).toBe(false); // +48%
    expect(plausibleEgp(null, 54)).toBe(false);
  });
});

describe('the order of sources', () => {
  const answers = (map: Record<string, unknown>): { get: HttpGet; calls: string[] } => {
    const calls: string[] = [];
    return {
      calls,
      get: async (url) => {
        calls.push(new URL(url).hostname);
        if (!(new URL(url).hostname in map)) throw new Error('HTTP 403');
        return map[new URL(url).hostname];
      },
    };
  };

  it('skips Open Exchange Rates without an app id, and uses open.er-api.com first', async () => {
    const a = answers({ 'open.er-api.com': erApi });
    const out = await fetchEgpPerUsd(null, { get: a.get });
    expect(out.rate).toEqual({ unitsPerUsd: 54.257702, source: 'open_er_api' });
    expect(a.calls).toEqual(['open.er-api.com']);
  });

  it('tries Open Exchange Rates first when it has an app id, and never leaks the id in a failure', async () => {
    const a = answers({ 'cdn.jsdelivr.net': jsd });
    const out = await fetchEgpPerUsd(null, { get: a.get, appId: 'SECRETID' });
    expect(a.calls).toEqual(['openexchangerates.org', 'open.er-api.com', 'cdn.jsdelivr.net']);
    expect(out.rate).toEqual({ unitsPerUsd: 54.3175, source: 'currency_api' });
    expect(out.failures.join(' ')).not.toContain('SECRETID');
  });

  it('falls through a believable-looking but wild answer to the next source', async () => {
    const a = answers({ 'open.er-api.com': { ...erApi, rates: { EGP: 540 } }, 'cdn.jsdelivr.net': jsd });
    const out = await fetchEgpPerUsd(54, { get: a.get });
    expect(out.rate?.source).toBe('currency_api');
    expect(out.failures[0]).toMatch(/not believable/);
  });

  it('returns no rate, with the reasons, when every source fails', async () => {
    const out = await fetchEgpPerUsd(null, { get: async () => { throw new Error('offline'); } });
    expect(out.rate).toBeNull();
    expect(out.failures).toHaveLength(2);
  });
});
