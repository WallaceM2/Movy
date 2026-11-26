import { Injectable, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { OutboxService } from '../outbox/outbox.service.js';
import { OUTBOX_SESSION_EXPIRY_EVENT } from '../outbox/outbox.types.js';

const EXPIRY_SCAN_INTERVAL_MS = 5 * 60 * 1000;
const SCHEDULER_POLL_INTERVAL_MS = 60 * 1000;

@Injectable()
export class SessionExpiryScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(SessionExpiryScheduler.name);
  }

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      void this.scheduleCurrentBucket().catch(() => undefined);
    }, SCHEDULER_POLL_INTERVAL_MS);
    this.timer.unref();
    void this.scheduleCurrentBucket().catch(() => undefined);
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async scheduleCurrentBucket(now = new Date()): Promise<string> {
    const bucketStart = Math.floor(now.getTime() / EXPIRY_SCAN_INTERVAL_MS) * EXPIRY_SCAN_INTERVAL_MS;
    const scheduledAt = new Date(bucketStart).toISOString();
    const eventKey = `auth.sessions.expire:${scheduledAt}`;
    try {
      return await this.dataSource.transaction((manager) => this.outbox.append(manager, {
        eventKey,
        eventType: OUTBOX_SESSION_EXPIRY_EVENT,
        payload: { scheduledAt },
      }));
    } catch (error) {
      this.logger.error({ errorName: error instanceof Error ? error.name : 'UnknownError' }, 'Session expiry outbox scheduling failed');
      throw error;
    }
  }
}
