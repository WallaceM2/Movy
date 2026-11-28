import { randomUUID } from 'node:crypto';
import { Job, Queue, QueueEvents, Worker } from 'bullmq';
import { jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { PinoLogger } from 'nestjs-pino';
import { DataSource, type EntityManager } from 'typeorm';
import { createDataSourceOptions } from '../src/database/data-source.js';
import {
  assertPassengerTestDatabaseReady,
  assertPassengerTestDataSourceConfiguration,
} from '../src/database/migrations/migration-safety.js';
import { OutboxConsumerService } from '../src/outbox/outbox-consumer.service.js';
import { OutboxRelayService } from '../src/outbox/outbox-relay.service.js';
import { OutboxService } from '../src/outbox/outbox.service.js';
import { DOMAIN_EVENTS_QUEUE, OUTBOX_EVENT_JOB, type OutboxJobData } from '../src/outbox/outbox.types.js';

const databaseUrl = process.env.MOVY_TEST_DATABASE_URL!;
const redisUrl = new URL(process.env.MOVY_TEST_REDIS_URL!);
const redisConnection = {
  host: redisUrl.hostname.replace(/^\[|\]$/g, ''),
  port: redisUrl.port ? Number(redisUrl.port) : 6379,
  ...(redisUrl.username ? { username: decodeURIComponent(redisUrl.username) } : {}),
  ...(redisUrl.password ? { password: decodeURIComponent(redisUrl.password) } : {}),
  ...(redisUrl.protocol === 'rediss:' ? { tls: {} } : {}),
  maxRetriesPerRequest: null,
};

describe('transactional outbox with PostgreSQL and Redis', () => {
  let dataSource: DataSource;
  let queue: Queue<OutboxJobData>;
  let queueEvents: QueueEvents;
  let worker: Worker<OutboxJobData>;
  let outbox: OutboxService;
  let consumer: OutboxConsumerService;
  let processedHandler: jest.Mock<(manager: EntityManager, eventId: string) => Promise<{ accepted: boolean }>>;

  beforeAll(async () => {
    dataSource = new DataSource({ ...createDataSourceOptions(databaseUrl), logging: false });
    assertPassengerTestDataSourceConfiguration(dataSource.options);
    await dataSource.initialize();
    await assertPassengerTestDatabaseReady(dataSource);

    const queueName = `${DOMAIN_EVENTS_QUEUE}-test-${randomUUID()}`;
    queue = new Queue<OutboxJobData>(queueName, { connection: redisConnection });
    queueEvents = new QueueEvents(queueName, { connection: redisConnection });
    outbox = new OutboxService();
    consumer = new OutboxConsumerService(dataSource);
    processedHandler = jest.fn(async (manager: EntityManager, eventId: string) => {
      await manager.query(
        `INSERT INTO audit_events (event_type, resource_type, resource_id, source, metadata)
         VALUES ('test.outbox.processed', 'outbox_event', $1, 'worker', '{}'::jsonb)`,
        [eventId],
      );
      return { accepted: true };
    });

    worker = new Worker<OutboxJobData>(queueName, async (job) => {
      if (job.name !== OUTBOX_EVENT_JOB || !job.data.eventId) throw new Error('Invalid outbox queue message.');
      return consumer.consume(job.data.eventId, 'outbox-integration-v1', async (manager, event) => {
        if (event.eventType !== 'test.outbox.created.v1') return { accepted: true, ignoredByThisTest: true };
        return processedHandler(manager, event.id);
      });
    }, { connection: redisConnection, concurrency: 1 });

    await Promise.all([queue.waitUntilReady(), queueEvents.waitUntilReady(), worker.waitUntilReady()]);
  }, 60_000);

  afterAll(async () => {
    if (worker) await worker.close();
    if (queueEvents) await queueEvents.close();
    if (queue) {
      await queue.obliterate({ force: true });
      await queue.close();
    }
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('rolls back an outbox row when the surrounding domain transaction fails', async () => {
    const key = `test.outbox.rollback:${randomUUID()}`;

    await expect(dataSource.transaction(async (manager) => {
      await outbox.append(manager, {
        eventKey: key,
        eventType: 'test.outbox.created.v1',
        payload: { test: true },
      });
      throw new Error('domain transaction rejected');
    })).rejects.toThrow('domain transaction rejected');

    const rows = await dataSource.query('SELECT id FROM outbox_events WHERE event_key = $1', [key]) as unknown[];
    expect(rows).toHaveLength(0);
  });

  it('enforces event-key idempotency and rejects a different payload for the same key', async () => {
    const key = `test.outbox.idempotency:${randomUUID()}`;
    const create = () => dataSource.transaction((manager) => outbox.append(manager, {
      eventKey: key,
      eventType: 'test.outbox.created.v1',
      payload: { entityId: 'stable-test-entity' },
    }));

    const firstId = await create();
    await expect(create()).resolves.toBe(firstId);
    await expect(dataSource.transaction((manager) => outbox.append(manager, {
      eventKey: key,
      eventType: 'test.outbox.created.v1',
      payload: { entityId: 'different-test-entity' },
    }))).rejects.toThrow('idempotency key was already used');
  });

  it('runs consumer work once when concurrent consumers claim the same event', async () => {
    const eventId = await dataSource.transaction((manager) => outbox.append(manager, {
      eventKey: `test.outbox.concurrent:${randomUUID()}`,
      eventType: 'test.outbox.created.v1',
      payload: { testRun: randomUUID() },
    }));
    let workCalls = 0;
    const handler = async (): Promise<{ accepted: boolean }> => {
      workCalls += 1;
      await new Promise<void>((resolve) => setTimeout(resolve, 50));
      return { accepted: true };
    };

    const results = await Promise.all([
      consumer.consume(eventId, 'outbox-concurrent-test-v1', handler),
      consumer.consume(eventId, 'outbox-concurrent-test-v1', handler),
    ]);
    expect(workCalls).toBe(1);
    expect(results.filter((result) => result.duplicate)).toHaveLength(1);
    expect(results.filter((result) => !result.duplicate)).toHaveLength(1);
  });

  it('relays committed events to BullMQ and commits consumer work once', async () => {
    const unrelatedEventId = await dataSource.transaction((manager) => outbox.append(manager, {
      eventKey: `test.outbox.unrelated:${randomUUID()}`,
      eventType: 'test.outbox.other.created.v1',
      payload: { testRun: randomUUID() },
    }));
    const eventKey = `test.outbox.delivery:${randomUUID()}`;
    const eventId = await dataSource.transaction((manager) => outbox.append(manager, {
      eventKey,
      eventType: 'test.outbox.created.v1',
      payload: { entityId: 'test-record' },
    }));
    await dataSource.query(
      `UPDATE outbox_events
       SET lease_token = $2, lease_expires_at = now() - interval '1 second'
       WHERE id = $1`,
      [eventId, randomUUID()],
    );
    const logger = { setContext: jest.fn(), error: jest.fn() } as unknown as PinoLogger;
    const config = new ConfigService({
      OUTBOX_BATCH_SIZE: 25,
      OUTBOX_POLL_INTERVAL_MS: 1000,
      OUTBOX_MAX_PUBLISH_ATTEMPTS: 12,
    });
    const relay = new OutboxRelayService(dataSource, queue, config, logger);

    await expect(relay.pollOnce({ eventIds: [eventId] })).resolves.toBe(1);
    const unrelatedState = await dataSource.query(
      `SELECT enqueued_at, queue_checked_at, processed_at, dead_lettered_at
       FROM outbox_events WHERE id = $1`,
      [unrelatedEventId],
    ) as Array<{ enqueued_at: Date | null; queue_checked_at: Date | null; processed_at: Date | null; dead_lettered_at: Date | null }>;
    expect(unrelatedState[0]).toEqual({ enqueued_at: null, queue_checked_at: null, processed_at: null, dead_lettered_at: null });
    await expect(queue.getJob(unrelatedEventId)).resolves.toBeUndefined();
    const job = await Job.fromId(queue, eventId);
    expect(job).toMatchObject({ name: OUTBOX_EVENT_JOB, data: { eventId } });
    await expect(job!.waitUntilFinished(queueEvents, 15_000)).resolves.toEqual({
      duplicate: false,
      result: { accepted: true },
    });

    const state = await dataSource.query(
      `SELECT enqueued_at, queue_checked_at, processed_at, dead_lettered_at FROM outbox_events WHERE id = $1`,
      [eventId],
    ) as Array<{ enqueued_at: Date | null; queue_checked_at: Date | null; processed_at: Date | null; dead_lettered_at: Date | null }>;
    expect(state[0]?.enqueued_at).toBeInstanceOf(Date);
    expect(state[0]?.queue_checked_at).toBeInstanceOf(Date);
    expect(state[0]?.processed_at).toBeInstanceOf(Date);
    expect(state[0]?.dead_lettered_at).toBeNull();

    await expect(consumer.consume(eventId, 'outbox-integration-v1', (manager, event) => processedHandler(manager, event.id)))
      .resolves.toEqual({ duplicate: true });
    expect(processedHandler.mock.calls.filter(([, processedEventId]) => processedEventId === eventId)).toHaveLength(1);
    const auditRows = await dataSource.query(
      `SELECT id FROM audit_events WHERE event_type = 'test.outbox.processed' AND resource_id = $1`,
      [eventId],
    ) as unknown[];
    expect(auditRows).toHaveLength(1);
  }, 30_000);

  it('reconciles an outbox event whose previously enqueued BullMQ job was lost', async () => {
    const eventId = await dataSource.transaction((manager) => outbox.append(manager, {
      eventKey: `test.outbox.reconcile:${randomUUID()}`,
      eventType: 'test.outbox.created.v1',
      payload: { entityId: 'test-lost-job' },
    }));
    await dataSource.query(
      `UPDATE outbox_events
       SET enqueued_at = now() - interval '10 minutes', queue_checked_at = NULL
       WHERE id = $1`,
      [eventId],
    );
    const logger = { setContext: jest.fn(), error: jest.fn() } as unknown as PinoLogger;
    const config = new ConfigService({
      OUTBOX_BATCH_SIZE: 25,
      OUTBOX_POLL_INTERVAL_MS: 1000,
      OUTBOX_MAX_PUBLISH_ATTEMPTS: 12,
    });
    const relay = new OutboxRelayService(dataSource, queue, config, logger);

    await expect(relay.pollOnce({ eventIds: [eventId] })).resolves.toBe(1);
    const job = await Job.fromId(queue, eventId);
    expect(job).toMatchObject({ name: OUTBOX_EVENT_JOB, data: { eventId } });
    await expect(job!.waitUntilFinished(queueEvents, 15_000)).resolves.toEqual({
      duplicate: false,
      result: { accepted: true },
    });

    const state = await dataSource.query(
      `SELECT enqueued_at, queue_checked_at, processed_at, dead_lettered_at FROM outbox_events WHERE id = $1`,
      [eventId],
    ) as Array<{ enqueued_at: Date | null; queue_checked_at: Date | null; processed_at: Date | null; dead_lettered_at: Date | null }>;
    expect(state[0]?.enqueued_at).toBeInstanceOf(Date);
    expect(state[0]?.queue_checked_at).toBeInstanceOf(Date);
    expect(state[0]?.processed_at).toBeInstanceOf(Date);
    expect(state[0]?.dead_lettered_at).toBeNull();
  }, 30_000);
});
