import { detect } from './detector/detector';
import { SEEDED_ALLOWLIST } from './contact-shield.config';

/**
 * PD-79: the read-only measurement behind "does the shield annoy anyone?". Runs the detector over existing messages and
 * COUNTS: per sender kind, per kind of finding, how many messages it would hold. It never keeps, prints or returns a body,
 * a value or an id -- only numbers.
 */
export interface ScanRow {
  body: string | null;
  senderKind: string;
}

export interface ScanReport {
  scanned: number;
  wouldHold: number;
  logOnly: number;
  perSenderKind: Record<string, { scanned: number; wouldHold: number }>;
  perFindingKind: Record<string, number>;
  /** wouldHold per 1,000 scanned (the false-positive pressure to look at first). */
  holdPerThousand: number;
}

export function emptyReport(): ScanReport {
  return { scanned: 0, wouldHold: 0, logOnly: 0, perSenderKind: {}, perFindingKind: {}, holdPerThousand: 0 };
}

export function scanInto(report: ScanReport, rows: readonly ScanRow[], allowlist = { ...SEEDED_ALLOWLIST, links: [] as string[] }): void {
  for (const r of rows) {
    if (!r.body) continue;
    report.scanned += 1;
    const bucket = (report.perSenderKind[r.senderKind] ??= { scanned: 0, wouldHold: 0 });
    bucket.scanned += 1;
    const res = detect({ body: r.body, senderKind: r.senderKind, allowlist });
    if (res.verdict === 'hold') {
      report.wouldHold += 1;
      bucket.wouldHold += 1;
    } else if (res.verdict === 'log') report.logOnly += 1;
    for (const k of new Set(res.findings.map((f) => f.kind))) report.perFindingKind[k] = (report.perFindingKind[k] ?? 0) + 1;
  }
  report.holdPerThousand = report.scanned === 0 ? 0 : Math.round((report.wouldHold / report.scanned) * 10000) / 10;
}
