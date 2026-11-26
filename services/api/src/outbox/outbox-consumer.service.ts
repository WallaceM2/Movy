import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { DataSource } from 'typeorm';
import type { OutboxEventSnapshot } from './outbox.types.js';

export interface OutboxConsumerResult<T> {
  duplicate: boolean;
  result?: T;
}

interface OutboxEventRow {
  id: string;
  event_key: string;
  event_type: string;
  payload: Record<string, unknown>;
  attempts: number;
  enqueued_at: Date | null;
  processed_at: Date | null;
  dead_lettered_at: Date | null;
}

@Injectable()
export class OutboxConsumerService {
  constructor(private readonly dataSource: DataSource) {}

  async consume<T>(
    eventId: string,
    consumerName: string,
    handler: (manager: EntityManager, event: OutboxEventSnapshot) => Promise<T>,
  ): Promise<OutboxConsumerResult<T>> {
    if (!/^[a-z0-9][a-z0-9._-]{0,119}$/.test(consumerName)) {
      throw new Error('A stable outbox consumer name is required.');
    }

    return this.dataSource.transaction(async (manager) => {
      const rows = await manager.query(
        `SELECT id, event_key, event_type, payload, attempts, enqueued_at, processed_at, dead_lettered_at
         FROM outbox_events WHERE id = $1 FOR UPDATE`,
        [eventId],
      ) as OutboxEventRow[];
      const row = rows[0];
      if (!row) throw new Error('The outbox event no longer exists.');
      if (row.dead_lettered_at) throw new Error('The outbox event has been dead-lettered.');

      const claimed = await manager.query(
        `INSERT INTO processed_queue_events (event_id, consumer_name)
         VALUES ($1, $2)
         ON CONFLICT (event_id, consumer_name) DO NOTHING
         RETURNING event_id`,
        [row.id, consumerName],
      ) as Array<{ event_id: string }>;
      if (claimed.length === 0) return { duplicate: true };

      const event: OutboxEventSnapshot = {
        id: row.id,
        eventKey: row.event_key,
        eventType: row.event_type,
        payload: row.payload,
        attempts: row.attempts,
        enqueuedAt: row.enqueued_at,
        processedAt: row.processed_at,
        deadLetteredAt: row.dead_lettered_at,
      };
      const result = await handler(manager, event);
      await manager.query(
        `UPDATE outbox_events SET processed_at = now(), last_error_code = NULL
         WHERE id = $1 AND processed_at IS NULL AND dead_lettered_at IS NULL`,
        [row.id],
      );
      return { duplicate: false, result };
    });
  }
}
