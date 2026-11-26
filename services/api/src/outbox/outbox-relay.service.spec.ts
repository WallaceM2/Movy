import { jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { OutboxRelayService } from './outbox-relay.service.js';

describe('OutboxRelayService', () => {
  const config = new ConfigService({
    OUTBOX_BATCH_SIZE: 25,
    OUTBOX_POLL_INTERVAL_MS: 1000,
    OUTBOX_MAX_PUBLISH_ATTEMPTS: 2,
  });
  const logger = { setContext: jest.fn(), error: jest.fn() } as unknown as PinoLogger;

  it('publishes each claimed event using a stable BullMQ job ID', async () => {
    const event = {
      id: 'e82776a7-7883-43bd-a1df-76cb026e9726',
      event_key: 'test.event:1',
      event_type: 'test.event.created.v1',
      payload: { entityId: 'record-1' },
      attempts: 0,
    };
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValueOnce([[event], 1])
      .mockResolvedValueOnce([[{ id: event.id }], 1]);
    const transaction = jest.fn(async (work: (manager: { query: typeof query }) => Promise<unknown>) => work({ query }));
    const add = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue({});
    const relay = new OutboxRelayService(
      { transaction, query } as unknown as DataSource,
      { add } as unknown as Queue,
      config,
      logger,
    );

    await expect(relay.pollOnce()).resolves.toBe(1);
    expect(add).toHaveBeenCalledWith('outbox.event.v1', { eventId: event.id }, expect.objectContaining({
      jobId: event.id,
      attempts: 5,
      backoff: { type: 'exponential', delay: 1000 },
    }));
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[1]?.[0]).toContain('SET enqueued_at');
  });

  it('records bounded publish retries and dead-letters after the configured limit', async () => {
    const event = {
      id: 'e82776a7-7883-43bd-a1df-76cb026e9726',
      event_key: 'test.event:1',
      event_type: 'test.event.created.v1',
      payload: {},
      attempts: 1,
    };
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValueOnce([event])
      .mockResolvedValueOnce([]);
    const transaction = jest.fn(async (work: (manager: { query: typeof query }) => Promise<unknown>) => work({ query }));
    const add = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockRejectedValue(new Error('transport failure'));
    const relay = new OutboxRelayService(
      { transaction, query } as unknown as DataSource,
      { add } as unknown as Queue,
      config,
      logger,
    );

    await expect(relay.pollOnce()).resolves.toBe(0);
    expect(query.mock.calls[1]?.[0]).toContain('dead_lettered_at');
    expect(query.mock.calls[1]?.[1]).toEqual([event.id, expect.any(String), 1, 2, 2000]);
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ outboxEventId: event.id }), 'Outbox event could not be enqueued');
  });

  it('re-enqueues an acknowledged outbox event when its stable BullMQ job is missing', async () => {
    const event = {
      id: 'e82776a7-7883-43bd-a1df-76cb026e9726',
      event_key: 'test.event:lost-job',
      event_type: 'test.event.created.v1',
      payload: {},
      attempts: 0,
      enqueued_at: new Date('2026-11-26T00:00:00Z'),
    };
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValueOnce([[event], 1])
      .mockResolvedValueOnce([[{ id: event.id }], 1]);
    const transaction = jest.fn(async (work: (manager: { query: typeof query }) => Promise<unknown>) => work({ query }));
    const getJob = jest.fn<(...args: unknown[]) => Promise<undefined>>().mockResolvedValue(undefined);
    const add = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue({});
    const relay = new OutboxRelayService(
      { transaction, query } as unknown as DataSource,
      { getJob, add } as unknown as Queue,
      config,
      logger,
    );

    await expect(relay.pollOnce()).resolves.toBe(1);
    expect(getJob).toHaveBeenCalledWith(event.id);
    expect(add).toHaveBeenCalledWith('outbox.event.v1', { eventId: event.id }, expect.objectContaining({ jobId: event.id }));
    expect(query.mock.calls[1]?.[0]).toContain('queue_checked_at = now()');
    expect(query.mock.calls[1]?.[0]).toContain('enqueued_at = COALESCE(enqueued_at, now())');
  });

  it('does not duplicate a stable job that still exists in BullMQ', async () => {
    const event = {
      id: 'e82776a7-7883-43bd-a1df-76cb026e9726',
      event_key: 'test.event:existing-job',
      event_type: 'test.event.created.v1',
      payload: {},
      attempts: 0,
      enqueued_at: new Date('2026-11-26T00:00:00Z'),
    };
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValueOnce([[event], 1])
      .mockResolvedValueOnce([]);
    const transaction = jest.fn(async (work: (manager: { query: typeof query }) => Promise<unknown>) => work({ query }));
    const job = { getState: jest.fn<() => Promise<string>>().mockResolvedValue('waiting') };
    const getJob = jest.fn<(...args: unknown[]) => Promise<typeof job>>().mockResolvedValue(job);
    const add = jest.fn<(...args: unknown[]) => Promise<unknown>>();
    const relay = new OutboxRelayService(
      { transaction, query } as unknown as DataSource,
      { getJob, add } as unknown as Queue,
      config,
      logger,
    );

    await expect(relay.pollOnce()).resolves.toBe(0);
    expect(job.getState).toHaveBeenCalledTimes(1);
    expect(add).not.toHaveBeenCalled();
    expect(query.mock.calls[1]?.[0]).toContain('SET queue_checked_at = now()');
  });

  it('marks a terminal failed queue job without changing the existing job', async () => {
    const event = {
      id: 'e82776a7-7883-43bd-a1df-76cb026e9726',
      event_key: 'test.event:failed-job',
      event_type: 'test.event.created.v1',
      payload: {},
      attempts: 1,
      enqueued_at: new Date('2026-11-26T00:00:00Z'),
    };
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValueOnce([[event], 1])
      .mockResolvedValueOnce([]);
    const transaction = jest.fn(async (work: (manager: { query: typeof query }) => Promise<unknown>) => work({ query }));
    const job = {
      attemptsMade: 5,
      getState: jest.fn<() => Promise<string>>().mockResolvedValue('failed'),
    };
    const getJob = jest.fn<(...args: unknown[]) => Promise<typeof job>>().mockResolvedValue(job);
    const add = jest.fn<(...args: unknown[]) => Promise<unknown>>();
    const relay = new OutboxRelayService(
      { transaction, query } as unknown as DataSource,
      { getJob, add } as unknown as Queue,
      config,
      logger,
    );

    await expect(relay.pollOnce()).resolves.toBe(0);
    expect(add).not.toHaveBeenCalled();
    expect(query.mock.calls[1]?.[0]).toContain("last_error_code = 'QUEUE_JOB_FAILED'");
    expect(query.mock.calls[1]?.[1]).toEqual([event.id, expect.any(String), 1, 5]);
  });

  it('drains an active publish batch during shutdown', async () => {
    const event = {
      id: 'e82776a7-7883-43bd-a1df-76cb026e9726',
      event_key: 'test.event:shutdown',
      event_type: 'test.event.created.v1',
      payload: {},
      attempts: 0,
    };
    let completePersistence: ((rows: unknown) => void) | undefined;
    const persistence = new Promise<unknown>((resolve) => {
      completePersistence = resolve;
    });
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValueOnce([event])
      .mockReturnValueOnce(persistence);
    const transaction = jest.fn(async (work: (manager: { query: typeof query }) => Promise<unknown>) => work({ query }));
    const add = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue({});
    const relay = new OutboxRelayService(
      { transaction, query } as unknown as DataSource,
      { add } as unknown as Queue,
      config,
      logger,
    );

    const publishing = relay.pollOnce();
    let shutdownFinished = false;
    const shutdown = relay.onApplicationShutdown().then(() => {
      shutdownFinished = true;
    });

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(shutdownFinished).toBe(false);
    expect(completePersistence).toBeDefined();

    completePersistence?.([{ id: event.id }]);
    await expect(publishing).resolves.toBe(1);
    await shutdown;
    expect(shutdownFinished).toBe(true);
  });
});
