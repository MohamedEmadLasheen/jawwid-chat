import { CommError } from '@platform/errors';
import { PayrollSlipSendService, monthLabelAr, payslipMessage } from '../../../src/payroll-engine/payroll-slip-send.service';

const OWNER = '11111111-1111-4111-8111-111111111111';
const TEACHER = '22222222-2222-4222-8222-222222222222';

const EXACT = 'السلام عليكم ورحمة الله يا أ. أحمد علي، دي قسيمة مرتب شهر ديسمبر 2026. جزاك الله خيرًا على مجهودك مع طلاب جَوِّد، ونسأل الله يبارك لك في رزقك ووقتك. لو عندك أي استفسار عن أي سطر فيها، ابعتلنا هنا.';

function build(over: { status?: 'draft' | 'approved' | 'paid'; canInput?: boolean; payee?: string; lines?: string[] } = {}) {
  const sent: unknown[] = [];
  const recorded: unknown[][] = [];
  const engine = {
    recordSent: async (...a: unknown[]) => { recorded.push(a); return true; },
    gate: async () => ({ viewer: { staffId: OWNER, role: over.canInput === false ? 'admin' : 'super_admin', managedKinds: new Set<string>() } }),
    payeeOf: async () => ({ kind: 'teacher', id: over.payee ?? TEACHER, name: 'أحمد علي', dept: 'teaching', staffId: null, role: null }),
    slip: async () => ({ slip: { status: over.status ?? 'approved', lines: (over.lines ?? []).map((key) => ({ key })) } }),
  };
  const conversations = { getOrCreateDirect: async () => ({ id: 'conv-1' }) };
  const messages = { send: async (i: unknown) => { sent.push(i); return { id: 'msg-1' }; } };
  const svc = new PayrollSlipSendService(engine as never, conversations as never, messages as never);
  return { svc, sent, recorded };
}
const image = { objectKey: 'conversations/conv-1/abc', mimeType: 'image/png', byteSize: 1234, width: 780, height: 900 };

describe('PD-82 payslip send', () => {
  it('the message is the owner\'s exact wording, with جَوِّد diacritics', () => {
    expect(payslipMessage('أحمد علي', '2026-12')).toBe(EXACT);
    expect(monthLabelAr('2027-01')).toBe('يناير 2027');
  });

  it('a KPI and/or grant line adds ONE warm sentence after the fixed text; with neither the text is exactly the fixed one', async () => {
    const kpi = ' تم إضافة KPIs لحضرتك في القسيمة.';
    const grant = ' تم إضافة منحة لحضرتك في القسيمة.';
    const both = ' تم إضافة KPIs ومنحة لحضرتك في القسيمة.';
    expect(payslipMessage('أحمد علي', '2026-12', [{ key: 'hours' }, { key: 'name_request' }, { key: 'deduction' }, { key: 'sales_commission' }])).toBe(EXACT);
    expect(payslipMessage('أحمد علي', '2026-12', [{ key: 'kpi' }])).toBe(EXACT + kpi);
    expect(payslipMessage('أحمد علي', '2026-12', [{ key: 'bonus' }, { key: 'bonus' }])).toBe(EXACT + grant);
    expect(payslipMessage('أحمد علي', '2026-12', [{ key: 'kpi' }, { key: 'bonus' }])).toBe(EXACT + both);
    // open and send carry the same text, built from the slip's lines.
    expect((await build({ lines: ['kpi', 'bonus'] }).svc.open(OWNER, 'teacher', TEACHER, { month: '2026-12' })).text).toBe(EXACT + both);
    const { svc, sent } = build({ lines: ['kpi'] });
    await svc.send(OWNER, 'teacher', TEACHER, { month: '2026-12', attachment: image });
    expect(sent[0]).toMatchObject({ body: EXACT + kpi });
    expect((await build({ lines: ['hours'] }).svc.open(OWNER, 'teacher', TEACHER, { month: '2026-12' })).text).toBe(EXACT);
  });

  it('open: returns the private conversation and the exact text for an approved slip', async () => {
    const { svc } = build();
    expect(await svc.open(OWNER, 'teacher', TEACHER, { month: '2026-12' })).toEqual({ conversationId: 'conv-1', text: EXACT });
  });

  it('send: posts the image plus the exact text into the direct conversation, for a paid slip too', async () => {
    const { svc, sent } = build({ status: 'paid' });
    expect(await svc.send(OWNER, 'teacher', TEACHER, { month: '2026-12', attachment: image, clientMessageId: 'c1' })).toEqual({ conversationId: 'conv-1', messageId: 'msg-1' });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ conversationId: 'conv-1', senderId: OWNER, body: EXACT, clientMessageId: 'c1', attachments: [{ kind: 'image', mimeType: 'image/png', objectKey: image.objectKey }] });
  });

  it('PD-85: a successful send is recorded (payee, month, message); a refused one is not', async () => {
    const { svc, recorded } = build();
    await svc.send(OWNER, 'teacher', TEACHER, { month: '2026-12', attachment: image });
    expect(recorded).toHaveLength(1);
    expect(recorded[0]![0]).toBe(OWNER);
    expect(recorded[0]![1]).toMatchObject({ id: TEACHER });
    expect(recorded[0]!.slice(2)).toEqual(['2026-12', 'msg-1']);
    const bad = build({ status: 'draft' });
    await expect(bad.svc.send(OWNER, 'teacher', TEACHER, { month: '2026-12', attachment: image })).rejects.toBeInstanceOf(CommError);
    expect(bad.recorded).toHaveLength(0);
  });

  it('a draft slip is not sent (approve first)', async () => {
    const { svc, sent } = build({ status: 'draft' });
    await expect(svc.send(OWNER, 'teacher', TEACHER, { month: '2026-12', attachment: image })).rejects.toBeInstanceOf(CommError);
    await expect(svc.open(OWNER, 'teacher', TEACHER, { month: '2026-12' })).rejects.toBeInstanceOf(CommError);
    expect(sent).toHaveLength(0);
  });

  it('someone without input rights for the payee cannot send', async () => {
    const { svc, sent } = build({ canInput: false });
    await expect(svc.send(OWNER, 'teacher', TEACHER, { month: '2026-12', attachment: image })).rejects.toMatchObject({ status: 403 });
    expect(sent).toHaveLength(0);
  });

  it('never to oneself, and only a png attachment', async () => {
    await expect(build({ payee: OWNER }).svc.open(OWNER, 'staff', OWNER, { month: '2026-12' })).rejects.toBeInstanceOf(CommError);
    const { svc, sent } = build();
    await expect(svc.send(OWNER, 'teacher', TEACHER, { month: '2026-12', attachment: { ...image, mimeType: 'image/jpeg' } })).rejects.toBeInstanceOf(CommError);
    await expect(svc.send(OWNER, 'teacher', TEACHER, { month: '2026-12' })).rejects.toBeInstanceOf(CommError);
    expect(sent).toHaveLength(0);
  });
});
