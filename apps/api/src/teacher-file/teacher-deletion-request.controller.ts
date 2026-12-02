import { Body, Controller, Get, HttpCode, Param, Post, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { CommError, CommErrorCode } from '../platform/errors';
import { Requires } from '../platform/permissions/route-access';
import { PrismaService } from '../platform/prisma.service';
import { TeacherDeletionRequestService } from '../account-deletion/teacher-deletion-request.service';
import { AccountDeletionService } from '../account-deletion/account-deletion.service';
import { TeacherFileService } from './teacher-file.service';

const COMPLETE_REFUSAL = 'only the Teachers manager or the super admin closes and deletes a teacher’s account';

/**
 * PD-56 O-3 on the Teacher File: the teacher asked to delete their account
 * while lessons, students or payroll were open.
 *
 *   GET  /teacher-files/:teacherId/deletion-request           the banner: the
 *        request, its deadline, what is still open, and whether this reader
 *        may complete it. Whoever may read the Teacher File (PD-10), for a
 *        teacher in their scope (PD-35, requireTeacher).
 *   POST /teacher-files/:teacherId/deletion-request/complete  {confirm: true}
 *        "Close and delete account": the request is completed and the
 *        erasure runs. PD-43's offboarding rule -- the super admin, or the
 *        Teachers manager -- for a teacher in their scope.
 */
@Controller('teacher-files/:teacherId/deletion-request')
@UseFilters(CommErrorFilter)
export class TeacherDeletionRequestController {
  constructor(
    private readonly files: TeacherFileService,
    private readonly requests: TeacherDeletionRequestService,
    private readonly prisma: PrismaService,
    private readonly deletion: AccountDeletionService,
  ) {}

  @Requires('teacher_files.view')
  @Get()
  async read(@ActorId() actorId: string, @Param('teacherId') teacherId: string) {
    const { actor } = await this.files.gate(actorId, (a) => a.canView);
    const teacher = await this.files.requireTeacher(actor, teacherId);
    const { onboarding } = await this.files.onboardingGate(actorId, () => true);
    return this.requests.forTeacher(teacher.id, onboarding.canOffboard);
  }

  @Requires('teachers.offboard')
  @Post('complete')
  @HttpCode(200)
  async complete(@ActorId() actorId: string, @Param('teacherId') teacherId: string, @Body() body: Record<string, unknown>) {
    const { actor } = await this.files.onboardingGate(actorId, (o) => o.canOffboard, COMPLETE_REFUSAL);
    const teacher = await this.files.requireTeacher(actor, teacherId);
    if ((body ?? {}).confirm !== true) {
      throw new CommError(CommErrorCode.VALIDATION, 'confirm: must be true: closing and deleting an account cannot be undone', 400);
    }
    const staff = await this.prisma.staff.findUnique({ where: { id: actor.actorId }, select: { accountId: true } });
    return this.requests.complete(teacher.id, { staffId: actor.actorId, staffAccountId: staff?.accountId ?? null });
  }

  /**
   * The super admin deletes (anonymises) a teacher's account without waiting for their own request
   * (owner 2026-12-02). Body: `{ reason, confirm: true }`. A teacher with a lesson, a student or payroll
   * still open is refused with the reasons named: hand the work over first. Personal data goes; payments
   * and records stay, shown as "Deleted user".
   */
  @Requires('teachers.offboard')
  @Post('erase')
  @HttpCode(200)
  async erase(@ActorId() actorId: string, @Param('teacherId') teacherId: string, @Body() body: Record<string, unknown>) {
    // canReactivate is true for the super admin alone.
    const { actor } = await this.files.onboardingGate(actorId, (o) => o.canReactivate, 'only the super admin deletes a teacher\'s account');
    const teacher = await this.files.requireTeacher(actor, teacherId);
    const b = body ?? {};
    if (b.confirm !== true) {
      throw new CommError(CommErrorCode.VALIDATION, 'confirm: must be true: deleting an account cannot be undone', 400);
    }
    const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
    if (reason.length < 1 || reason.length > 500) throw new CommError(CommErrorCode.VALIDATION, 'reason: 1 to 500 characters', 400);
    const staff = await this.prisma.staff.findUnique({ where: { id: actor.actorId }, select: { accountId: true } });
    await this.deletion.eraseTeacherByAdmin(teacher.id, { staffId: actor.actorId, staffAccountId: staff?.accountId ?? null }, reason);
    return { deleted: true };
  }
}
