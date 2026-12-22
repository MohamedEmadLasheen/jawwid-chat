/**
 * Staff tools (Chat UI group B, owner decisions 2026-10-19):
 *
 *   A. LABELS are private to each staff member -- invisible to colleagues,
 *      families and teachers; only one's own labels tag chats one can open
 *   B. QUICK REPLIES: a team library any staff member may edit, plus personal
 *      ones only their owner sees or changes
 *   C. staff only: teachers and families are refused before anything is read
 */
import { CommErrorCode } from '@platform/errors';
import { ConversationController } from '@communication/api/conversation.controller';
import { StaffToolsService } from '@communication/staff-tools/staff-tools.service';
import { randomUUID } from 'node:crypto';
import { buildGraph, seed, truncate, Scenario } from './harness';

jest.setTimeout(60_000);

const g = buildGraph();
let s: Scenario;
let groupId: string;
let tools: StaffToolsService;
let controller: ConversationController;

beforeAll(async () => { await g.prisma.$connect(); });
afterAll(async () => {
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe('truncate chat.staff_label, chat.quick_reply cascade');
  await g.prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe('truncate chat.staff_label, chat.quick_reply cascade');
  s = await seed(g.prisma);
  g.coverage.onDutyId = s.ownerId;
  groupId = (await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId)).id;
  tools = new StaffToolsService(g.prisma, g.conversations);
  controller = new ConversationController(g.conversations, g.messages, g.calls, g.authz, tools);
});

const code = (c: CommErrorCode) => expect.objectContaining({ code: c });

describe('A · labels are private to each staff member', () => {
  it('tags a chat with one\'s own labels; the chat list shows them to that person only', async () => {
    const late = await tools.createLabel(s.ownerId, { name: 'Late payment', color: '3' });
    const vip = await tools.createLabel(s.ownerId, { name: 'VIP', color: '5' });
    const set = await tools.setConversationLabels(s.ownerId, groupId, [late.id, vip.id]);
    expect(set.labels.map((l) => l.name)).toEqual(['Late payment', 'VIP']);

    const mine = (await controller.list(s.ownerId)).conversations.find((c) => c.id === groupId)!;
    expect(mine.labels?.map((l) => l.id).sort()).toEqual([late.id, vip.id].sort());

    // An unrelated colleague sees none of it; a family member does not even get the field.
    expect((await tools.labelsFor(s.otherAdminId, [groupId])).get(groupId)).toBeUndefined();
    const parent = (await controller.list(s.parentId)).conversations.find((c) => c.id === groupId)!;
    expect(Object.keys(parent)).not.toContain('labels');
  });

  it('another person\'s label is absent: it cannot be renamed, deleted or applied', async () => {
    const theirs = await tools.createLabel(s.managerId, { name: 'Manager only', color: '1' });
    await expect(tools.updateLabel(s.ownerId, theirs.id, { name: 'mine now' })).rejects.toEqual(code(CommErrorCode.STAFF_TOOL_NOT_FOUND));
    await expect(tools.deleteLabel(s.ownerId, theirs.id)).rejects.toEqual(code(CommErrorCode.STAFF_TOOL_NOT_FOUND));
    await expect(tools.setConversationLabels(s.ownerId, groupId, [theirs.id])).rejects.toEqual(code(CommErrorCode.STAFF_TOOL_NOT_FOUND));
  });

  it('setting one\'s labels never touches a colleague\'s tagging of the same chat', async () => {
    const managerLabel = await tools.createLabel(s.managerId, { name: 'Escalated', color: '2' });
    await g.prisma.conversationLabel.create({ data: { labelId: managerLabel.id, conversationId: groupId } });
    const mine = await tools.createLabel(s.ownerId, { name: 'Follow up', color: '4' });
    await tools.setConversationLabels(s.ownerId, groupId, [mine.id]);
    await tools.setConversationLabels(s.ownerId, groupId, []);
    expect(await g.prisma.conversationLabel.count({ where: { labelId: managerLabel.id } })).toBe(1);
  });

  it('cannot tag a chat one cannot open; names are unique per person; deleting a label untags', async () => {
    const label = await tools.createLabel(s.otherAdminId, { name: 'Mine', color: '6' });
    await expect(tools.setConversationLabels(s.otherAdminId, groupId, [label.id])).rejects.toBeTruthy();
    await expect(tools.createLabel(s.otherAdminId, { name: ' mine ', color: '1' })).rejects.toEqual(code(CommErrorCode.STAFF_TOOL_CONFLICT));
    // The same name is fine for someone else: it is their own list.
    await expect(tools.createLabel(s.ownerId, { name: 'Mine', color: '1' })).resolves.toBeTruthy();

    const own = await tools.createLabel(s.ownerId, { name: 'Temp', color: '2' });
    await tools.setConversationLabels(s.ownerId, groupId, [own.id]);
    await tools.deleteLabel(s.ownerId, own.id);
    expect(await g.prisma.conversationLabel.count({ where: { labelId: own.id } })).toBe(0);
  });

  it('refuses a colour outside the palette and an empty or long name', async () => {
    await expect(tools.createLabel(s.ownerId, { name: 'x', color: 'red' })).rejects.toEqual(code(CommErrorCode.STAFF_TOOL_INVALID));
    await expect(tools.createLabel(s.ownerId, { name: '  ', color: '1' })).rejects.toEqual(code(CommErrorCode.STAFF_TOOL_INVALID));
    await expect(tools.createLabel(s.ownerId, { name: 'x'.repeat(41), color: '1' })).rejects.toEqual(code(CommErrorCode.STAFF_TOOL_INVALID));
  });
});

