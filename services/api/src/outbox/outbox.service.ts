import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

export interface NewOutboxEvent {
  eventKey: string;
  eventType: string;
  payload: Record<string, unknown>;
}

export class InvalidOutboxEventError extends Error {
  constructor() {
    super('Outbox event key, type, or payload is invalid.');
    this.name = 'InvalidOutboxEventError';
  }
}

export class OutboxIdempotencyConflictError extends Error {
  constructor() {
    super('The outbox idempotency key was already used for a different event.');
    this.name = 'OutboxIdempotencyConflictError';
  }
}

@Injectable()
export class OutboxService {
  async append(manager: EntityManager, input: NewOutboxEvent): Promise<string> {
    if (
      !input.eventKey
      || input.eventKey !== input.eventKey.trim()
      || !/^[a-zA-Z0-9][a-zA-Z0-9:._-]{0,159}$/.test(input.eventKey)
      || !/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*\.v[1-9][0-9]*$/.test(input.eventType)
      || input.eventType.length > 120
      || input.payload === null
      || typeof input.payload !== 'object'
      || Array.isArray(input.payload)
    ) {
      throw new InvalidOutboxEventError();
    }

    let serializedPayload: string | undefined;
    try {
      const prototype = Object.getPrototypeOf(input.payload);
      if (prototype !== Object.prototype && prototype !== null) throw new InvalidOutboxEventError();
      serializedPayload = JSON.stringify(input.payload);
    } catch {
      throw new InvalidOutboxEventError();
    }
    if (!serializedPayload) throw new InvalidOutboxEventError();

    const inserted = await manager.query(
      `INSERT INTO outbox_events (event_key, event_type, payload)
       VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (event_key) DO NOTHING
       RETURNING id`,
      [input.eventKey, input.eventType, serializedPayload],
    ) as Array<{ id: string }>;
    if (inserted[0]?.id) return inserted[0].id;

    const existing = await manager.query(
      `SELECT id FROM outbox_events
       WHERE event_key = $1 AND event_type = $2 AND payload = $3::jsonb`,
      [input.eventKey, input.eventType, serializedPayload],
    ) as Array<{ id: string }>;
    if (existing[0]?.id) return existing[0].id;
    throw new OutboxIdempotencyConflictError();
  }
}
