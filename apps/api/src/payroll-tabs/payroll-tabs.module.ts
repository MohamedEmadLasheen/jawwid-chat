import { Module } from '@nestjs/common';
import { MoneyOutModule } from '../money-out/money-out.module';
import { PayrollTabsController } from './payroll-tabs.controller';
import { PayrollTabsService } from './payroll-tabs.service';

/** PD-75 payroll tabs. PlatformModule is @Global (Prisma, identity, audit); expenses are written through MoneyOutService. */
@Module({ imports: [MoneyOutModule], controllers: [PayrollTabsController], providers: [PayrollTabsService], exports: [PayrollTabsService] })
export class PayrollTabsModule {}
