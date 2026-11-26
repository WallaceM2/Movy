import { HttpException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import { jest } from '@jest/globals';
import { LoginRateLimiterService } from './login-rate-limiter.service.js';

describe('LoginRateLimiterService', () => {
  const secret = 'local-test-only-secret-that-is-long-enough';
  const config = new ConfigService({ RATE_LIMIT_KEY_SECRET: secret });

  it('limits an identity after ten attempts and stores only keyed digests in Redis keys', async () => {
    const evalCommand = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([10, 10]);
    const redis = { eval: evalCommand } as unknown as Redis;
    const service = new LoginRateLimiterService(redis, config);
    await expect(service.recordAttempt('192.0.2.12', 'private-user@example.invalid')).resolves.toBeUndefined();
    expect(evalCommand).toHaveBeenCalledTimes(1);
    const [, , ipKey, identityKey] = evalCommand.mock.calls[0] as [string, number, string, string, string];
    expect(ipKey).toMatch(/^movy:auth:login:ip:[a-f0-9]{64}$/);
    expect(identityKey).toMatch(/^movy:auth:login:identity:[a-f0-9]{64}$/);
    expect(ipKey).not.toContain('192.0.2.12');
    expect(identityKey).not.toContain('private-user@example.invalid');

    evalCommand.mockResolvedValue([11, 11]);
    await expect(service.recordAttempt('192.0.2.12', 'private-user@example.invalid'))
      .rejects.toMatchObject({ status: 429 });
  });

  it('limits an IP after thirty attempts even when identities differ', async () => {
    const redis = { eval: jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([31, 1]) } as unknown as Redis;
    const service = new LoginRateLimiterService(redis, config);
    await expect(service.recordAttempt('192.0.2.12', 'another@example.invalid'))
      .rejects.toBeInstanceOf(HttpException);
  });

  it('fails closed when Redis is unavailable or returns malformed data', async () => {
    const evalCommand = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockRejectedValue(new Error('offline'));
    const redis = { eval: evalCommand } as unknown as Redis;
    const service = new LoginRateLimiterService(redis, config);
    await expect(service.recordAttempt('192.0.2.12', 'private-user@example.invalid'))
      .rejects.toBeInstanceOf(ServiceUnavailableException);

    evalCommand.mockResolvedValue('unexpected');
    await expect(service.recordAttempt('192.0.2.12', 'private-user@example.invalid'))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('clears only the keyed identity counter after successful authentication', async () => {
    const deleteKey = jest.fn<(...args: unknown[]) => Promise<number>>().mockResolvedValue(1);
    const redis = {
      eval: jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([1, 1]),
      del: deleteKey,
    } as unknown as Redis;
    const service = new LoginRateLimiterService(redis, config);
    await service.clearIdentityAttempts('private-user@example.invalid');
    expect(deleteKey).toHaveBeenCalledWith(expect.stringMatching(/^movy:auth:login:identity:[a-f0-9]{64}$/));
  });
});
