import { localDate, localMinuteOfDay, wallClockToInstant } from '../platform/time-zone';

/**
 * PD-79: when the author asked to respect quiet hours and the chosen instant falls inside them, the message waits
 * until they end. The window is [start, end) in minutes since local midnight in `zone`; start > end wraps midnight
 * (22:00-08:00). An instant outside the window, or an empty window (start = end), is returned unchanged.
 */
export function afterQuietHours(at: Date, startMinute: number, endMinute: number, zone: string): Date {
  if (startMinute === endMinute) return at;
  const m = localMinuteOfDay(at, zone);
  const wraps = startMinute > endMinute;
  const inside = wraps ? m >= startMinute || m < endMinute : m >= startMinute && m < endMinute;
  if (!inside) return at;
  const [y, mo, d] = localDate(at, zone).split('-').map(Number) as [number, number, number];
  // A wrapping window entered before midnight ends on the next local day.
  const dayShift = wraps && m >= startMinute ? 1 : 0;
  const day = new Date(Date.UTC(y, mo - 1, d + dayShift));
  return wallClockToInstant(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), endMinute, zone);
}
