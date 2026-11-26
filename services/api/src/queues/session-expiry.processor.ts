import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, UnrecoverableError } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { OutboxConsumerService } from '../outbox/outbox-consumer.service.js';
import { DOMAIN_EVENTS_QUEUE, OUTBOX_EVENT_JOB, OUTBOX_SESSION_EXPIRY_EVENT, type OutboxJobData } from '../outbox/outbox.types.js';
import { AUTH_SESSION_EXPIRY_CONSUMER } from './queue.constants.js';

@Processor(DOMAIN_EVENTS_QUEUE, { concurrency: 2 })
export class SessionExpiryProcessor extends WorkerHost {
  constructor(
    private readonly outbox: OutboxConsumerService,
    private readonly dataSource: DataSource,
    private readonly logger: PinoLogger,
  ) {
    super();
    this.logger.setContext(SessionExpiryProcessor.name);
  }

  async process(job: Job<OutboxJobData>): Promise<unknown> {
    if (job.name !== OUTBOX_EVENT_JOB) {
      throw new UnrecoverableError(`Unsupported job type: ${job.name}`);
    }
    const eventId = job.data?.eventId;
    if (!eventId || job.id !== eventId) {
      throw new UnrecoverableError('An outbox event requires a stable matching queue job ID');
    }

    const result = await this.outbox.consume(eventId, AUTH_SESSION_EXPIRY_CONSUMER, async (manager, event) => {
      if (event.eventType !== OUTBOX_SESSION_EXPIRY_EVENT) {
        throw new UnrecoverableError(`Unsupported outbox event type: ${event.eventType}`);
      }
      const expired = await manager.query(
        `WITH expired_sessions AS (
           UPDATE auth_sessions
           SET revoked_at = now()
           WHERE revoked_at IS NULL AND expires_at <= now()
           RETURNING id, user_id, expires_at
         ), expired_tokens AS (
           UPDATE refresh_tokens token
           SET revoked_at = now()
           FROM expired_sessions session
           WHERE token.session_id = session.id AND token.revoked_at IS NULL
           RETURNING token.id
         )
         INSERT INTO audit_events (
           actor_user_id, event_type, resource_type, resource_id, source, metadata
         )
         SELECT user_id, 'auth.session.expired', 'auth_session', id::text, 'worker',
           jsonb_build_object('expiredAt', expires_at)
         FROM expired_sessions
         RETURNING id`,
      ) as unknown[];
      return { sessionsRevoked: expired.length };
    });

    return result.duplicate ? { duplicate: true } : result.result;
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job<OutboxJobData> | undefined, error: Error): Promise<void> {
    this.logger.error({
      jobId: job?.id,
      jobName: job?.name,
      errorName: error.name,
    }, 'Queue job failed');
    const eventId = job?.data?.eventId;
    if (job?.name !== OUTBOX_EVENT_JOB || !eventId) return;

    const attempts = Number(job.opts.attempts ?? 1);
    const terminalFailure = error instanceof UnrecoverableError || job.attemptsMade >= attempts;
    try {
      await this.dataSource.query(
        `UPDATE outbox_events
         SET attempts = attempts + 1,
             dead_lettered_at = CASE WHEN $2 THEN now() ELSE NULL END,
             last_error_code = CASE WHEN $2 THEN 'CONSUMER_FAILED' ELSE 'CONSUMER_RETRY_PENDING' END
         WHERE id = $1 AND processed_at IS NULL AND dead_lettered_at IS NULL`,
        [eventId, terminalFailure],
      );
    } catch (persistenceError) {
      this.logger.error({
        outboxEventId: eventId,
        errorName: persistenceError instanceof Error ? persistenceError.name : 'UnknownError',
      }, 'Failed queue attempt could not be recorded in PostgreSQL');
    }
  }
}
