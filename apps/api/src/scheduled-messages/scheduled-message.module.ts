import { Module } from '@nestjs/common';
import { CommunicationModule } from '../communication/communication.module';
import { ScheduledMessageController } from './scheduled-message.controller';
import { ScheduledMessageService } from './scheduled-message.service';

/** PD-81: "send later". Consumes MessageService (the one send path); PlatformModule is @Global. */
@Module({
  imports: [CommunicationModule],
  controllers: [ScheduledMessageController],
  providers: [ScheduledMessageService],
})
export class ScheduledMessageModule {}
