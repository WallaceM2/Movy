import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../core/redis.module.js';

@Injectable()
export class HealthService {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  async ready(): Promise<{ status: 'ok'; checks: { postgres: 'ok'; redis: 'ok' } }> {
    try {
      await Promise.all([this.dataSource.query('SELECT 1'), this.redis.ping()]);
      return { status: 'ok', checks: { postgres: 'ok', redis: 'ok' } };
    } catch {
      throw new ServiceUnavailableException('A required dependency is unavailable');
    }
  }
}
