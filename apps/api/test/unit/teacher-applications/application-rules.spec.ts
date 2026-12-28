import { moveRule, movesFrom, STAGES, type Stage } from '../../../src/teacher-file/applications/application-stages';
import { formatInterview, outgoingText, renderStageMessage, trialInstructions, whatsappLink } from '../../../src/teacher-file/applications/application-messages';
import { buildAnswers, sniffMatches, uploadKindOf, type QuestionRow } from '../../../src/teacher-file/applications/application-answers';
import { issueApplyToken, readApplyToken, APPLY_TOKEN_TTL_MS } from '../../../src/teacher-file/applications/application-form-token';

const TEXTS = {
  'stage.received': 'أهلًا بك يا أ. {الاسم}، وصلنا طلبك.',
  'stage.first_interview': 'يسعدنا يا أ. {الاسم} أن نلتقي بك يوم {الموعد}.',
  'stage.rejected': 'جزاك الله خيرًا يا أ. {الاسم}. لم يكتب لنا التعاون هذه المرة. {الملاحظة}نسأل الله أن يفتح لك أبواب الخير.',
  'stage.rejected.note': 'ولأن مستواك يستحق، نحب أن نشاركك ملاحظة قد تفيدك: {السبب}. ويسعدنا أن تتقدم إلينا مرة أخرى بعد العمل عليها. ',
  'trial.quran': 'Q', 'trial.english': 'E', 'trial.math': 'M', 'trial.all': 'ALL', 'trial.dialect': 'DIALECT',
};

describe('PD-92 stage rules', () => {
  const managerOnly: Array<[Stage, Stage]> = [
    ['first_interview', 'training'], ['first_interview', 'probation'], ['second_interview', 'training'], ['second_interview', 'probation'],
    ['probation', 'contract'], ['received', 'rejected'], ['first_interview', 'rejected'], ['second_interview', 'rejected'], ['training', 'rejected'], ['probation', 'rejected'],
  ];
  it.each(managerOnly)('%s -> %s is the manager’s', (from, to) => expect(moveRule(from, to)).toBe('manager'));
  it.each<[Stage, Stage]>([['received', 'first_interview'], ['first_interview', 'second_interview'], ['training', 'probation']])('%s -> %s is open to members', (from, to) =>
    expect(moveRule(from, to)).toBe('member'));
  it('training and the second interview can be skipped; nothing else can', () => {
    expect(moveRule('first_interview', 'probation')).toBe('manager');
    expect(moveRule('received', 'probation')).toBeNull();
    expect(moveRule('received', 'training')).toBeNull();
    expect(moveRule('probation', 'training')).toBeNull();
    expect(moveRule('first_interview', 'contract')).toBeNull();
  });
  it('final stages have no moves', () => {
    for (const s of ['contract', 'rejected'] as const) for (const t of STAGES) expect(moveRule(s, t)).toBeNull();
  });
  it('a member sees no accepting, contract or rejecting move', () => {
    expect(movesFrom('first_interview', false)).toEqual(['second_interview']);
    expect(movesFrom('probation', false)).toEqual([]);
    expect(movesFrom('probation', true)).toEqual(['contract', 'rejected']);
  });
});

describe('PD-92 messages', () => {
  it('renders the first name and the interview in its own time zone', () => {
    const at = new Date('2027-01-03T18:00:00Z');
    const m = renderStageMessage({ stage: 'first_interview', name: 'محمد أحمد علي', texts: TEXTS, interviewAt: at, timeZone: 'Asia/Riyadh' });
    expect(m).toContain('يا أ. محمد أن');
    expect(m).toContain(formatInterview(at, 'Asia/Riyadh'));
    expect(m).toContain('9:00');
    expect(m).not.toContain('{');
  });
  it('adds the visible reason before the closing dua only when one was written', () => {
    const none = renderStageMessage({ stage: 'rejected', name: 'سارة', texts: TEXTS });
    expect(none).toBe('جزاك الله خيرًا يا أ. سارة. لم يكتب لنا التعاون هذه المرة. نسأل الله أن يفتح لك أبواب الخير.');
    const some = renderStageMessage({ stage: 'rejected', name: 'سارة', texts: TEXTS, visibleReason: 'التجويد' });
    expect(some).toContain('ملاحظة قد تفيدك: التجويد. ويسعدنا');
    expect(some.indexOf('التجويد')).toBeLessThan(some.indexOf('نسأل الله'));
    expect(renderStageMessage({ stage: 'rejected', name: 'سارة', texts: TEXTS, visibleReason: '   ' })).toBe(none);
  });
  it('trial instructions: subject + all subjects + dialect rule except English', () => {
    expect(trialInstructions(TEXTS, 'quran')).toBe('Q\nALL\nDIALECT');
    expect(trialInstructions(TEXTS, 'english')).toBe('E\nALL');
    expect(trialInstructions(TEXTS, 'math')).toBe('M\nALL\nDIALECT');
  });
  it('the outgoing text carries instructions only with the first interview, plus the link', () => {
    const base = { message: 'MSG', subject: 'quran' as const, texts: TEXTS, trackingUrl: 'https://x/apply/status/t', meetingLink: 'https://meet/x' };
    const first = outgoingText({ ...base, stage: 'first_interview' });
    expect(first).toContain('Q\nALL\nDIALECT');
    expect(first).toContain('https://meet/x');
    expect(first).toContain('https://x/apply/status/t');
    expect(outgoingText({ ...base, stage: 'training' })).not.toContain('Q\nALL');
  });
  it('builds a wa.me link with digits only', () => {
    expect(whatsappLink('+20 100-123', 'مرحبا')).toBe(`https://wa.me/20100123?text=${encodeURIComponent('مرحبا')}`);
  });
});

