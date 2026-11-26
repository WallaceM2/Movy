import { randomUUID } from 'node:crypto';
import { Job, Queue, QueueEvents, Worker } from 'bullmq';

const redisUrl = process.env.MOVY_TEST_REDIS_URL;

describe('BullMQ and Redis integration', () => {
  it('retries a failed job with the configured attempt limit and then completes', async () => {
    const parsed = new URL(redisUrl!);
    const connection = {
      host: parsed.hostname.replace(/^\[|\]$/g, ''),
      port: parsed.port ? Number(parsed.port) : 6379,
      ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
      ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
      ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
      maxRetriesPerRequest: null,
    };
    const queueName = `movy-ci-${randomUUID()}`;
    const queue = new Queue(queueName, { connection });
    const events = new QueueEvents(queueName, { connection });
    let processorCalls = 0;
    const worker = new Worker(queueName, async (job) => {
      processorCalls += 1;
      if (job.attemptsMade < 2) throw new Error('expected transient test failure');
      return { completed: true };
    }, { connection });

    try {
      await Promise.all([queue.waitUntilReady(), events.waitUntilReady(), worker.waitUntilReady()]);
      const job = await queue.add('retry-contract', { testRun: randomUUID() }, {
        attempts: 3,
        backoff: { type: 'fixed', delay: 20 },
        removeOnComplete: false,
        removeOnFail: false,
      });
      await expect(job.waitUntilFinished(events, 15_000)).resolves.toEqual({ completed: true });
      expect(processorCalls).toBe(3);
      const completedJob = await Job.fromId(queue, job.id!);
      expect(completedJob?.attemptsMade).toBe(3);
    } finally {
      await worker.close();
      await events.close();
      await queue.obliterate({ force: true });
      await queue.close();
    }
  }, 20_000);

  it('moves a permanently failing job to the failed set after the final attempt', async () => {
    const parsed = new URL(redisUrl!);
    const connection = {
      host: parsed.hostname.replace(/^\[|\]$/g, ''),
      port: parsed.port ? Number(parsed.port) : 6379,
      ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
      ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
      ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
      maxRetriesPerRequest: null,
    };
    const queueName = `movy-dead-letter-${randomUUID()}`;
    const queue = new Queue(queueName, { connection });
    const events = new QueueEvents(queueName, { connection });
    let processorCalls = 0;
    const worker = new Worker(queueName, async () => {
      processorCalls += 1;
      throw new Error('expected terminal test failure');
    }, { connection });

    try {
      await Promise.all([queue.waitUntilReady(), events.waitUntilReady(), worker.waitUntilReady()]);
      const job = await queue.add('dead-letter-contract', { testRun: randomUUID() }, {
        attempts: 3,
        backoff: { type: 'fixed', delay: 10 },
        removeOnComplete: false,
        removeOnFail: false,
      });
      await expect(job.waitUntilFinished(events, 15_000)).rejects.toThrow('expected terminal test failure');
      const failedJob = await Job.fromId(queue, job.id!);
      expect(processorCalls).toBe(3);
      expect(failedJob).toMatchObject({ attemptsMade: 3, failedReason: 'expected terminal test failure' });
      await expect(queue.getFailedCount()).resolves.toBe(1);
    } finally {
      await worker.close();
      await events.close();
      await queue.obliterate({ force: true });
      await queue.close();
    }
  }, 20_000);

  it('distributes jobs across workers without duplicate delivery', async () => {
    const parsed = new URL(redisUrl!);
    const connection = {
      host: parsed.hostname.replace(/^\[|\]$/g, ''),
      port: parsed.port ? Number(parsed.port) : 6379,
      ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
      ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
      ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
      maxRetriesPerRequest: null,
    };
    const queueName = `movy-workers-${randomUUID()}`;
    const queue = new Queue<{ testRun: string }>(queueName, { connection });
    const events = new QueueEvents(queueName, { connection });
    let active = 0;
    let peakConcurrency = 0;
    const deliveries = new Map<string, number>();
    const processor = async (job: Job<{ testRun: string }>): Promise<string> => {
      active += 1;
      peakConcurrency = Math.max(peakConcurrency, active);
      await new Promise<void>((resolve) => setTimeout(resolve, 40));
      deliveries.set(job.data.testRun, (deliveries.get(job.data.testRun) ?? 0) + 1);
      active -= 1;
      return job.data.testRun;
    };
    const workers = [
      new Worker(queueName, processor, { connection, concurrency: 2 }),
      new Worker(queueName, processor, { connection, concurrency: 2 }),
    ];

    try {
      await Promise.all([queue.waitUntilReady(), events.waitUntilReady(), ...workers.map((worker) => worker.waitUntilReady())]);
      const jobs = await Promise.all(Array.from({ length: 8 }, async () => {
        const testRun = randomUUID();
        return queue.add('concurrent-contract', { testRun }, { removeOnComplete: false });
      }));
      await Promise.all(jobs.map((job) => job.waitUntilFinished(events, 15_000)));
      expect(deliveries.size).toBe(8);
      expect([...deliveries.values()]).toEqual(Array.from({ length: 8 }, () => 1));
      expect(peakConcurrency).toBeGreaterThan(1);
    } finally {
      await Promise.all(workers.map((worker) => worker.close()));
      await events.close();
      await queue.obliterate({ force: true });
      await queue.close();
    }
  }, 20_000);
});
