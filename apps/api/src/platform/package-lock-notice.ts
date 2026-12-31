/**
 * Group package lock (owner, 2026-12-20): the one notice a parent reads in a group whose package ended, and the line a teacher
 * reads for each stopped student. Written by the server, in both languages, so the wording is the same on every client and an
 * app build that predates the lock still gets the owner's text in the push. The push templates carry the same words
 * (migration 20261224200000: package_closed_parent, package_stopped_teacher).
 */
export interface LocalizedNotice {
  ar: string;
  en: string;
}

export const PACKAGE_ENDED_PARENT_NOTICE: LocalizedNotice = Object.freeze({
  ar: 'انتهت باقتك. تواصل مع المشرفة للتجديد أو لتفعيل حصص مرة أخرى.',
  en: 'Your package has ended. Contact the supervisor to renew or to activate more lessons.',
});

/** "{student} متوقف لحين التجديد", one line per stopped student. */
export function packageStoppedNoticeForTeacher(studentNames: readonly string[], subjectNames: ReadonlyArray<string | null | undefined> = []): LocalizedNotice {
  // PD-97: a student with several subjects is named with the subject that stopped; a student without keeps today's words.
  const label = (n: string, i: number) => (subjectNames[i] ? `${n} (${subjectNames[i]})` : n);
  return {
    ar: studentNames.map((n, i) => `${label(n, i)} متوقف لحين التجديد`).join('\n'),
    en: studentNames.map((n, i) => `${label(n, i)} is stopped until renewal`).join('\n'),
  };
}

/** PD-97: the parent's notice for a chat whose closed package(s) belong to named subjects ("a clear notice naming the subject"). */
export function packageEndedParentNotice(subjectNames: ReadonlyArray<string | null | undefined>): LocalizedNotice {
  const names = [...new Set(subjectNames.filter((x): x is string => !!x))];
  if (names.length === 0) return PACKAGE_ENDED_PARENT_NOTICE;
  return {
    ar: `انتهت باقة ${names.join(' و')}. تواصل مع المشرفة للتجديد أو لتفعيل حصص مرة أخرى.`,
    en: `Your ${names.join(' and ')} package has ended. Contact the supervisor to renew or to activate more lessons.`,
  };
}

/**
 * PD-97 case B: the `{learner}` of the teacher's push "{learner} متوقف لحين التجديد" / "{learner} is stopped until renewal".
 * When one subject of a chat shared by several subjects finished and another subject there is still open, the student is NOT
 * stopped: only that subject's lessons are, so the name carries that ("Adam (Maths lessons only)"). The template's own words stay
 * (no migration); in every other case the name is returned unchanged, so the push reads exactly as before.
 */
export function stoppedPushLearner(learnerName: string, subjectName: string | null | undefined, chatStaysOpen: boolean, lang: 'ar' | 'en'): string {
  if (!chatStaysOpen || !subjectName) return learnerName;
  const base = learnerName.endsWith(` · ${subjectName}`) ? learnerName.slice(0, -` · ${subjectName}`.length) : learnerName;
  return lang === 'ar' ? `${base} (حصص ${subjectName} فقط)` : `${base} (${subjectName} lessons only)`;
}