describe('B · quick replies: a team library, and personal ones', () => {
  it('a team reply is seen and edited by any staff member; a personal one only by its owner', async () => {
    const team = await tools.createQuickReply(s.ownerId, { shortcut: '/schedule', body: 'Classes are Sunday to Thursday.', scope: 'team' });
    expect(team.shortcut).toBe('schedule'); // a typed leading slash is not part of it
    const personal = await tools.createQuickReply(s.ownerId, { shortcut: 'sig', body: '— Admin A', scope: 'mine' });

    const colleague = await tools.quickReplies(s.managerId);
    expect(colleague.team.map((r) => r.id)).toEqual([team.id]);
    expect(colleague.mine).toEqual([]);
    await expect(tools.updateQuickReply(s.managerId, team.id, { body: 'Classes are Sunday to Wednesday.' })).resolves.toEqual(
      expect.objectContaining({ body: 'Classes are Sunday to Wednesday.', scope: 'team' }),
    );
    await expect(tools.updateQuickReply(s.managerId, personal.id, { body: 'hijacked' })).rejects.toEqual(code(CommErrorCode.STAFF_TOOL_NOT_FOUND));
    await expect(tools.deleteQuickReply(s.managerId, personal.id)).rejects.toEqual(code(CommErrorCode.STAFF_TOOL_NOT_FOUND));
    expect((await tools.quickReplies(s.ownerId)).mine.map((r) => r.body)).toEqual(['— Admin A']);
  });

  it('a shortcut is unique within its library, and may be Arabic', async () => {
    await tools.createQuickReply(s.ownerId, { shortcut: 'مرحبا', body: 'أهلًا وسهلًا!', scope: 'team' });
    await expect(tools.createQuickReply(s.managerId, { shortcut: 'مرحبا', body: 'again', scope: 'team' })).rejects.toEqual(
      code(CommErrorCode.STAFF_TOOL_CONFLICT),
    );
    // The same shortcut as a personal reply is a different library.
    await expect(tools.createQuickReply(s.managerId, { shortcut: 'مرحبا', body: 'mine', scope: 'mine' })).resolves.toBeTruthy();
    await expect(tools.createQuickReply(s.ownerId, { shortcut: 'two words', body: 'x', scope: 'team' })).rejects.toEqual(
      code(CommErrorCode.STAFF_TOOL_INVALID),
    );
  });
});

describe('C · staff only', () => {
  it('teachers and families are refused before anything is read', async () => {
    for (const who of [s.teacherId, s.parentId]) {
      await expect(tools.labels(who)).rejects.toEqual(code(CommErrorCode.STAFF_TOOLS_DENIED));
      await expect(tools.quickReplies(who)).rejects.toEqual(code(CommErrorCode.STAFF_TOOLS_DENIED));
      await expect(tools.createQuickReply(who, { shortcut: 'x', body: 'y', scope: 'mine' })).rejects.toEqual(
        code(CommErrorCode.STAFF_TOOLS_DENIED),
      );
    }
  });
});

