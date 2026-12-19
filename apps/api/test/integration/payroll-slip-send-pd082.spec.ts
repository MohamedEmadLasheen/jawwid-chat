/**
 * PD-82 part B: إرسال, on the real schema. The payslip image and the owner's exact message reach the private (direct) conversation between
 * the sender and the person; only an approved or paid slip is sent; nobody sends their own; a person without input rights cannot send.
 * Synthetic people only; a fixed past month.
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { PayrollTabsService } from '../../src/payroll-tabs/payroll-tabs.service';
import { PayrollEngineService } from '../../src/payroll-engine/payroll-engine.service';
import { PayrollSlipSendService, payslipMessage } from '../../src/payroll-engine/payroll-slip-send.service';
import { TeacherPayFeedReader } from '../../src/teacher-file/teacher-pay-feed.reader';
import { MoneyOutService } from '../../src/money-out/money-out.service';
import { LocalFsBlobStore } from '@communication/attachments/blob-store';
import { buildGraph, seed, seedManagerOf, seedSuperAdmin, truncate } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const { prisma } = g;
const out = new MoneyOutService(prisma, g.identity, g.audit, {} as never);
const pay = new TeacherPayFeedReader(prisma);
const tabs = new PayrollTabsService(prisma, g.identity, g.audit, out);
const engine = new PayrollEngineService(prisma, g.audit, tabs, pay);
const sender = new PayrollSlipSendService(engine, g.conversations, g.messages);

const MONTH = '2026-11';
let ownerId: string;
let salesMgr: string;
let salesStaff: string;

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
/** The image as the client uploads it: authorized for the conversation, then its bytes stored. */
async function uploaded(conversationId: string, actor: string) {
  const auth = await g.attachments.authorizeUpload({ conversationId, actorId: actor, kind: 'image', mimeType: 'image/png', byteSize: PNG.length });
  await new LocalFsBlobStore().put(auth.objectKey, 'image/png', PNG);
  return { objectKey: auth.objectKey, mimeType: 'image/png', byteSize: PNG.length, width: 1560, height: 1800 };
}

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? e.code : `other:${(e as Error).message}`; }
};

