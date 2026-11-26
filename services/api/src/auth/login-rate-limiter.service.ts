import { createHmac } from 'node:crypto';
import { HttpException, HttpStatus, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../core/redis.module.js';

const WINDOW_SECONDS = 15 * 60;
const MAX_PER_IP = 30;
const MAX_PER_IDENTITY = 10;

const RECORD_ATTEMPT_SCRIPT = `
  local ip_count = redis.call('INCR', KEYS[1])
  if ip_count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
  local identity_count = redis.call('INCR', KEYS[2])
  if identity_count == 1 then redis.call('EXPIRE', KEYS[2], ARGV[1]) end
  return { ip_count, identity_count }
`;

@Injectable()
export class LoginRateLimiterService {
  private readonly keySecret: string;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    config: ConfigService,
  ) {
    this.keySecret = config.getOrThrow<string>('RATE_LIMIT_KEY_SECRET');
  }

  async recordAttempt(ipAddress: string, normalizedEmail: string): Promise<void> {
    const ipKey = this.key('ip', ipAddress);
    const identityKey = this.key('identity', normalizedEmail);
    let counts: unknown;
    try {
      counts = await this.redis.eval(RECORD_ATTEMPT_SCRIPT, 2, ipKey, identityKey, String(WINDOW_SECONDS));
    } catch {
      throw new ServiceUnavailableException('Authentication protection is temporarily unavailable');
    }

    if (!Array.isArray(counts) || counts.length !== 2) {
      throw new ServiceUnavailableException('Authentication protection is temporarily unavailable');
    }
    if (Number(counts[0]) > MAX_PER_IP || Number(counts[1]) > MAX_PER_IDENTITY) {
      throw new HttpException('Too many authentication attempts', HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  async clearIdentityAttempts(normalizedEmail: string): Promise<void> {
    try {
      await this.redis.del(this.key('identity', normalizedEmail));
    } catch {
      throw new ServiceUnavailableException('Authentication protection is temporarily unavailable');
    }
  }

  private key(scope: string, value: string): string {
    const digest = createHmac('sha256', this.keySecret).update(value).digest('hex');
    return `movy:auth:login:${scope}:${digest}`;
  }
}
