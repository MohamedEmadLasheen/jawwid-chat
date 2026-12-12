import type { PrismaService } from '@platform/prisma.service';
import { PrismaIdentityService, actorRefKey } from '@platform/identity.service';
import { ActorKind } from '@communication/contracts/vocab';
import { toMessageDto } from '@communication/contracts/dto';

/**
 * The verified badge is a fact about the ORGANIZATION: it is set for every staff member and teacher of an organization
 * that has its official academy account (the one `chat.staff.is_official_academy` row), and for nobody else. It is
 * never a per-person flag, and never set for a parent.
 */
const ORG_A = 'aaaaaaaa-0000-0000-0000-00000000000a';
const ORG_B = 'bbbbbbbb-0000-0000-0000-00000000000b';

const person = (id: string, org: string, extra: object = {}) => ({
  id, name: id, role: 'manager', isActive: true, leftAt: null, organizationId: org, ...extra,
});

function fakePrisma(): PrismaService {
  const staff = [
    person('academy', ORG_A, { role: 'super_admin', isOfficialAcademy: true }),
    person('manager', ORG_A),
    person('supervisor', ORG_A, { role: 'admin' }),
    person('other-org-staff', ORG_B),
  ];
  const teachers = [person('teacher', ORG_A), person('other-org-teacher', ORG_B)];
  const contacts = [{ id: 'parent', name: 'parent', isActive: true, familyId: 'f', canMessage: true, organizationId: ORG_A, family: { language: 'ar' } }];
  const inList = (arr: string[] | undefined, v: string) => !arr || arr.includes(v);
  return {
    staff: {
      findMany: async (a: { where: { id?: { in: string[] }; organizationId?: { in: string[] }; isOfficialAcademy?: boolean } }) =>
        staff.filter((r) => inList(a.where.id?.in, r.id) && inList(a.where.organizationId?.in, r.organizationId) && (a.where.isOfficialAcademy === undefined || (r as { isOfficialAcademy?: boolean }).isOfficialAcademy === a.where.isOfficialAcademy)),
      findUnique: async (a: { where: { id: string } }) => staff.find((r) => r.id === a.where.id) ?? null,
    },
    teacher: {
      findMany: async (a: { where: { id: { in: string[] } } }) => teachers.filter((r) => a.where.id.in.includes(r.id)),
      findUnique: async (a: { where: { id: string } }) => teachers.find((r) => r.id === a.where.id) ?? null,
    },
    contact: {
      findMany: async (a: { where: { id: { in: string[] } } }) => contacts.filter((r) => a.where.id.in.includes(r.id)),
      findUnique: async (a: { where: { id: string } }) => contacts.find((r) => r.id === a.where.id) ?? null,
    },
  } as unknown as PrismaService;
}

const ref = (id: string, kind: string) => ({ actorId: id, actorKind: kind });

describe('verified organization', () => {
  const identity = new PrismaIdentityService(fakePrisma());

  it('every staff member and teacher of the academy organization is verified; the single flagged row stays the only flag', async () => {
    const r = await identity.resolveActors([
      ref('academy', ActorKind.STAFF), ref('manager', ActorKind.STAFF), ref('supervisor', ActorKind.STAFF), ref('teacher', ActorKind.TEACHER),
    ]);
    for (const [id, kind] of [['academy', 'staff'], ['manager', 'staff'], ['supervisor', 'staff'], ['teacher', 'teacher']]) {
      expect(r.get(actorRefKey(ref(id, kind)))?.verifiedOrganization).toBe(true);
    }
    // Only the flagged row is "the official academy account".
    expect(r.get(actorRefKey(ref('academy', 'staff')))?.officialAcademy).toBe(true);
    expect(r.get(actorRefKey(ref('manager', 'staff')))?.officialAcademy).toBeUndefined();
  });

  it('nobody is verified in an organization without the flag, and a parent never is', async () => {
    const r = await identity.resolveActors([
      ref('other-org-staff', ActorKind.STAFF), ref('other-org-teacher', ActorKind.TEACHER), ref('parent', ActorKind.CONTACT),
    ]);
    for (const [id, kind] of [['other-org-staff', 'staff'], ['other-org-teacher', 'teacher'], ['parent', 'contact']]) {
      expect(r.get(actorRefKey(ref(id, kind)))?.verifiedOrganization).toBeUndefined();
    }
  });

  it('resolveActor (single) agrees', async () => {
    expect((await identity.resolveActor('manager'))?.verifiedOrganization).toBe(true);
    expect((await identity.resolveActor('other-org-staff'))?.verifiedOrganization).toBeUndefined();
    expect((await identity.resolveActor('parent'))?.verifiedOrganization).toBeUndefined();
  });

  it('the call initiator path (resolveForAccount) carries it too, for staff and for a teacher', async () => {
    // The call invite is built from the account's own actor, not from resolveActors.
    const asStaff = (id: string) => ({ ...person(id, ORG_A), accountId: 'acc-' + id });
    const withAccounts = fakePrisma() as unknown as { staff: Record<string, unknown>; teacher: Record<string, unknown> };
    const staffRows = [asStaff('manager')];
    withAccounts.staff.findFirst = async () => staffRows[0];
    withAccounts.teacher.findUnique = async () => person('teacher', ORG_A);
    const svc = new PrismaIdentityService(withAccounts as unknown as PrismaService);
    expect((await svc.resolveForAccount({ id: 'acc-manager', kind: 'staff', organizationId: ORG_A }))?.verifiedOrganization).toBe(true);
    expect((await svc.resolveForAccount({ id: 'acc-teacher', kind: 'teacher', organizationId: ORG_A }))?.verifiedOrganization).toBe(true);
  });

  it('a message carries authorVerified for the DISPLAYED author, and nothing for anyone else', async () => {
    const authors = await identity.resolveActors([
      ref('manager', ActorKind.STAFF), ref('supervisor', ActorKind.STAFF), ref('parent', ActorKind.CONTACT), ref('other-org-staff', ActorKind.STAFF),
    ]);
    const row = (authorType: string, authorId: string, extra: object = {}) =>
      ({ id: 'm', conversationId: 'c', seq: BigInt(1), authorType, authorId, deletedForAll: false, editedAt: null, deletedAt: null,
         createdAt: new Date(0), attachments: [], reactions: [], receipts: [], card: null, ...extra }) as unknown as Parameters<typeof toMessageDto>[0];

    expect(toMessageDto(row('staff', 'manager'), new Map(), authors).authorVerified).toBe(true);
    expect(toMessageDto(row('contact', 'parent'), new Map(), authors).authorVerified).toBeUndefined();
    expect(toMessageDto(row('staff', 'other-org-staff'), new Map(), authors).authorVerified).toBeUndefined();
    // Substituted (PD-61): the badge follows the name shown to the viewer, i.e. the supervisor it is shown under.
    const covered = toMessageDto(row('staff', 'manager', { displayAuthorId: 'supervisor' }), new Map(), authors);
    expect(covered.authorId).toBe('supervisor');
    expect(covered.authorVerified).toBe(true);
  });
});
