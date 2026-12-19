import { Module } from '@nestjs/common';
import { OBJECT_STORAGE } from '../platform/tokens';
import { selectObjectStorage } from '../communication/attachments/storage.provider';
import { MoneyOutController } from './money-out.controller';
import { MoneyOutService } from './money-out.service';

/**
 * PD-75 phase 4: money out. PlatformModule is @Global (Prisma, identity, audit). OBJECT_STORAGE is selected by the same factory the
 * rest of the API uses, so a receipt goes to exactly the bucket (or local root) attachments use, under finance-receipts/<academy>/.
 */
@Module({
  controllers: [MoneyOutController],
  providers: [MoneyOutService, { provide: OBJECT_STORAGE, useFactory: () => selectObjectStorage().storage }],
  exports: [MoneyOutService],
})
export class MoneyOutModule {}
