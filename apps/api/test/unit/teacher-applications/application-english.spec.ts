import { englishMessage } from '../../../src/teacher-file/applications/application-error-english';
import { HIRING_JOBS, HIRING_QUESTIONS } from '../../../src/teacher-file/applications/hiring-catalog';
import { JOB_EN, STAFF_Q_EN, DEPT_EN } from '../../../src/teacher-file/applications/application-english';

describe('PD-96 English of the public pages', () => {
  it('answers the known server messages in English, the size one with its number, and leaves an unknown one as it is', () => {
    expect(englishMessage('هذا الحقل مطلوب')).toBe('This field is required');
    expect(englishMessage('الملف أكبر من الحد المسموح (200 ميجابايت)')).toBe('The file is larger than the allowed size (200 MB)');
    expect(englishMessage('رسالة جديدة')).toBe('رسالة جديدة');
  });
  it('every seeded job has an English title and every staff question an English label', () => {
    for (const j of HIRING_JOBS) expect([j.slug, !!JOB_EN[j.slug]]).toEqual([j.slug, true]);
    for (const q of HIRING_QUESTIONS) expect([q.key, !!STAFF_Q_EN[q.key]]).toEqual([q.key, true]);
    for (const k of ['follow', 'sales', 'teachers', 'marketing']) expect(DEPT_EN[k]).toBeTruthy();
  });
});
