import { jest } from '@jest/globals';
import type { EntityManager } from 'typeorm';
import { InvalidOutboxEventError, OutboxIdempotencyConflictError, OutboxService } from './outbox.service.js';

describe('OutboxService', () => {
  it('persists an event through the caller transaction and returns its stable ID', async () => {
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>();
    query.mockResolvedValueOnce([{ id: 'event-1' }]);
    const service = new OutboxService();

    await expect(service.append({ query } as unknown as EntityManager, {
      eventKey: 'test.event:1',
      eventType: 'test.event.created.v1',
      payload: { entityId: 'record-1' },
    })).resolves.toBe('event-1');
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('ON CONFLICT (event_key) DO NOTHING'),
      ['test.event:1', 'test.event.created.v1', '{"entityId":"record-1"}'],
    );
  });

  it('returns the existing ID for an identical key, type, and JSON payload', async () => {
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>();
    query.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'event-existing' }]);
    const service = new OutboxService();

    await expect(service.append({ query } as unknown as EntityManager, {
      eventKey: 'test.event:1',
      eventType: 'test.event.created.v1',
      payload: { entityId: 'record-1' },
    })).resolves.toBe('event-existing');
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('rejects reusing an idempotency key for a different payload', async () => {
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>();
    query.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    const service = new OutboxService();

    await expect(service.append({ query } as unknown as EntityManager, {
      eventKey: 'test.event:1',
      eventType: 'test.event.created.v1',
      payload: { entityId: 'other-record' },
    })).rejects.toBeInstanceOf(OutboxIdempotencyConflictError);
  });

  it('rejects malformed or non-versioned event types before persistence', async () => {
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>();
    const service = new OutboxService();

    await expect(service.append({ query } as unknown as EntityManager, {
      eventKey: 'test.event:1',
      eventType: 'test event',
      payload: {},
    })).rejects.toBeInstanceOf(InvalidOutboxEventError);
    expect(query).not.toHaveBeenCalled();
  });
});
