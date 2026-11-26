import { ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { Redis } from 'ioredis';
import { jest } from '@jest/globals';
import { HealthService } from './health.service.js';

describe('HealthService', () => {
  it('reports liveness without depending on external services', () => {
    const service = new HealthService({} as DataSource, {} as Redis);
    expect(service.live()).toEqual({ status: 'ok' });
  });

  it('reports readiness only when PostgreSQL and Redis respond', async () => {
    const db = { query: jest.fn<() => Promise<unknown[]>>().mockResolvedValue([{ '?column?': 1 }]) } as unknown as DataSource;
    const redis = { ping: jest.fn<() => Promise<string>>().mockResolvedValue('PONG') } as unknown as Redis;
    const service = new HealthService(db, redis);
    await expect(service.ready()).resolves.toEqual({ status: 'ok', checks: { postgres: 'ok', redis: 'ok' } });
  });

  it('returns unavailable if a dependency fails', async () => {
    const db = { query: jest.fn<() => Promise<unknown[]>>().mockRejectedValue(new Error('database unavailable')) } as unknown as DataSource;
    const redis = { ping: jest.fn<() => Promise<string>>().mockResolvedValue('PONG') } as unknown as Redis;
    const service = new HealthService(db, redis);
    await expect(service.ready()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
