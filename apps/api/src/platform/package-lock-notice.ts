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
export function packageStoppedNoticeForTeacher(studentNames: readonly string[]): LocalizedNotice {
  return {
    ar: studentNames.map((n) => `${n} متوقف لحين التجديد`).join('\n'),
    en: studentNames.map((n) => `${n} is stopped until renewal`).join('\n'),
  };
}
