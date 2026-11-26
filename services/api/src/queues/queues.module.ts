import { Module } from '@nestjs/common';
import { OutboxModule } from '../outbox/outbox.module.js';
import { JobIdempotencyService } from './idempotency.service.js';
import { SessionExpiryProcessor } from './session-expiry.processor.js';
import { SessionExpiryScheduler } from './session-expiry.scheduler.js';

@Module({
  imports: [OutboxModule],
  providers: [JobIdempotencyService, SessionExpiryProcessor, SessionExpiryScheduler],
  exports: [JobIdempotencyService],
})
export class QueuesModule {}
