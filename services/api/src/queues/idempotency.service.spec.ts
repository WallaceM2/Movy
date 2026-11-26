import { DataSource, EntityManager } from 'typeorm';
import { jest } from '@jest/globals';
import { JobIdempotencyService } from './idempotency.service.js';

describe('JobIdempotencyService', () => {
  it('runs work once for a job key and skips duplicate deliveries', async () => {
    const manager = {
      query: jest.fn<(...args: unknown[]) => Promise<unknown[]>>()
        .mockResolvedValueOnce([{ idempotency_key: 'job-1' }])
        .mockResolvedValueOnce([]),
    } as unknown as EntityManager;
    const db = {
      transaction: (work: (transaction: EntityManager) => Promise<unknown>) => work(manager),
    } as unknown as DataSource;
    const service = new JobIdempotencyService(db);
    const handler = jest.fn<(manager: EntityManager) => Promise<string>>(async () => 'done');

    await expect(service.run('job-1', 'consumer-v1', handler)).resolves.toEqual({ duplicate: false, result: 'done' });
    await expect(service.run('job-1', 'consumer-v1', handler)).resolves.toEqual({ duplicate: true });
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