describe('D · supervisor tabs and labels shared with the cover (owner, 2026-12-22)', () => {
  async function addStaff(name: string, role: string): Promise<string> {
    const id = randomUUID();
    await g.prisma.$transaction([
      g.prisma.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`),
      g.prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, $2, $3, true)`, id, name, role),
    ]);
    return id;
  }
  /** A standing backup of `primary`, in her department, the link already old enough to count. */
  async function addBackup(primary: string): Promise<string> {
    const id = await addStaff('backup_k', 'coverage');
    await g.prisma.$executeRawUnsafe(
      `insert into chat.department_member (staff_id, organization_id, department_id, position)
       values ($1::uuid, chat.default_organization_id(), $2::uuid, 'backup_supervisor')`, id, s.departmentId);
    await g.prisma.$executeRawUnsafe(
      `insert into chat.supervisor_backup (organization_id, primary_id, backup_id, activated_at, created_at)
       values (chat.default_organization_id(), $1::uuid, $2::uuid, now() - interval '1 hour', now() - interval '1 hour')`, primary, id);
    return id;
  }

  it('the backup reads and writes the primary\'s labels and members; changes show both ways', async () => {
    const backup = await addBackup(s.ownerId);
    const zienab = await tools.createLabel(s.ownerId, { name: 'Late payment', color: '3' });
    await tools.setConversationLabels(s.ownerId, groupId, [zienab.id]);

    // The backup sees the primary's label on the primary's chat, marked editable, owned by the primary.
    const seen = (await tools.labelsFor(backup, [groupId])).get(groupId)!;
    expect(seen).toEqual([expect.objectContaining({ id: zienab.id, ownerId: s.ownerId, canEdit: true })]);
    expect((await tools.labels(backup)).labels.map((l) => l.id)).toContain(zienab.id);

    // She adds a member, creates a label in the primary's name, renames and removes: the primary sees all of it.
    const vip = await tools.createLabel(backup, { name: 'VIP', color: '5' }, s.ownerId);
    expect(vip.ownerId).toBe(s.ownerId);
    await tools.setConversationLabels(backup, groupId, [zienab.id, vip.id], s.ownerId);
    expect((await tools.labelsFor(s.ownerId, [groupId])).get(groupId)!.map((l) => l.name)).toEqual(['Late payment', 'VIP']);
    await tools.updateLabel(backup, vip.id, { name: 'VIP 2' });
    await tools.setConversationLabels(backup, groupId, [vip.id], s.ownerId);
    expect((await tools.labelsFor(s.ownerId, [groupId])).get(groupId)!.map((l) => l.name)).toEqual(['VIP 2']);
    await tools.deleteLabel(s.ownerId, vip.id);
    expect((await tools.labelsFor(backup, [groupId])).get(groupId)).toBeUndefined();

    // The backup's own private labels stay hers.
    const own = await tools.createLabel(backup, { name: 'Mine', color: '1' });
    expect(own.ownerId).toBe(backup);
    expect((await tools.labels(s.ownerId)).labels.map((l) => l.id)).not.toContain(own.id);
  });

  it('pins and internal notes are the chat\'s own: the backup pins, the primary sees her note, and the reverse', async () => {
    const backup = await addBackup(s.ownerId);
    const first = await g.messages.send({ conversationId: groupId, senderId: s.ownerId, body: 'Zoom lesson', clientMessageId: randomUUID() });
    await g.messages.pin(first.id, backup);
    const note = await g.messages.send({ conversationId: groupId, senderId: backup, body: 'night note', visibility: 'internal', clientMessageId: randomUUID() });
    const asPrimary = await g.messages.list({ conversationId: groupId, actorId: s.ownerId });
    expect(asPrimary.messages.find((m) => m.id === first.id)?.pinned).toBe(true);
    expect(asPrimary.messages.map((m) => m.id)).toContain(note.id);
    await g.messages.unpin(first.id, s.ownerId);
    const asBackup = await g.messages.list({ conversationId: groupId, actorId: backup });
    expect(asBackup.messages.find((m) => m.id === first.id)?.pinned).toBe(false);
  });

  it('a colleague who covers nobody cannot touch the primary\'s labels', async () => {
    const lab = await tools.createLabel(s.ownerId, { name: 'Private', color: '2' });
    await expect(tools.updateLabel(s.otherAdminId, lab.id, { name: 'x' })).rejects.toEqual(code(CommErrorCode.STAFF_TOOL_NOT_FOUND));
    await expect(tools.createLabel(s.otherAdminId, { name: 'y', color: '1' }, s.ownerId)).rejects.toEqual(code(CommErrorCode.STAFF_TOOL_NOT_FOUND));
    expect((await tools.labels(s.otherAdminId)).labels.map((l) => l.id)).not.toContain(lab.id);
  });

  it('who sees which tab', async () => {
    const backup = await addBackup(s.ownerId);
    const names = async (id: string) => (await tools.supervisorTabs(id)).tabs.map((t) => t.id);
    // The primary sees only her own; her colleague supervisor only hers.
    expect(await names(s.ownerId)).toEqual([s.ownerId]);
    expect(await names(s.otherAdminId)).toEqual([s.otherAdminId]);
    // The backup sees the primary she covers, and nothing else.
    expect(await names(backup)).toEqual([s.ownerId]);
    expect((await tools.supervisorTabs(backup)).tabs[0]!.canLabel).toBe(true);
    expect((await tools.supervisorTabs(s.managerId)).tabs.every((t) => t.canLabel === true)).toBe(true);
    // The department manager sees both supervisors of her department.
    expect((await names(s.managerId)).sort()).toEqual([s.ownerId, s.otherAdminId].sort());
    // The super admin sees every supervisor.
    const sa = await addStaff('sa', 'super_admin');
    expect((await names(sa)).sort()).toEqual([s.ownerId, s.otherAdminId].sort());
    // A manager of ANOTHER department sees none of them.
    const other = await addStaff('mgr_t', 'manager');
    await g.prisma.$executeRawUnsafe(`insert into chat.department (kind, display_name, manager_id) values ('teachers', 'teachers', $1::uuid)`, other);
    expect(await names(other)).toEqual([]);
  });

  it('a manager (her department) and the super admin (all) EDIT the primary\'s labels and members; another department\'s manager cannot', async () => {
    const lab = await tools.createLabel(s.ownerId, { name: 'Escalated', color: '4' });
    await tools.setConversationLabels(s.ownerId, groupId, [lab.id]);
    expect((await tools.labelsFor(s.managerId, [groupId])).get(groupId)).toEqual([expect.objectContaining({ id: lab.id, canEdit: true })]);
    const made = await tools.createLabel(s.managerId, { name: 'Mgr made', color: '2' }, s.ownerId);
    expect(made.ownerId).toBe(s.ownerId);
    await tools.setConversationLabels(s.managerId, groupId, [lab.id, made.id], s.ownerId);
    expect((await tools.labelsFor(s.ownerId, [groupId])).get(groupId)!.map((l) => l.name)).toEqual(['Escalated', 'Mgr made']);
    await tools.updateLabel(s.managerId, made.id, { name: 'Renamed' });
    await tools.deleteLabel(s.managerId, made.id);

    const sa = await addStaff('sa2', 'super_admin');
    await tools.updateLabel(sa, lab.id, { name: 'By super admin' });
    await tools.setConversationLabels(sa, groupId, [], s.ownerId);
    expect((await tools.labelsFor(s.ownerId, [groupId])).get(groupId)).toBeUndefined();

    const other = await addStaff('mgr_t2', 'manager');
    await g.prisma.$executeRawUnsafe(`insert into chat.department (kind, display_name, manager_id) values ('teachers', 'teachers', $1::uuid)`, other);
    await expect(tools.updateLabel(other, lab.id, { name: 'x' })).rejects.toEqual(code(CommErrorCode.STAFF_TOOL_NOT_FOUND));
    await expect(tools.createLabel(other, { name: 'y', color: '1' }, s.ownerId)).rejects.toEqual(code(CommErrorCode.STAFF_TOOL_NOT_FOUND));
  });

  it('a handover substitute keeps the tab after the shift ends, but no longer writes the labels', async () => {
    const sub = await addStaff('night', 'coverage');
    const hid = randomUUID();
    await g.prisma.$executeRawUnsafe(
      `insert into chat.shift_handover (id, organization_id, primary_staff_id, substitute_staff_id, created_by)
       values ($1::uuid, chat.default_organization_id(), $2::uuid, $3::uuid, $2::uuid)`, hid, s.ownerId, sub);
    expect((await tools.supervisorTabs(sub)).tabs.map((t) => t.id)).toEqual([s.ownerId]);
    expect(await tools.coveredNow(sub)).toEqual([s.ownerId]);
    await g.prisma.$executeRawUnsafe(`update chat.shift_handover set ended_at = now(), ended_by = created_by where id = $1::uuid`, hid);
    expect((await tools.supervisorTabs(sub)).tabs.map((t) => t.id)).toEqual([s.ownerId]);
    expect(await tools.coveredNow(sub)).toEqual([]);
  });
});