async function clean() {
  await prisma.$executeRawUnsafe(`truncate chat.payroll_slip_history, chat.payroll_advance_deduction, chat.payroll_slip, chat.payroll_advance, chat.payroll_line, chat.payroll_month_input, chat.payroll_name_request, chat.payroll_payee, chat.salary_entry_history, chat.salary_entry, chat.month_salary, chat.fin_view_log cascade`);
  await prisma.$executeRawUnsafe(`truncate chat.fin_period_lock`);
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
}
beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => { await clean(); await prisma.$executeRawUnsafe(`update chat.config set value = '{"staff":[]}'::jsonb where key = 'feature.payroll_tabs'`); await prisma.$disconnect(); });
beforeEach(async () => {
  await clean();
  await seed(prisma);
  ownerId = await seedSuperAdmin(prisma, 'owner_send');
  salesMgr = await seedManagerOf(prisma, 'sales', 'manager_sales_send');
  salesStaff = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'Sales Person Send', 'admin', true)`, salesStaff);
  await prisma.$executeRawUnsafe(`insert into chat.department_member (staff_id, organization_id, department_id, position) select $1::uuid, organization_id, id, 'supervisor' from chat.department where kind = 'sales'`, salesStaff);
  await prisma.$executeRawUnsafe(`update chat.config set value = $1::jsonb where key = 'feature.payroll_tabs'`, JSON.stringify({ staff: [ownerId, salesMgr] }));
  await prisma.$executeRawUnsafe(`insert into chat.fin_fx_rate (currency, rate_date, units_per_usd, source, created_by) values ('EGP', '2026-11-01', 50, 'manual', $1::uuid)`, ownerId);
  await engine.setPayee(salesMgr, { kind: 'staff', id: salesStaff, dept: 'sales', base: '8000.00' });
});

describe('PD-82 payslip send, on the real schema', () => {
  it('a draft is refused; an approved slip is posted into the private conversation with the image and the exact text', async () => {
    expect(await codeOf(sender.open(ownerId, 'staff', salesStaff, { month: MONTH }))).toBe(CommErrorCode.FINANCE_CLOSED);
    await engine.approve(ownerId, 'staff', salesStaff, { month: MONTH });
    const opened = await sender.open(ownerId, 'staff', salesStaff, { month: MONTH });
    expect(opened.text).toBe(payslipMessage('Sales Person Send', MONTH));
    expect(opened.text).toContain('جَوِّد');
    const image = await uploaded(opened.conversationId, ownerId);
    const key = image.objectKey;
    const sent = await sender.send(ownerId, 'staff', salesStaff, { month: MONTH, clientMessageId: 'c-1', attachment: image });
    expect(sent.conversationId).toBe(opened.conversationId);
    const [m] = await prisma.$queryRawUnsafe<{ body: string; author_id: string }[]>(`select body, author_id::text from chat.message where id = $1::uuid`, sent.messageId);
    expect(m).toMatchObject({ body: opened.text, author_id: ownerId });
    const [att] = await prisma.$queryRawUnsafe<{ kind: string; mime_type: string; object_key: string }[]>(`select kind, mime_type, object_key from chat.message_attachment where message_id = $1::uuid`, sent.messageId);
    expect(att).toEqual({ kind: 'image', mime_type: 'image/png', object_key: key });
    // It is a conversation of exactly the two of them.
    const members = await prisma.$queryRawUnsafe<{ actor_id: string }[]>(`select actor_id::text from chat.conversation_member where conversation_id = $1::uuid order by 1`, opened.conversationId);
    expect(members.map((x) => x.actor_id).sort()).toEqual([ownerId, salesStaff].sort());
  });

  it('a paid slip may be sent again; a retry with the same clientMessageId posts one message', async () => {
    await engine.approve(ownerId, 'staff', salesStaff, { month: MONTH });
    await engine.markPaid(ownerId, 'staff', salesStaff, { month: MONTH });
    const { conversationId } = await sender.open(ownerId, 'staff', salesStaff, { month: MONTH });
    const attachment = await uploaded(conversationId, ownerId);
    const a = await sender.send(ownerId, 'staff', salesStaff, { month: MONTH, clientMessageId: 'same', attachment });
    const b = await sender.send(ownerId, 'staff', salesStaff, { month: MONTH, clientMessageId: 'same', attachment });
    expect(b.messageId).toBe(a.messageId);
  });

  it('an image from another conversation is refused (the key must belong to the private conversation)', async () => {
    await engine.approve(ownerId, 'staff', salesStaff, { month: MONTH });
    const attachment = { objectKey: `conversations/${randomUUID()}/${randomUUID()}`, mimeType: 'image/png', byteSize: 10 };
    expect(await codeOf(sender.send(ownerId, 'staff', salesStaff, { month: MONTH, attachment }))).not.toBe('ok');
  });

  it('the department manager who enters the inputs may send once the owner approved; someone outside the feature is answered as if it did not exist', async () => {
    // The Sales manager has input rights, so once the owner approves, the manager may send too.
    await engine.approve(ownerId, 'staff', salesStaff, { month: MONTH });
    expect((await sender.open(salesMgr, 'staff', salesStaff, { month: MONTH })).text).toContain('Sales Person Send');
    // Someone outside the feature is answered as if the page did not exist.
    const outsider = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'outsider_send', 'admin', true)`, outsider);
    expect(await codeOf(sender.open(outsider, 'staff', salesStaff, { month: MONTH }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
  });

  it('PD-85: a send is recorded (queryable on the slip and the list); a retry changes nothing; un-approving clears it; a draft is never sent', async () => {
    const listed = async () => (await engine.list(ownerId, 'sales', MONTH));
    expect((await listed()).slips[0]!.sentAt).toBeNull();
    await engine.approve(ownerId, 'staff', salesStaff, { month: MONTH });
    expect((await listed()).slips[0]!.sentAt).toBeNull();
    expect((await listed()).totals.sentCount).toBe(0);
    const { conversationId } = await sender.open(ownerId, 'staff', salesStaff, { month: MONTH });
    const attachment = await uploaded(conversationId, ownerId);
    await sender.send(ownerId, 'staff', salesStaff, { month: MONTH, clientMessageId: 'rec-1', attachment });
    const first = (await listed()).slips[0]!.sentAt;
    expect(first).toBeInstanceOf(Date);
    expect((await listed()).totals.sentCount).toBe(1);
    expect((await engine.slip(ownerId, 'staff', salesStaff, MONTH)).slip.sentAt).toEqual(first);
    // The same message again (a retry) does not move the time.
    await sender.send(ownerId, 'staff', salesStaff, { month: MONTH, clientMessageId: 'rec-1', attachment });
    expect((await listed()).slips[0]!.sentAt).toEqual(first);
    // Another month has its own slips: nobody is sent there.
    expect((await engine.list(ownerId, 'sales', '2026-10')).slips[0]!.sentAt).toBeNull();
    // Taking the approval back removes the slip and its sent record: approving again starts unsent.
    await engine.unapprove(ownerId, 'staff', salesStaff, { month: MONTH, reason: 'fix' });
    expect((await listed()).slips[0]!.sentAt).toBeNull();
    await engine.approve(ownerId, 'staff', salesStaff, { month: MONTH });
    expect((await listed()).slips[0]!.sentAt).toBeNull();
    const [{ n }] = await prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from chat.payroll_slip_send`);
    expect(n).toBe(0);
  });

  it('never to oneself', async () => {
    expect(await codeOf(sender.open(salesStaff, 'staff', salesStaff, { month: MONTH }))).not.toBe('ok');
  });
});
