import { randomBytes, randomUUID } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { jest } from '@jest/globals';
import { AuditService } from '../src/audit/audit.service.js';
import { AuthService } from '../src/auth/auth.service.js';
import { LoginRateLimiterService } from '../src/auth/login-rate-limiter.service.js';
import { PasswordHasherService } from '../src/auth/password-hasher.service.js';
import type { AuthTokenPair } from '../src/auth/auth.types.js';
import { createDataSourceOptions } from '../src/database/data-source.js';
import {
  assertPassengerTestDatabaseReady,
  assertPassengerTestDataSourceConfiguration,
} from '../src/database/migrations/migration-safety.js';
import { AuditEventEntity, UserEntity, UserStatus } from '../src/database/entities.js';

const databaseUrl = process.env.MOVY_TEST_DATABASE_URL;

describe('authentication sessions against PostgreSQL', () => {
  let dataSource: DataSource;
  let auth: AuthService;
  let jwt: JwtService;
  let userId: string;
  let email: string;
  let password: string;

  beforeAll(async () => {
    dataSource = new DataSource({ ...createDataSourceOptions(databaseUrl!), logging: false });
    assertPassengerTestDataSourceConfiguration(dataSource.options);
    await dataSource.initialize();
    await assertPassengerTestDatabaseReady(dataSource);

    const testSecret = randomBytes(48).toString('base64url');
    const config = new ConfigService({
      ACCESS_TOKEN_TTL_SECONDS: 900,
      REFRESH_TOKEN_TTL_DAYS: 30,
      JWT_ACCESS_SECRET: testSecret,
      JWT_ISSUER: 'movy-api-test',
      JWT_AUDIENCE: 'movy-test-clients',
      RATE_LIMIT_KEY_SECRET: randomBytes(48).toString('base64url'),
    });
    jwt = new JwtService({ secret: testSecret });
    const passwords = new PasswordHasherService();
    const rateLimiter = {
      recordAttempt: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
      clearIdentityAttempts: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
    } as unknown as LoginRateLimiterService;
    const logger = {
      setContext: jest.fn(),
      warn: jest.fn(),
    } as unknown as PinoLogger;
    auth = new AuthService(
      dataSource.getRepository(UserEntity),
      dataSource,
      jwt,
      config,
      passwords,
      rateLimiter,
      new AuditService(dataSource.getRepository(AuditEventEntity)),
      logger,
    );

    userId = randomUUID();
    email = `movy-${randomUUID()}@example.invalid`;
    password = randomBytes(32).toString('base64url');
    await dataSource.getRepository(UserEntity).insert({
      id: userId,
      email,
      passwordHash: await passwords.hash(password),
      status: UserStatus.Active,
    });
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  afterEach(async () => {
    if (dataSource?.isInitialized && userId) {
      await dataSource.getRepository(UserEntity).update(userId, { status: UserStatus.Active });
    }
  });

  it('logs in, rotates refresh tokens once, detects reuse, and revokes the session family', async () => {
    const first = await auth.login(email, password, { ipAddress: '192.0.2.10', requestId: randomUUID() });
    expect(first.tokenType).toBe('Bearer');
    const claims = await jwt.verifyAsync<{ sub: string; sid: string }>(first.accessToken, {
      issuer: 'movy-api-test',
      audience: 'movy-test-clients',
      algorithms: ['HS256'],
    });
    expect(claims.sub).toBe(userId);

    const second = await auth.refresh(first.refreshToken, randomUUID());
    expect(second.refreshToken).not.toBe(first.refreshToken);
    await expect(auth.refresh(first.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(auth.refresh(second.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);

    const session = await dataSource.query('SELECT revoked_at FROM auth_sessions WHERE id = $1', [claims.sid]) as Array<{ revoked_at: Date | null }>;
    expect(session[0]?.revoked_at).toBeInstanceOf(Date);
    const auditRows = await dataSource.query(
      `SELECT event_type FROM audit_events WHERE resource_id = $1 ORDER BY created_at`,
      [claims.sid],
    ) as Array<{ event_type: string }>;
    expect(auditRows.map(({ event_type }) => event_type)).toEqual([
      'auth.session.created',
      'auth.refresh.rotated',
      'auth.refresh.reuse_detected',
    ]);
  });

  it('revokes a session on logout and keeps identity data available for account policy checks', async () => {
    const pair = await auth.login(email, password, { ipAddress: '192.0.2.10', requestId: randomUUID() });
    const claims = await jwt.verifyAsync<{ sid: string }>(pair.accessToken, {
      issuer: 'movy-api-test',
      audience: 'movy-test-clients',
      algorithms: ['HS256'],
    });
    await auth.logout(userId, claims.sid, randomUUID());
    const session = await dataSource.query('SELECT revoked_at FROM auth_sessions WHERE id = $1', [claims.sid]) as Array<{ revoked_at: Date | null }>;
    expect(session[0]?.revoked_at).toBeInstanceOf(Date);
    await expect(auth.refresh(pair.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(auth.currentUser(userId)).resolves.toMatchObject({ id: userId, email, permissions: [] });
  });

  it('revokes and audits a refresh session when the account is no longer active', async () => {
    const pair = await auth.login(email, password, { ipAddress: '192.0.2.15', requestId: randomUUID() });
    const claims = await jwt.verifyAsync<{ sid: string }>(pair.accessToken, {
      issuer: 'movy-api-test',
      audience: 'movy-test-clients',
      algorithms: ['HS256'],
    });
    await dataSource.getRepository(UserEntity).update(userId, { status: UserStatus.Disabled });

    await expect(auth.refresh(pair.refreshToken, randomUUID())).rejects.toBeInstanceOf(UnauthorizedException);
    const session = await dataSource.query(
      'SELECT revoked_at FROM auth_sessions WHERE id = $1',
      [claims.sid],
    ) as Array<{ revoked_at: Date | null }>;
    expect(session[0]?.revoked_at).toBeInstanceOf(Date);
    await expect(auth.currentUser(userId)).rejects.toBeInstanceOf(UnauthorizedException);

    await dataSource.getRepository(UserEntity).update(userId, { status: UserStatus.Active });
    await expect(auth.refresh(pair.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);
    const events = await dataSource.query(
      `SELECT event_type FROM audit_events WHERE resource_id = $1`,
      [claims.sid],
    ) as Array<{ event_type: string }>;
    expect(events.map(({ event_type }) => event_type)).toContain('auth.refresh.denied_inactive_account');
  });

  it('serializes concurrent refreshes and revokes the session after token reuse', async () => {
    const pair = await auth.login(email, password, { ipAddress: '192.0.2.20', requestId: randomUUID() });
    const results = await Promise.allSettled([
      auth.refresh(pair.refreshToken, randomUUID()),
      auth.refresh(pair.refreshToken, randomUUID()),
    ]);
    const successful = results.filter((result): result is PromiseFulfilledResult<AuthTokenPair> => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');

    expect(successful).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const claims = await jwt.verifyAsync<{ sid: string }>(successful[0]!.value.accessToken, {
      issuer: 'movy-api-test',
      audience: 'movy-test-clients',
      algorithms: ['HS256'],
    });
    const rows = await dataSource.query('SELECT revoked_at FROM auth_sessions WHERE id = $1', [claims.sid]) as Array<{ revoked_at: Date | null }>;
    expect(rows[0]?.revoked_at).toBeInstanceOf(Date);
    await expect(auth.refresh(successful[0]!.value.refreshToken)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
