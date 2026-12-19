import { ActorKind } from '../../../src/communication/contracts/vocab';
import { SchedulingService } from '../../../src/lessons/scheduling.service';
import { TEACHER_BUSY_NOTE, teacherClashesAt } from '../../../src/lessons/trial-times';

const START = '2031-03-03T08:00:00.000Z';
const row = { id: 'l-9', starts_at: new Date('2031-03-03T08:15:00Z'), ends_at: new Date('2031-03-03T08:45:00Z'), kind: 'regular', learner_name: 'Yusuf' };

describe('the warning before a make-up is saved (read only, never blocks)', () => {
  it('teacherClashesAt names the teacher\'s overlapping lessons', async () => {
    const db = { $queryRaw: jest.fn().mockResolvedValue([row]) };
    const out = await teacherClashesAt(db as never, 't-1', new Date(START), new Date('2031-03-03T08:30:00Z'), 'l-1');
    expect(out).toEqual([{ lessonId: 'l-9', startsAt: '2031-03-03T08:15:00.000Z', endsAt: '2031-03-03T08:45:00.000Z', kind: 'regular', learnerName: 'Yusuf' }]);
  });

  function service(kind: ActorKind, rows: unknown[]) {
    const lesson = { id: 'l-1', teacherId: 't-1', learnerId: 'n-1', startsAt: new Date('2031-03-01T08:00:00Z'), endsAt: new Date('2031-03-01T08:30:00Z') };
    const svc = Object.create(SchedulingService.prototype) as Record<string, unknown>;
    svc.conversations = { requireActor: jest.fn().mockResolvedValue({ kind, actorId: 'a-1' }) };
    svc.lessons = { load: jest.fn().mockResolvedValue({ lesson, standing: {} }) };
    svc.requireAct = jest.fn();
    svc.assertOwed = jest.fn().mockResolvedValue(undefined);
    svc.prisma = { $queryRaw: jest.fn().mockResolvedValue(rows) };
    return svc as unknown as SchedulingService;
  }

  it('staff get the clash with the child\'s name, the note in both languages and the lesson\'s own length', async () => {
    const out = await service(ActorKind.STAFF, [row]).makeupClash('a-1', 'l-1', START);
    expect(out.busy).toBe(true);
    expect(out.note).toEqual(TEACHER_BUSY_NOTE);
    expect(out.note?.en).toBe('The teacher has a lesson at the same time');
    expect(out.endsAt).toBe('2031-03-03T08:30:00.000Z');
    expect(out.clashes[0]).toMatchObject({ learnerName: 'Yusuf', kind: 'regular' });
  });

  it('a family is told the time is taken, never whose lesson it is', async () => {
    const out = await service(ActorKind.CONTACT, [row]).makeupClash('a-1', 'l-1', START);
    expect(out.busy).toBe(true);
    expect(out.clashes[0]).not.toHaveProperty('learnerName');
  });

  it('no clash: not busy, no note', async () => {
    const out = await service(ActorKind.STAFF, []).makeupClash('a-1', 'l-1', START);
    expect(out).toMatchObject({ busy: false, note: null, clashes: [] });
  });

  it('a missing or malformed time is refused', async () => {
    await expect(service(ActorKind.STAFF, []).makeupClash('a-1', 'l-1', undefined)).rejects.toThrow();
  });
});
