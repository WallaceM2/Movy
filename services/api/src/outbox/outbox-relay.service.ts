import { Injectable, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import { PinoLogger } from 'nestjs-pino';
import type { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { DOMAIN_EVENTS_QUEUE, OUTBOX_EVENT_JOB, type OutboxJobData } from './outbox.types.js';

interface ClaimedOutboxEvent {
  id: string;
  event_key: string;
  event_type: string;
  payload: Record<string, unknown>;
  attempts: number;
  enqueued_at: Date | null;
}

function returnedRows<T>(result: unknown): T[] {
  if (!Array.isArray(result)) return [];
  return Array.isArray(result[0]) ? result[0] as T[] : result as T[];
}

const LEASE_SECONDS = 30;
const QUEUE_RECONCILIATION_INTERVAL_MS = 5 * 60_000;
const MAX_QUEUE_ATTEMPTS = 5;
const MAX_BACKOFF_MS = 300_000;
const SHUTDOWN_DRAIN_TIMEOUT_MS = 5_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ActivePoll {
  scope: string;
  promise: Promise<number>;
}

@Injectable()
export class OutboxRelayService implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer: ReturnType<typeof setInterval> | undefined;
  private inFlight: ActivePoll | undefined;
  private readonly batchSize: number;
  private readonly pollIntervalMs: number;
  private readonly maxPublishAttempts: number;

  constructor(
    private readonly dataSource: DataSource,
    @InjectQueue(DOMAIN_EVENTS_QUEUE) private readonly queue: Queue<OutboxJobData>,
    config: ConfigService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(OutboxRelayService.name);
    this.batchSize = config.getOrThrow<number>('OUTBOX_BATCH_SIZE');
    this.pollIntervalMs = config.getOrThrow<number>('OUTBOX_POLL_INTERVAL_MS');
    this.maxPublishAttempts = config.getOrThrow<number>('OUTBOX_MAX_PUBLISH_ATTEMPTS');
  }

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;

    this.timer = setInterval(() => {
      void this.pollOnce().catch(() => this.logPollFailure());
    }, this.pollIntervalMs);
    this.timer.unref();
    void this.pollOnce().catch(() => this.logPollFailure());
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    const activeBatch = this.inFlight?.promise;
    if (!activeBatch) return;

    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        activeBatch.then(() => undefined, () => undefined),
        new Promise<void>((resolve) => {
          timeout = setTimeout(resolve, SHUTDOWN_DRAIN_TIMEOUT_MS);
        }),
      ]);
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  }

  async pollOnce(options?: { eventIds?: readonly string[] }): Promise<number> {
    const requestedEventIds = options?.eventIds;
    if (requestedEventIds !== undefined && process.env.NODE_ENV !== 'test') {
      throw new Error('Outbox event ID scoping is available only in the test environment.');
    }

    let eventIds: string[] | undefined;
    if (requestedEventIds !== undefined) {
      if (requestedEventIds.some((id) => typeof id !== 'string' || !UUID_PATTERN.test(id))) {
        throw new Error('Outbox event ID scope contains an invalid UUID.');
      }
      eventIds = [...new Set(requestedEventIds.map((id) => id.toLowerCase()))].sort();
    }
    if (eventIds?.length === 0) return 0;

    const scope = eventIds === undefined ? 'global' : `events:${eventIds.join(',')}`;
    if (this.inFlight) {
      if (this.inFlight.scope !== scope) {
        throw new Error('An Outbox poll with a different event scope is already in flight.');
      }
      return this.inFlight.promise;
    }

    const promise = this.dispatchBatch(eventIds);
    this.inFlight = { scope, promise };
    try {
      return await promise;
    } finally {
      if (this.inFlight?.promise === promise) this.inFlight = undefined;
    }
  }

  private async dispatchBatch(eventIds?: readonly string[]): Promise<number> {
    const leaseToken = randomUUID();
    const claimResult = await this.dataSource.transaction(async (manager) => {
      return await manager.query(
        `WITH candidates AS (
           SELECT id FROM outbox_events
           WHERE processed_at IS NULL AND dead_lettered_at IS NULL
             AND (
               (enqueued_at IS NULL AND available_at <= now())
               OR (enqueued_at IS NOT NULL
                 AND COALESCE(queue_checked_at, '-infinity'::timestamptz)
                   <= now() - ($4::double precision * interval '1 millisecond'))
             )
             AND (lease_expires_at IS NULL OR lease_expires_at <= now())
             AND ($5::uuid[] IS NULL OR id = ANY($5::uuid[]))
           ORDER BY (enqueued_at IS NOT NULL), available_at, created_at, id
           FOR UPDATE SKIP LOCKED
           LIMIT $1
         )
         UPDATE outbox_events event
         SET lease_token = $2,
             lease_expires_at = now() + ($3::double precision * interval '1 second')
         FROM candidates
         WHERE event.id = candidates.id
         RETURNING event.id, event.event_key, event.event_type, event.payload, event.attempts,
                   event.enqueued_at`,
        [this.batchSize, leaseToken, LEASE_SECONDS, QUEUE_RECONCILIATION_INTERVAL_MS, eventIds ?? null],
      ) as ClaimedOutboxEvent[];
    });
    const events = returnedRows<ClaimedOutboxEvent>(claimResult);

    let enqueued = 0;
    for (const event of events) {
      if (event.enqueued_at) {
        const recovered = await this.reconcileEnqueuedEvent(event, leaseToken);
        if (recovered) enqueued += 1;
        continue;
      }

      try {
        await this.queue.add(OUTBOX_EVENT_JOB, { eventId: event.id }, {
          jobId: event.id,
          attempts: MAX_QUEUE_ATTEMPTS,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: 1000,
          removeOnFail: 1000,
        });
      } catch (error) {
        await this.recordPublishFailure(event, leaseToken);
        this.logger.error({
          outboxEventId: event.id,
          errorName: error instanceof Error ? error.name : 'UnknownError',
        }, 'Outbox event could not be enqueued');
        continue;
      }

      if (await this.recordEnqueued(event.id, leaseToken)) enqueued += 1;
    }
    return enqueued;
  }

  private async reconcileEnqueuedEvent(event: ClaimedOutboxEvent, leaseToken: string): Promise<boolean> {
    let existingJob: Awaited<ReturnType<Queue<OutboxJobData>['getJob']>>;
    try {
      existingJob = await this.queue.getJob(event.id);
    } catch (error) {
      await this.markQueueChecked(event.id, leaseToken);
      this.logger.error({
        outboxEventId: event.id,
        errorName: error instanceof Error ? error.name : 'UnknownError',
      }, 'Outbox queue reconciliation could not inspect the job');
      return false;
    }

    if (existingJob) {
      let state: string;
      try {
        state = await existingJob.getState();
      } catch (error) {
        await this.markQueueChecked(event.id, leaseToken);
        this.logger.error({
          outboxEventId: event.id,
          errorName: error instanceof Error ? error.name : 'UnknownError',
        }, 'Outbox queue reconciliation could not read the job state');
        return false;
      }

      if (state === 'failed') {
        await this.markQueueJobFailed(event.id, leaseToken, event.attempts, existingJob.attemptsMade);
      } else {
        await this.markQueueChecked(event.id, leaseToken);
      }
      return false;
    }

    try {
      await this.queue.add(OUTBOX_EVENT_JOB, { eventId: event.id }, {
        jobId: event.id,
        attempts: MAX_QUEUE_ATTEMPTS,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 1000,
        removeOnFail: 1000,
      });
    } catch (error) {
      await this.recordPublishFailure(event, leaseToken);
      this.logger.error({
        outboxEventId: event.id,
        errorName: error instanceof Error ? error.name : 'UnknownError',
      }, 'Outbox event could not be re-enqueued');
      return false;
    }
    return this.recordEnqueued(event.id, leaseToken);
  }

  private async recordEnqueued(eventId: string, leaseToken: string): Promise<boolean> {
    const result = await this.dataSource.query(
      `UPDATE outbox_events
       SET enqueued_at = COALESCE(enqueued_at, now()), queue_checked_at = now(),
           lease_token = NULL, lease_expires_at = NULL, last_error_code = NULL
       WHERE id = $1 AND lease_token = $2 AND dead_lettered_at IS NULL
       RETURNING id`,
      [eventId, leaseToken],
    );
    return returnedRows<{ id: string }>(result).length === 1;
  }

  private async markQueueChecked(eventId: string, leaseToken: string): Promise<void> {
    await this.dataSource.query(
      `UPDATE outbox_events
       SET queue_checked_at = now(), lease_token = NULL, lease_expires_at = NULL
       WHERE id = $1 AND lease_token = $2 AND processed_at IS NULL AND dead_lettered_at IS NULL`,
      [eventId, leaseToken],
    );
  }

  private async markQueueJobFailed(
    eventId: string,
    leaseToken: string,
    attempts: number,
    jobAttempts: number,
  ): Promise<void> {
    await this.dataSource.query(
      `UPDATE outbox_events
       SET dead_lettered_at = now(), attempts = GREATEST(attempts, $3, $4),
           last_error_code = 'QUEUE_JOB_FAILED', queue_checked_at = now(),
           lease_token = NULL, lease_expires_at = NULL
       WHERE id = $1 AND lease_token = $2 AND processed_at IS NULL AND dead_lettered_at IS NULL`,
      [eventId, leaseToken, attempts, jobAttempts],
    );
  }

  private async recordPublishFailure(event: ClaimedOutboxEvent, leaseToken: string): Promise<void> {
    const backoffMs = Math.min(1000 * (2 ** Math.min(event.attempts, 8)), MAX_BACKOFF_MS);
    await this.dataSource.query(
      `UPDATE outbox_events
       SET attempts = GREATEST(attempts, $3) + 1,
           available_at = CASE
             WHEN GREATEST(attempts, $3) + 1 >= $4 THEN available_at
             ELSE now() + ($5::double precision * interval '1 millisecond')
           END,
           dead_lettered_at = CASE WHEN GREATEST(attempts, $3) + 1 >= $4 THEN now() ELSE NULL END,
           last_error_code = 'QUEUE_PUBLISH_FAILED',
           queue_checked_at = CASE WHEN enqueued_at IS NULL THEN queue_checked_at ELSE now() END,
           lease_token = NULL, lease_expires_at = NULL
       WHERE id = $1 AND lease_token = $2 AND processed_at IS NULL AND dead_lettered_at IS NULL`,
      [event.id, leaseToken, event.attempts, this.maxPublishAttempts, backoffMs],
    );
  }

  private logPollFailure(): void {
    this.logger.error('Outbox polling failed; pending events remain durable in PostgreSQL');
  }
}
