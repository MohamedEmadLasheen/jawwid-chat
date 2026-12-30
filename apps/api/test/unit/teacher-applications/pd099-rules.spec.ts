import { buildAnswers, conditionMet, type QuestionRow } from '../../../src/teacher-file/applications/application-answers';
import { trialInstructions } from '../../../src/teacher-file/applications/application-messages';
import { BUILTIN_SUBJECTS, keyFromName } from '../../../src/teacher-file/applications/application-subjects';

const texts = { 'trial.arabic': 'ARABIC', 'trial.english': 'ENG', 'trial.all': 'ALL', 'trial.dialect': 'DIALECT', 'trial.non_arabs': 'IN-ENGLISH', 'trial.both': 'PART-ENGLISH' };

describe('PD-99 conditions', () => {
  it('equals, in and all', () => {
    expect(conditionMet(null, {})).toBe(true);
    expect(conditionMet({ key: 'a', equals: 'x' }, { a: 'x' })).toBe(true);
    expect(conditionMet({ key: 'a', in: ['x', 'y'] }, { a: 'y' })).toBe(true);
    expect(conditionMet({ key: 'a', in: ['x', 'y'] }, { a: 'z' })).toBe(false);
    expect(conditionMet({ key: 'a', in: ['x'] }, {})).toBe(false);
    const both = { all: [{ key: 's', in: ['quran', 'arabic'] }, { key: 'p', equals: 'both' }] } as const;
    expect(conditionMet(both as never, { s: 'arabic', p: 'both' })).toBe(true);
    expect(conditionMet(both as never, { s: 'arabic', p: 'arabs' })).toBe(false);
    expect(conditionMet(both as never, { s: 'math', p: 'both' })).toBe(false);
  });
});

describe('PD-99 trial instructions follow the answer', () => {
  it('Arabs and no answer: the dialect rule, as before', () => {
    expect(trialInstructions(texts, 'arabic', 'arabs')).toBe('ARABIC\nALL\nDIALECT');
    expect(trialInstructions(texts, 'arabic')).toBe('ARABIC\nALL\nDIALECT');
  });
  it('non-Arabs: English instead of the dialect rule', () => {
    expect(trialInstructions(texts, 'arabic', 'non_arabs')).toBe('ARABIC\nALL\nIN-ENGLISH');
  });
  it('both: the dialect rule and the English line', () => {
    expect(trialInstructions(texts, 'arabic', 'both')).toBe('ARABIC\nALL\nDIALECT\nPART-ENGLISH');
  });
  it('only for Quran, Arabic and Islamic Studies; English never has the rule', () => {
    expect(trialInstructions(texts, 'math', 'non_arabs')).toBe('ALL\nDIALECT');
    expect(trialInstructions(texts, 'english', 'both')).toBe('ENG\nALL');
  });
});

describe('PD-99 subjects', () => {
  it('the twelve built-in names are the known ones', () => {
    expect(BUILTIN_SUBJECTS.map((s) => `${s.nameAr}/${s.nameEn}`)).toEqual([
      'القرآن الكريم/Holy Quran', 'اللغة العربية/Arabic Language', 'التربية الإسلامية/Islamic Studies', 'الرياضيات/Mathematics', 'اللغة الإنجليزية/English Language', 'العلوم/Science',
      'الأحياء/Biology', 'الكيمياء/Chemistry', 'الفيزياء/Physics', 'الجغرافيا/Geography', 'التاريخ/History', 'التربية الوطنية/National Education',
    ]);
  });
  it('a key from the English name is valid and unique', () => {
    expect(keyFromName('French Language', new Set())).toBe('french_language');
    expect(keyFromName('French Language', new Set(['french_language']))).toBe('french_language_2');
    expect(keyFromName('中文', new Set())).toBe('subject');
    expect(keyFromName('3D Art', new Set())).toBe('subject_3d_art');
    expect(keyFromName('x'.repeat(80), new Set())).toMatch(/^[a-z][a-z0-9_]{1,39}$/);
    expect(keyFromName('General', new Set())).toBe('general_2');
  });
});

describe('PD-99 answers', () => {
  const q = (key: string, kind: QuestionRow['kind'], extra: Partial<QuestionRow> = {}): QuestionRow => ({ id: key, key, step: 1, kind, labelAr: key, helpAr: null, options: [], required: true, locked: false, sortOrder: 1, ...extra });
  const questions = [
    q('name', 'text'), q('email', 'text'), q('whatsapp', 'text'),
    q('subject', 'choice', { options: [{ value: 'biology', label: 'x' }, { value: 'quran', label: 'y' }] }),
    q('audience_pref', 'choice', { options: [{ value: 'arabs', label: 'a' }, { value: 'non_arabs', label: 'n' }, { value: 'both', label: 'b' }], condition: { key: 'subject', in: ['quran'] } }),
  ];
  const base = { name: 'منى', email: 'a@b.co', whatsapp: '+201000000000' };
  it('takes the organization\'s own subject keys, and the audience only where it is asked', () => {
    expect(buildAnswers(questions, { ...base, subject: 'biology', audience_pref: 'both' }, new Map(), 'teacher', ['biology']).core).toMatchObject({ subject: 'biology', audience: null });
    expect(buildAnswers(questions, { ...base, subject: 'quran', audience_pref: 'both' }, new Map(), 'teacher', ['quran']).core).toMatchObject({ subject: 'quran', audience: 'both' });
    expect(() => buildAnswers(questions, { ...base, subject: 'quran', audience_pref: 'both' }, new Map(), 'teacher', ['biology'])).toThrow();
  });
});
