import { jest } from '@jest/globals';
import { UnrecoverableError, type Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { OutboxConsumerService } from '../outbox/outbox-consumer.service.js';
import { OUTBOX_EVENT_JOB, type OutboxJobData } from '../outbox/outbox.types.js';
import { SessionExpiryProcessor } from './session-expiry.processor.js';

describe('SessionExpiryProcessor failure recording', () => {
  it('records a terminal failure in PostgreSQL without logging the raw error message', async () => {
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([]);
    const logger = { setContext: jest.fn(), error: jest.fn() };
    const processor = new SessionExpiryProcessor(
      {} as OutboxConsumerService,
      { query } as unknown as DataSource,
      logger as unknown as PinoLogger,
    );
    const eventId = 'e82776a7-7883-43bd-a1df-76cb026e9726';
    const job = {
      id: eventId,
      name: OUTBOX_EVENT_JOB,
      data: { eventId },
      opts: { attempts: 5 },
      attemptsMade: 5,
    } as unknown as Job<OutboxJobData>;

    await processor.onFailed(job, new Error('sensitive connection detail'));

    expect(query).toHaveBeenCalledWith(expect.stringContaining('dead_lettered_at'), [eventId, true]);
    expect(logger.error).not.toHaveBeenCalledWith(expect.objectContaining({ err: expect.any(Error) }), expect.any(String));
  });

  it('treats unrecoverable event types as terminal immediately', async () => {
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([]);
    const processor = new SessionExpiryProcessor(
      {} as OutboxConsumerService,
      { query } as unknown as DataSource,
      { setContext: jest.fn(), error: jest.fn() } as unknown as PinoLogger,
    );
    const eventId = 'e82776a7-7883-43bd-a1df-76cb026e9726';
    const job = {
      id: eventId,
      name: OUTBOX_EVENT_JOB,
      data: { eventId },
      opts: { attempts: 5 },
      attemptsMade: 1,
    } as unknown as Job<OutboxJobData>;

    await processor.onFailed(job, new UnrecoverableError('unsupported event'));

    expect(query).toHaveBeenCalledWith(expect.any(String), [eventId, true]);
  });
});
