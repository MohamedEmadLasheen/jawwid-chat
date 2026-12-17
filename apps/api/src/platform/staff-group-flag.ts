import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/** Who has the staff groups feature (chat.config 'feature.staff_groups', {"staff": [ids]}). */
export interface StaffGroupFlag {
  enabled(actorId: string): Promise<boolean>;
}

/** Default of a construction that forgets the flag: the feature is off for everyone. */
export const NO_STAFF_GROUP_FLAG: StaffGroupFlag = { enabled: async () => false };

@Injectable()
export class SqlStaffGroupFlag implements StaffGroupFlag {
  constructor(private readonly prisma: PrismaService) {}

  async enabled(actorId: string): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<Array<{ on: boolean }>>`
      SELECT coalesce((value -> 'staff') ? ${actorId}, false) AS "on" FROM chat.config WHERE key = 'feature.staff_groups'`;
    return rows[0]?.on === true;
  }
}
