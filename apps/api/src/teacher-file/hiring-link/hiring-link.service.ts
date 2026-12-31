import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../platform/prisma.service';

/** One application's stage as the person it belongs to sees it. */
export interface LinkedStage {
  stage: string;
  contract_at: Date | null;
}

/** The hiring application a staff account is being made for. */
export interface HiringApplicationForAccount {
  name: string;
  email: string;
  stage: string;
  staff_id: string | null;
}

/**
 * PD-101: the only place outside the Teacher File's own services that reads or links a hiring application on behalf of an account.
 * The Teacher File confinement guard (PD-10 / G-07) keeps every table of the applications under src/teacher-file, so the hiring-stage
 * bar and the staff-accounts service ask here and never name those tables themselves. Nothing here returns a phone, an answer or a
 * file: a stage, a date, and the e-mail and name the account is made with.
 */
@Injectable()
export class HiringLinkService {
  constructor(private readonly prisma: PrismaService) {}

  /** The verified caller's own newest application: a teacher through the teacher link, an employee through the staff link. */
  async stageOf(kind: 'teacher' | 'employee', actorId: string): Promise<LinkedStage | null> {
    const [app] =
      kind === 'teacher'
        ? await this.prisma.$queryRaw<LinkedStage[]>`
            SELECT stage, COALESCE(contract_at, stage_entered_at) AS contract_at
              FROM chat.teacher_application
             WHERE teacher_id = ${actorId}::uuid AND circle = 'teacher'
             ORDER BY created_at DESC, id DESC
             LIMIT 1`
        : await this.prisma.$queryRaw<LinkedStage[]>`
            SELECT stage, COALESCE(contract_at, stage_entered_at) AS contract_at
              FROM chat.teacher_application
             WHERE staff_id = ${actorId}::uuid AND circle = 'hiring'
             ORDER BY created_at DESC, id DESC
             LIMIT 1`;
    return app ?? null;
  }

  /** A hiring application of this organization, for the staff account about to be made for it. Null when there is no such one. */
  async applicationForAccount(applicationId: string, organizationId: string): Promise<HiringApplicationForAccount | null> {
    const [app] = await this.prisma.$queryRaw<HiringApplicationForAccount[]>`
      SELECT name, email, stage, staff_id::text AS staff_id FROM chat.teacher_application
       WHERE id = ${applicationId}::uuid AND organization_id = ${organizationId}::uuid AND circle = 'hiring'`;
    return app ?? null;
  }

  /** Links the new account to its application inside the caller's transaction. Returns how many rows changed (1, or nothing happened). */
  async linkAccount(tx: Prisma.TransactionClient, applicationId: string, staffId: string, stages: readonly string[]): Promise<number> {
    return tx.$executeRaw`
      UPDATE chat.teacher_application SET staff_id = ${staffId}::uuid
       WHERE id = ${applicationId}::uuid AND circle = 'hiring' AND staff_id IS NULL AND stage = ANY(${stages as string[]}::text[])`;
  }
}
