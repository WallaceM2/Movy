import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { DataSource, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import {
  AuthSessionEntity,
  RefreshTokenEntity,
  UserEntity,
  UserStatus,
} from '../database/entities.js';
import { AccessClaims, AuthTokenPair } from './auth.types.js';
import { LoginRateLimiterService } from './login-rate-limiter.service.js';
import { PasswordHasherService } from './password-hasher.service.js';

interface LoginContext {
  ipAddress?: string | undefined;
  requestId?: string | undefined;
}

interface RefreshOutcome {
  pair?: AuthTokenPair;
  reuseDetected?: boolean;
}

@Injectable()
export class AuthService {
  private readonly accessTtlSeconds: number;
  private readonly refreshTtlDays: number;
  private readonly ipHashSecret: string;

  constructor(
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    private readonly dataSource: DataSource,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly passwords: PasswordHasherService,
    private readonly rateLimiter: LoginRateLimiterService,
    private readonly audit: AuditService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(AuthService.name);
    this.accessTtlSeconds = config.getOrThrow<number>('ACCESS_TOKEN_TTL_SECONDS');
    this.refreshTtlDays = config.getOrThrow<number>('REFRESH_TOKEN_TTL_DAYS');
    this.ipHashSecret = config.getOrThrow<string>('RATE_LIMIT_KEY_SECRET');
  }

  async login(email: string, password: string, context: LoginContext): Promise<AuthTokenPair> {
    const normalizedEmail = email.trim().toLowerCase();
    await this.rateLimiter.recordAttempt(context.ipAddress ?? 'unknown', normalizedEmail);

    const user = await this.users.findOne({
      where: { email: normalizedEmail },
      select: { id: true, email: true, status: true, passwordHash: true },
    });
    const validPassword = await this.passwords.verify(user?.passwordHash, password);
    if (!user || !validPassword || user.status !== UserStatus.Active) {
      this.logger.warn({ requestId: context.requestId, outcome: 'rejected' }, 'Authentication attempt rejected');
      throw new UnauthorizedException('Invalid email or password');
    }

    await this.rateLimiter.clearIdentityAttempts(normalizedEmail);
    const now = new Date();
    const sessionId = randomUUID();
    const familyId = randomUUID();
    const rawRefreshToken = this.createRawRefreshToken();
    const session = this.dataSource.getRepository(AuthSessionEntity).create({
      id: sessionId,
      userId: user.id,
      familyId,
      ipHash: context.ipAddress ? this.hashIp(context.ipAddress) : null,
      userAgent: null,
      expiresAt: this.refreshExpiry(now),
      revokedAt: null,
    });
    const refreshToken = this.dataSource.getRepository(RefreshTokenEntity).create({
      sessionId,
      tokenHash: this.hashRefreshToken(rawRefreshToken),
      expiresAt: this.refreshExpiry(now),
      consumedAt: null,
      revokedAt: null,
    });
    const accessToken = await this.issueAccessToken(user.id, sessionId);

    await this.dataSource.transaction(async (manager) => {
      await manager.save(AuthSessionEntity, session);
      await manager.save(RefreshTokenEntity, refreshToken);
      await this.audit.record({
        actorUserId: user.id,
        eventType: 'auth.session.created',
        resourceType: 'auth_session',
        resourceId: sessionId,
        requestId: context.requestId,
        source: 'api',
        metadata: { familyId },
      }, manager);
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      tokenType: 'Bearer',
      expiresIn: this.accessTtlSeconds,
    };
  }

  async refresh(rawRefreshToken: string, requestId?: string): Promise<AuthTokenPair> {
    const tokenHash = this.hashRefreshToken(rawRefreshToken);
    const outcome = await this.dataSource.transaction(async (manager): Promise<RefreshOutcome> => {
      const token = await manager.getRepository(RefreshTokenEntity)
        .createQueryBuilder('refresh')
        .innerJoinAndSelect('refresh.session', 'session')
        .setLock('pessimistic_write')
        .where('refresh.tokenHash = :tokenHash', { tokenHash })
        .getOne();

      if (!token) return {};
      const now = new Date();
      const expired = token.expiresAt <= now || token.session.expiresAt <= now;
      if (token.consumedAt || token.revokedAt || token.session.revokedAt || expired) {
        if (token.consumedAt && !token.session.revokedAt) {
          await manager.update(AuthSessionEntity, { id: token.sessionId }, { revokedAt: now });
          await manager.createQueryBuilder()
            .update(RefreshTokenEntity)
            .set({ revokedAt: now })
            .where('session_id = :sessionId', { sessionId: token.sessionId })
            .execute();
          await this.audit.record({
            actorUserId: token.session.userId,
            eventType: 'auth.refresh.reuse_detected',
            resourceType: 'auth_session',
            resourceId: token.sessionId,
            requestId,
            source: 'api',
          }, manager);
          return { reuseDetected: true };
        }
        return {};
      }

      const user = await manager.getRepository(UserEntity).findOne({
        where: { id: token.session.userId },
        select: { id: true, status: true },
        lock: { mode: 'pessimistic_write' },
      });
      if (user?.status !== UserStatus.Active) {
        await manager.update(AuthSessionEntity, { id: token.sessionId }, { revokedAt: now });
        await manager.createQueryBuilder()
          .update(RefreshTokenEntity)
          .set({ revokedAt: now })
          .where('session_id = :sessionId', { sessionId: token.sessionId })
          .andWhere('revoked_at IS NULL')
          .execute();
        await this.audit.record({
          actorUserId: token.session.userId,
          eventType: 'auth.refresh.denied_inactive_account',
          resourceType: 'auth_session',
          resourceId: token.sessionId,
          requestId,
          source: 'api',
          metadata: { reason: 'account_inactive' },
        }, manager);
        return {};
      }

      token.consumedAt = now;
      await manager.save(RefreshTokenEntity, token);
      const nextRawToken = this.createRawRefreshToken();
      const nextRefresh = manager.create(RefreshTokenEntity, {
        sessionId: token.sessionId,
        tokenHash: this.hashRefreshToken(nextRawToken),
        expiresAt: token.session.expiresAt,
        consumedAt: null,
        revokedAt: null,
      });
      await manager.save(RefreshTokenEntity, nextRefresh);
      await this.audit.record({
        actorUserId: token.session.userId,
        eventType: 'auth.refresh.rotated',
        resourceType: 'auth_session',
        resourceId: token.sessionId,
        requestId,
        source: 'api',
      }, manager);
      const accessToken = await this.issueAccessToken(token.session.userId, token.sessionId);
      return {
        pair: {
          accessToken,
          refreshToken: nextRawToken,
          tokenType: 'Bearer',
          expiresIn: this.accessTtlSeconds,
        },
      };
    });

    if (!outcome.pair) {
      if (outcome.reuseDetected) this.logger.warn({ requestId, outcome: 'refresh_reuse' }, 'Refresh-token reuse revoked a session');
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    return outcome.pair;
  }

  async logout(userId: string, sessionId: string, requestId?: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const now = new Date();
      const updatedSessions = await manager.createQueryBuilder()
        .update(AuthSessionEntity)
        .set({ revokedAt: now })
        .where('id = :sessionId', { sessionId })
        .andWhere('user_id = :userId', { userId })
        .andWhere('revoked_at IS NULL')
        .returning('id')
        .execute();
      if (updatedSessions.affected) {
        await manager.createQueryBuilder()
          .update(RefreshTokenEntity)
          .set({ revokedAt: now })
          .where('session_id = :sessionId', { sessionId })
          .andWhere('revoked_at IS NULL')
          .execute();
        await this.audit.record({
          actorUserId: userId,
          eventType: 'auth.session.revoked',
          resourceType: 'auth_session',
          resourceId: sessionId,
          requestId,
          source: 'api',
        }, manager);
      }
    });
  }

  async currentUser(userId: string): Promise<{ id: string; email: string; permissions: string[] }> {
    const rows = await this.dataSource.query(
      `SELECT u.id, u.email, COALESCE(array_agg(DISTINCT p.code) FILTER (WHERE p.code IS NOT NULL), '{}') AS permissions
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id AND r.active = true
       LEFT JOIN role_permissions rp ON rp.role_id = r.id
       LEFT JOIN permissions p ON p.id = rp.permission_id
       WHERE u.id = $1 AND u.status = 'active'
       GROUP BY u.id, u.email`,
      [userId],
    ) as Array<{ id: string; email: string; permissions: string[] }>;
    const user = rows[0];
    if (!user) throw new UnauthorizedException('The user account is no longer active');
    return user;
  }

  private async issueAccessToken(userId: string, sessionId: string): Promise<string> {
    const payload: Omit<AccessClaims, 'sub' | 'iss' | 'aud'> = { sid: sessionId };
    return this.jwt.signAsync(payload, {
      algorithm: 'HS256',
      subject: userId,
      issuer: this.config.getOrThrow<string>('JWT_ISSUER'),
      audience: this.config.getOrThrow<string>('JWT_AUDIENCE'),
      expiresIn: this.accessTtlSeconds,
    });
  }

  private createRawRefreshToken(): string {
    return randomBytes(32).toString('base64url');
  }

  private hashRefreshToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private hashIp(ipAddress: string): string {
    return createHmac('sha256', this.ipHashSecret).update(ipAddress).digest('hex');
  }

  private refreshExpiry(from: Date): Date {
    return new Date(from.getTime() + this.refreshTtlDays * 24 * 60 * 60 * 1000);
  }
}
