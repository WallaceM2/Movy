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

  it('scopes a test poll to unique requested event IDs', async () => {
    const event = {
      id: 'e82776a7-7883-43bd-a1df-76cb026e9726',
      event_key: 'test.event:scoped',
      event_type: 'test.event.created.v1',
      payload: {},
      attempts: 0,
    };
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValueOnce([event])
      .mockResolvedValueOnce([{ id: event.id }]);
    const transaction = jest.fn(async (work: (manager: { query: typeof query }) => Promise<unknown>) => work({ query }));
    const add = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue({});
    const relay = new OutboxRelayService(
      { transaction, query } as unknown as DataSource,
      { add } as unknown as Queue,
      config,
      logger,
    );

    await expect(relay.pollOnce({ eventIds: [event.id, event.id] })).resolves.toBe(1);
    expect(query.mock.calls[0]?.[0]).toContain('id = ANY($5::uuid[])');
    const parameters = query.mock.calls[0]?.[1] as unknown[] | undefined;
    expect(parameters?.[4]).toEqual([event.id]);
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('does not query when a test poll has no event IDs and rejects an invalid scope', async () => {
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>();
    const transaction = jest.fn(async (work: (manager: { query: typeof query }) => Promise<unknown>) => work({ query }));
    const relay = new OutboxRelayService(
      { transaction, query } as unknown as DataSource,
      {} as unknown as Queue,
      config,
      logger,
    );

    await expect(relay.pollOnce({ eventIds: [] })).resolves.toBe(0);
    await expect(relay.pollOnce({ eventIds: ['not-a-uuid'] })).rejects.toThrow(/invalid UUID/);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects a second in-flight poll with a different event scope', async () => {
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([]);
    let releaseTransaction: (() => void) | undefined;
    const transactionGate = new Promise<void>((resolve) => {
      releaseTransaction = resolve;
    });
    const transaction = jest.fn(async (work: (manager: { query: typeof query }) => Promise<unknown>) => {
      await transactionGate;
      return work({ query });
    });
    const relay = new OutboxRelayService(
      { transaction, query } as unknown as DataSource,
      {} as unknown as Queue,
      config,
      logger,
    );
    const first = relay.pollOnce({ eventIds: ['e82776a7-7883-43bd-a1df-76cb026e9726'] });

    await expect(relay.pollOnce({ eventIds: ['f92776a7-7883-43bd-a1df-76cb026e9726'] }))
      .rejects.toThrow(/different event scope/);
    releaseTransaction?.();
    await expect(first).resolves.toBe(0);
  });

  it('does not permit a scoped poll outside the test environment', async () => {
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>();
    const transaction = jest.fn(async (work: (manager: { query: typeof query }) => Promise<unknown>) => work({ query }));
    const relay = new OutboxRelayService(
      { transaction, query } as unknown as DataSource,
      {} as unknown as Queue,
      config,
      logger,
    );
    const originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    try {
      await expect(relay.pollOnce({ eventIds: ['e82776a7-7883-43bd-a1df-76cb026e9726'] }))
        .rejects.toThrow(/only in the test environment/);
    } finally {
      if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalNodeEnv;
    }
    expect(transaction).not.toHaveBeenCalled();
  });

  it('does not start global background polling inside an integration test process', () => {
    const query = jest.fn<(...args: unknown[]) => Promise<unknown>>();
    const transaction = jest.fn(async (work: (manager: { query: typeof query }) => Promise<unknown>) => work({ query }));
    const relay = new OutboxRelayService(
      { transaction, query } as unknown as DataSource,
      {} as unknown as Queue,
      config,
      logger,
    );

    relay.onApplicationBootstrap();
    expect(transaction).not.toHaveBeenCalled();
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
