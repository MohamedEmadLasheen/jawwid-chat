import { Module } from '@nestjs/common';
import { HiringLinkService } from './hiring-link.service';

/** PD-101: its own small module so StaffAccountsModule and HiringStageBarModule can use it without importing the Teacher File (no cycle). */
@Module({ providers: [HiringLinkService], exports: [HiringLinkService] })
export class HiringLinkModule {}
