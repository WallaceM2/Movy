import { jest } from '@jest/globals';
import { DataSource } from 'typeorm';
import { PinoLogger } from 'nestjs-pino';
import { OutboxService } from '../outbox/outbox.service.js';
import { OUTBOX_SESSION_EXPIRY_EVENT } from '../outbox/outbox.types.js';
import { SessionExpiryScheduler } from './session-expiry.scheduler.js';

describe('SessionExpiryScheduler', () => {
  it('writes one stable, versioned event per five-minute bucket inside a database transaction', async () => {
    const manager = {};
    const transaction = jest.fn(async (work: (value: typeof manager) => Promise<unknown>) => work(manager));
    const append = jest.fn(async () => 'outbox-event-id');
    const logger = { setContext: jest.fn(), error: jest.fn() };
    const scheduler = new SessionExpiryScheduler(
      { transaction } as unknown as DataSource,
      { append } as unknown as OutboxService,
      logger as unknown as PinoLogger,
    );
    const now = new Date('2026-11-25T12:34:56.000Z');

    await expect(scheduler.scheduleCurrentBucket(now)).resolves.toBe('outbox-event-id');
    await expect(scheduler.scheduleCurrentBucket(now)).resolves.toBe('outbox-event-id');
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(append).toHaveBeenNthCalledWith(1, manager, {
      eventKey: 'auth.sessions.expire:2026-11-25T12:30:00.000Z',
      eventType: OUTBOX_SESSION_EXPIRY_EVENT,
      payload: { scheduledAt: '2026-11-25T12:30:00.000Z' },
    });
    expect(append).toHaveBeenNthCalledWith(2, manager, {
      eventKey: 'auth.sessions.expire:2026-11-25T12:30:00.000Z',
      eventType: OUTBOX_SESSION_EXPIRY_EVENT,
      payload: { scheduledAt: '2026-11-25T12:30:00.000Z' },
    });
    scheduler.onApplicationShutdown();
  });
});