const q = (key: string, kind: QuestionRow['kind'], extra: Partial<QuestionRow> = {}): QuestionRow => ({
  id: key, key, step: 1, kind, labelAr: key, helpAr: null, options: [], required: false, locked: false, sortOrder: 0, ...extra,
});
describe('PD-92 answers', () => {
  const qs = [
    q('name', 'text', { required: true, locked: true }),
    q('whatsapp', 'text', { required: true, locked: true }),
    q('email', 'text', { required: true, locked: true }),
    q('subject', 'choice', { required: true, locked: true, options: ['quran', 'arabic', 'math', 'english', 'science'].map((v) => ({ value: v, label: v })) }),
    q('ijazas', 'files'),
  ];
  const ok = { name: ' منى ', whatsapp: '+20 100 123 4567', email: ' Mona@Example.com ', subject: 'math' };
  it('builds the record with each question’s wording and normalises the contact fields', () => {
    const r = buildAnswers(qs, ok, new Map());
    expect(r.core).toMatchObject({ name: 'منى', whatsapp: '+201001234567', email: 'mona@example.com', subject: 'math' });
    expect(r.stored.map((a) => a.key)).toEqual(['name', 'whatsapp', 'email', 'subject']);
    expect(r.stored[0]).toMatchObject({ label: 'name', kind: 'text' });
  });
  it.each(['name', 'whatsapp', 'email', 'subject'])('%s stays required', (k) => {
    const body: Record<string, unknown> = { ...ok };
    delete body[k];
    expect(() => buildAnswers(qs, body, new Map())).toThrow();
  });
  it('rejects a bad e-mail, a bad number and an unknown subject', () => {
    expect(() => buildAnswers(qs, { ...ok, email: 'nope' }, new Map())).toThrow();
    expect(() => buildAnswers(qs, { ...ok, whatsapp: 'abc' }, new Map())).toThrow();
    expect(() => buildAnswers(qs, { ...ok, subject: 'cooking' }, new Map())).toThrow();
  });
  it('only accepts uploads the applicant finished, of the right kind, and links that are http(s)', () => {
    const up = new Map([['u1', { id: 'u1', kind: 'image' as const, originalName: 'a.png', mimeType: 'image/png', byteSize: 10 }]]);
    const r = buildAnswers(qs, { ...ok, ijazas: { uploadIds: ['u1'], links: ['https://drive.example/x'] } }, up);
    expect(r.usedUploadIds).toEqual(['u1']);
    expect(() => buildAnswers(qs, { ...ok, ijazas: { uploadIds: ['u9'], links: [] } }, up)).toThrow();
    expect(() => buildAnswers(qs, { ...ok, ijazas: { uploadIds: [], links: ['javascript:alert(1)'] } }, up)).toThrow();
  });
  it('sniffs the real bytes', () => {
    expect(sniffMatches('file', Buffer.from('%PDF-1.7'))).toBe(true);
    expect(sniffMatches('file', Buffer.from('MZ\u0090\u0000'))).toBe(false);
    expect(sniffMatches('image', Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(sniffMatches('image', Buffer.from('<svg xmlns'))).toBe(false);
    expect(uploadKindOf('image/svg+xml')).toBeNull();
    expect(uploadKindOf('application/x-msdownload')).toBeNull();
  });
});

describe('PD-92 form token', () => {
  beforeAll(() => { process.env.JWT_ACCESS_SECRET = 'test-secret-for-apply-token'; });
  it('accepts its own token and refuses a forged, tampered or old one', () => {
    const t = issueApplyToken();
    expect(readApplyToken(t)).not.toBeNull();
    expect(readApplyToken(`${t}x`)).toBeNull();
    expect(readApplyToken('1.2.3')).toBeNull();
    expect(readApplyToken(issueApplyToken(Date.now() - APPLY_TOKEN_TTL_MS - 1000))).toBeNull();
    expect(readApplyToken(undefined)).toBeNull();
  });
});
