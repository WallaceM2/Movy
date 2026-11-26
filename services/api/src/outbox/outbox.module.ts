import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OutboxEventEntity } from '../database/entities.js';
import { DOMAIN_EVENTS_QUEUE } from './outbox.types.js';
import { OutboxConsumerService } from './outbox-consumer.service.js';
import { OutboxRelayService } from './outbox-relay.service.js';
import { OutboxService } from './outbox.service.js';

@Module({
  imports: [
    BullModule.registerQueue({ name: DOMAIN_EVENTS_QUEUE }),
    TypeOrmModule.forFeature([OutboxEventEntity]),
  ],
  providers: [OutboxService, OutboxRelayService, OutboxConsumerService],
  exports: [BullModule, OutboxService, OutboxConsumerService],
})
export class OutboxModule {}
