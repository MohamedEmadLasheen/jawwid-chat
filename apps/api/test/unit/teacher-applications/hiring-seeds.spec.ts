import { HIRING_JOBS, HIRING_RENAMES_V3, HIRING_TASK_SEEDS, HIRING_TEXT_SEEDS, AI_ALLOWED_SENTENCE, taskBody } from '../../../src/teacher-file/applications/hiring-catalog';
import { renderStageMessage } from '../../../src/teacher-file/applications/application-messages';

describe('PD-96 hiring seeds', () => {
  it('every employee job has its practical task text; none is a leftover empty slot', () => {
    for (const j of HIRING_JOBS.filter((x) => x.level === 'employee')) expect([j.slug, typeof HIRING_TASK_SEEDS[j.slug]]).toEqual([j.slug, 'string']);
  });
  it('every task ends with the fixed AI line', () => {
    for (const t of Object.values(HIRING_TASK_SEEDS)) expect(taskBody(t as string).endsWith(AI_ALLOWED_SENTENCE)).toBe(true);
    expect(AI_ALLOWED_SENTENCE).toBe('استخدام الـ AI مسموح ومرحب به. اكتب لنا أين استخدمته، وماذا عدّلت بنفسك.');
  });
  it('every stage message is filled, spells the academy with the marks', () => {
    for (const [k, v] of Object.entries(HIRING_TEXT_SEEDS)) expect([k, typeof v]).toEqual([k, 'string']);
    for (const v of Object.values(HIRING_TEXT_SEEDS)) expect(v as string).not.toMatch(/جود(?!\w)/);
  });
  it('open by default: the three supervisions only', () => {
    expect(HIRING_JOBS.filter((j) => j.open).map((j) => j.slug).sort()).toEqual(['follow-supervisor', 'sales-supervisor', 'teachers-supervisor']);
  });
  it('the jobs carry the names the system already uses, and the renames only touch an unchanged seed name', () => {
    const titles = Object.fromEntries(HIRING_JOBS.map((j) => [j.slug, j.title]));
    expect(titles['follow-supervisor']).toBe('مشرف/مشرفة التشغيل');
    expect(titles['manager-follow']).toBe('مدير قسم التشغيل');
    expect(titles['content-creator']).toBe('صانع محتوى');
    for (const r of HIRING_RENAMES_V3.jobs) expect([r.slug, titles[r.slug]]).toEqual([r.slug, r.to]);
  });
  it('renders the first-interview and rejection messages', () => {
    const t = HIRING_TEXT_SEEDS as Record<string, string>;
    const a = renderStageMessage({ stage: 'practical_task', name: 'كريم محمود', texts: t, prefix: 'hire.', taskDue: 'السبت 8 م' });
    expect(a).toContain('أهلًا كريم، أعجبنا طلبك');
    expect(a).toContain('تسلمها قبل السبت 8 م');
    const fi = renderStageMessage({ stage: 'first_interview', name: 'كريم محمود', texts: t, prefix: 'hire.', interviewAt: new Date('2027-01-03T18:00:00Z'), timeZone: 'Africa/Cairo' });
    expect(fi).toContain('سعدنا بإجابتك على المهمة');
    expect(fi).toContain('بتوقيت القاهرة');
    expect(fi).not.toContain('شرق أوروبا');
    const r = renderStageMessage({ stage: 'rejected', name: 'كريم', texts: t, prefix: 'hire.', visibleReason: 'الخبرة' });
    expect(r.endsWith('ملاحظة قد تفيدك: الخبرة.')).toBe(true);
    expect(renderStageMessage({ stage: 'rejected', name: 'كريم', texts: t, prefix: 'hire.' }).includes('ملاحظة')).toBe(false);
  });
});
