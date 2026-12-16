import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { MoneyInController } from './money-in.controller';
import { MoneyInService } from './money-in.service';

/** PD-75 phase 3: money in. PlatformModule is @Global (Prisma, identity, audit); BillingModule gives the Stripe charge intake. */
@Module({
  imports: [BillingModule],
  controllers: [MoneyInController],
  providers: [MoneyInService],
  exports: [MoneyInService],
})
export class MoneyInModule {}
