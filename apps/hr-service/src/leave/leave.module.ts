import { Module, forwardRef } from '@nestjs/common';
import { LeaveService } from './leave.service';
import { OwnLeaveAssistanceController } from './own-leave-assistance.controller';
import { OwnLeaveAssistanceService } from './own-leave-assistance.service';
import { LeaveController } from './leave.controller';
import { RabbitMQModule } from '../messaging/rabbitmq.module';

@Module({
  imports: [forwardRef(() => RabbitMQModule)],
  controllers: [LeaveController, OwnLeaveAssistanceController],
  providers: [LeaveService, OwnLeaveAssistanceService],
  exports: [LeaveService],
})
export class LeaveModule {}
