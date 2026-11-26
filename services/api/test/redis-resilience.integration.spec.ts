import { randomBytes } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis, type RedisOptions } from 'ioredis';
import { LoginRateLimiterService } from '../src/auth/login-rate-limiter.service.js';

const redisUrl = process.env.MOVY_TEST_REDIS_URL;

function connectionOptions(): RedisOptions {
  const parsed = new URL(redisUrl!);
  return {
    host: parsed.hostname.replace(/^\[|\]$/g, ''),
    port: parsed.port ? Number(parsed.port) : 6379,
    ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: 1,
    enableReadyCheck: true,
    lazyConnect: true,
  };
}

describe('Redis resilience with real clients', () => {
  it('connects and reconnects to the configured local Redis service', async () => {
    const redis = new Redis(connectionOptions());
    redis.on('error', () => undefined);
    try {
      await redis.connect();
      await expect(redis.ping()).resolves.toBe('PONG');
      redis.disconnect();
      await new Promise<void>((resolve) => setTimeout(resolve, 25));
      expect(redis.status).toBe('end');
      await redis.connect();
      await expect(redis.ping()).resolves.toBe('PONG');
    } finally {
      if (redis.status !== 'end') redis.disconnect();
    }
  });

  it('fails authentication closed when a real Redis connection is unavailable', async () => {
    const unavailableRedis = new Redis({
      host: '127.0.0.1',
      port: 1,
      lazyConnect: true,
      connectTimeout: 250,
      maxRetriesPerRequest: 1,
      retryStrategy: () => null,
      enableOfflineQueue: false,
    });
    unavailableRedis.on('error', () => undefined);
    const limiter = new LoginRateLimiterService(
      unavailableRedis,
      new ConfigService({ RATE_LIMIT_KEY_SECRET: randomBytes(48).toString('base64url') }),
    );

    try {
      await expect(limiter.recordAttempt('192.0.2.44', 'offline-test@example.invalid'))
        .rejects.toBeInstanceOf(ServiceUnavailableException);
    } finally {
      if (unavailableRedis.status !== 'end') unavailableRedis.disconnect();
    }
  }, 10_000);
});
