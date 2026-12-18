/**
 * PD-79: the small label a lesson report carries when its lesson was merged with the next one or its length was changed.
 * Pure: the same words on the report form, the saved report, the supervisor's view and the parent's view.
 *
 *   merged    "حصة مدموجة: الحصة 5 و6 من 20"   (weight 2: the lesson is two package lessons)
 *   extended  "مدة الحصة: 60 دقيقة بدل 30"      (one package lesson, new minutes)
 *   normal    no marker
 */
export interface LengthMarker {
  kind: 'merged' | 'extended';
  /** Package lessons the lesson costs: 2 when merged, else 1. */
  weight: number;
  minutes: number;
  /** Extended only: the length before. */
  originalMinutes: number | null;
  /** Merged only: the numbers of the two lessons ("5 and 6 of 20"); null while the lesson has no place in a package yet. */
  numberFrom: number | null;
  numberTo: number | null;
  total: number | null;
  labelAr: string;
  labelEn: string;
}

export interface MarkerLesson {
  weight: number;
  originalMinutes: number | null;
  startsAt: Date;
  endsAt: Date;
}

/** `place` is the number of the lesson's FIRST package lesson (a report's lessonNumber) and the package's M. */
export function lengthMarker(lesson: MarkerLesson, place?: { n: number | null; m: number | null } | null): LengthMarker | null {
  const minutes = Math.round((lesson.endsAt.getTime() - lesson.startsAt.getTime()) / 60_000);
  if (lesson.weight === 2) {
    const n = place?.n ?? null;
    const m = place?.m ?? null;
    const to = n === null ? null : n + 1;
    const labelAr = n === null
      ? 'حصة مدموجة: حصتان'
      : `حصة مدموجة: الحصة ${n} و${to} ${m !== null ? `من ${m}` : ''}`.trim();
    const labelEn = n === null
      ? 'Merged lesson: two lessons'
      : `Merged lesson: lessons ${n} and ${to}${m !== null ? ` of ${m}` : ''}`;
    return { kind: 'merged', weight: 2, minutes, originalMinutes: null, numberFrom: n, numberTo: to, total: m, labelAr, labelEn };
  }
  if (lesson.originalMinutes !== null && lesson.originalMinutes !== minutes) {
    return {
      kind: 'extended', weight: 1, minutes, originalMinutes: lesson.originalMinutes, numberFrom: null, numberTo: null, total: null,
      labelAr: `مدة الحصة: ${minutes} دقيقة بدل ${lesson.originalMinutes}`,
      labelEn: `Lesson length: ${minutes} min instead of ${lesson.originalMinutes}`,
    };
  }
  return null;
}

/** The marker's line for a card body, from a payload carrying `lengthMarker`; null when it has none. */
export function markerLine(p: Record<string, unknown>, ar: boolean): string | null {
  const m = p.lengthMarker;
  if (!m || typeof m !== 'object') return null;
  const label = (m as Record<string, unknown>)[ar ? 'labelAr' : 'labelEn'];
  return typeof label === 'string' && label !== '' ? label : null;
}
