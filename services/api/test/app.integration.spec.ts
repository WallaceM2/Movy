import { randomBytes, randomUUID } from 'node:crypto';
import { Controller, Get, Req, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Logger } from 'nestjs-pino';
import { Redis } from 'ioredis';
import { DataSource, type Repository } from 'typeorm';
import type { Request } from 'express';
import request from 'supertest';
import { createDataSourceOptions } from '../src/database/data-source.js';
import {
  assertPassengerTestDatabaseReady,
  assertPassengerTestDataSourceConfiguration,
} from '../src/database/migrations/migration-safety.js';
import { UserEntity, UserStatus } from '../src/database/entities.js';
import { PasswordHasherService } from '../src/auth/password-hasher.service.js';
import { AUTHORIZATION_GUARD_PROVIDERS } from '../src/auth/authorization-guard.providers.js';
import { ResourceAccessResolverRegistry } from '../src/auth/resource-access-resolver.registry.js';
import { ResourceAuthorizationService } from '../src/auth/resource-authorization.service.js';
import { RequirePermissions } from '../src/auth/permissions.decorator.js';

@Controller({ path: 'test/authorization', version: '1' })
class AuthorizationIntegrationController {
  @Get('users/manage')
  @RequirePermissions('users:manage')
  manageUsers(@Req() request: Request) {
    return { actorId: request.user?.userId };
  }
}

const databaseUrl = process.env.MOVY_TEST_DATABASE_URL;
const redisUrl = process.env.MOVY_TEST_REDIS_URL;
const environmentKeys = [
  'NODE_ENV',
  'DATABASE_URL',
  'DATABASE_SSL',
  'DATABASE_POOL_SIZE',
  'REDIS_HOST',
  'REDIS_PORT',
  'REDIS_PASSWORD',
  'REDIS_TLS',
  'JWT_ACCESS_SECRET',
  'RATE_LIMIT_KEY_SECRET',
  'LOG_LEVEL',
  'CORS_ORIGINS',
] as const;
const previousEnvironment = new Map<string, string | undefined>();
const queuePrefixes = ['bull', 'movy-test'] as const;

async function readDomainEventQueueCounts(redis: Redis, prefix: string): Promise<Record<string, number>> {
  const key = `${prefix}:domain-events`;
  const values = await Promise.all([
    redis.llen(`${key}:wait`),
    redis.llen(`${key}:active`),
    redis.zcard(`${key}:completed`),
    redis.zcard(`${key}:failed`),
    redis.zcard(`${key}:delayed`),
    redis.llen(`${key}:paused`),
    redis.zcard(`${key}:waiting-children`),
    redis.zcard(`${key}:prioritized`),
  ]);
  return Object.fromEntries(
    ['wait', 'active', 'completed', 'failed', 'delayed', 'paused', 'waiting-children', 'prioritized']
      .map((state, index) => [state, values[index]!]),
  );
}

describe('full NestJS application with PostgreSQL and Redis', () => {
  let app: INestApplication | undefined;
  let authorizationApp: INestApplication | undefined;
  let database: DataSource;
  let redisInspector: Redis | undefined;
  let queueCountsBeforeApplication: Record<string, Record<string, number>> = {};
  let users: Repository<UserEntity>;
  let userA: { id: string; email: string; password: string };
  let userB: { id: string; email: string; password: string };

  beforeAll(async () => {
    const parsedRedisUrl = new URL(redisUrl!);
    const testEnvironment: Record<(typeof environmentKeys)[number], string> = {
      NODE_ENV: 'test',
      DATABASE_URL: databaseUrl!,
      DATABASE_SSL: 'false',
      DATABASE_POOL_SIZE: '5',
      REDIS_HOST: parsedRedisUrl.hostname.replace(/^\[|\]$/g, ''),
      REDIS_PORT: parsedRedisUrl.port || '6379',
      REDIS_PASSWORD: decodeURIComponent(parsedRedisUrl.password),
      REDIS_TLS: parsedRedisUrl.protocol === 'rediss:' ? 'true' : 'false',
      JWT_ACCESS_SECRET: randomBytes(48).toString('base64url'),
      RATE_LIMIT_KEY_SECRET: randomBytes(48).toString('base64url'),
      LOG_LEVEL: 'silent',
      CORS_ORIGINS: '',
    };
    for (const key of environmentKeys) {
      previousEnvironment.set(key, process.env[key]);
      process.env[key] = testEnvironment[key];
    }

    redisInspector = new Redis({
      host: testEnvironment.REDIS_HOST,
      port: Number(testEnvironment.REDIS_PORT),
      ...(testEnvironment.REDIS_PASSWORD ? { password: testEnvironment.REDIS_PASSWORD } : {}),
      ...(testEnvironment.REDIS_TLS === 'true' ? { tls: {} } : {}),
      maxRetriesPerRequest: 1,
      enableReadyCheck: true,
    });
    await redisInspector.ping();
    queueCountsBeforeApplication = {};
    for (const prefix of queuePrefixes) {
      queueCountsBeforeApplication[prefix] = await readDomainEventQueueCounts(redisInspector, prefix);
    }

    const migrationDataSource = new DataSource({ ...createDataSourceOptions(databaseUrl!), logging: false });
    try {
      assertPassengerTestDataSourceConfiguration(migrationDataSource.options);
      await migrationDataSource.initialize();
      await assertPassengerTestDatabaseReady(migrationDataSource);
    } finally {
      if (migrationDataSource.isInitialized) await migrationDataSource.destroy();
    }

    const [{ AppModule }, { configureHttpApplication }] = await Promise.all([
      import('../src/app.module.js'),
      import('../src/core/configure-http.js'),
    ]);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useLogger(app.get(Logger));
    app.enableShutdownHooks();
    configureHttpApplication(app, app.get(ConfigService));
    await app.listen(0, '127.0.0.1');

    database = app.get(DataSource);
    users = database.getRepository(UserEntity);
    const hasher = app.get(PasswordHasherService);
    userA = {
      id: randomUUID(),
      email: `movy-a-${randomBytes(16).toString('hex')}@example.invalid`,
      password: randomBytes(24).toString('base64url'),
    };
    userB = {
      id: randomUUID(),
      email: `movy-b-${randomBytes(16).toString('hex')}@example.invalid`,
      password: randomBytes(24).toString('base64url'),
    };
    await users.insert([
      { id: userA.id, email: userA.email, passwordHash: await hasher.hash(userA.password), status: UserStatus.Active },
      { id: userB.id, email: userB.email, passwordHash: await hasher.hash(userB.password), status: UserStatus.Active },
    ]);
    const passengerRole = await database.query("SELECT id FROM roles WHERE code = 'passenger'") as Array<{ id: string }>;
    await database.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [userA.id, passengerRole[0]!.id]);

    const authorizationModule = await Test.createTestingModule({
      controllers: [AuthorizationIntegrationController],
      providers: [
        ...AUTHORIZATION_GUARD_PROVIDERS,
        ResourceAccessResolverRegistry,
        ResourceAuthorizationService,
        { provide: DataSource, useValue: database },
        { provide: JwtService, useValue: app.get(JwtService) },
      ],
    }).compile();
    authorizationApp = authorizationModule.createNestApplication();
    authorizationApp.setGlobalPrefix('api');
    authorizationApp.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    await authorizationApp.init();
  }, 60_000);

  afterAll(async () => {
    try {
      if (authorizationApp) await authorizationApp.close();
      if (app) await app.close();
      if (redisInspector) {
        const queueCountsAfterApplication: Record<string, Record<string, number>> = {};
        for (const prefix of queuePrefixes) {
          queueCountsAfterApplication[prefix] = await readDomainEventQueueCounts(redisInspector, prefix);
        }
        expect(queueCountsAfterApplication).toEqual(queueCountsBeforeApplication);
      }
    } finally {
      if (redisInspector && redisInspector.status !== 'end') await redisInspector.quit();
      for (const key of environmentKeys) {
        const value = previousEnvironment.get(key);
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('starts the API and reports live PostgreSQL and Redis dependencies', async () => {
    await request(app!.getHttpServer()).get('/api/v1/health/live').expect(200, { status: 'ok' });
    await request(app!.getHttpServer()).get('/api/v1/health/ready').expect(200, {
      status: 'ok',
      checks: { postgres: 'ok', redis: 'ok' },
    });
  });

  it('serves Swagger UI under its scoped content security policy', async () => {
    const response = await request(app!.getHttpServer()).get('/api/docs').redirects(1).expect(200);
    expect(response.text).toContain('swagger-ui-bundle.js');
    expect(response.headers['content-security-policy']).toContain("script-src 'self' 'unsafe-inline'");
  });

  it('authenticates real test users, isolates /me, rotates refresh tokens, and revokes sessions', async () => {
    const server = app!.getHttpServer();
    const pairA = (await request(server).post('/api/v1/auth/login')
      .send({ email: userA.email, password: userA.password }).expect(200)).body as {
        accessToken: string; refreshToken: string; tokenType: string;
      };
    const pairB = (await request(server).post('/api/v1/auth/login')
      .send({ email: userB.email, password: userB.password }).expect(200)).body as {
        accessToken: string; refreshToken: string;
      };
    expect(pairA.tokenType).toBe('Bearer');

    const profileA = await request(server).get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${pairA.accessToken}`).expect(200);
    expect(profileA.body).toEqual(expect.objectContaining({ id: userA.id, email: userA.email }));
    const profileB = await request(server).get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${pairB.accessToken}`).expect(200);
    expect(profileB.body).toEqual(expect.objectContaining({ id: userB.id, email: userB.email }));

    const denied = await request(authorizationApp!.getHttpServer())
      .get('/api/v1/test/authorization/users/manage')
      .set('Authorization', `Bearer ${pairA.accessToken}`);
    expect(denied.status).toBe(403);

    const adminRole = await database.query("SELECT id FROM roles WHERE code = 'platform_admin'") as Array<{ id: string }>;
    await database.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [userA.id, adminRole[0]!.id]);
    await request(authorizationApp!.getHttpServer()).get('/api/v1/test/authorization/users/manage')
      .set('Authorization', `Bearer ${pairA.accessToken}`)
      .expect(200, { actorId: userA.id });
    await request(authorizationApp!.getHttpServer()).get('/api/v1/test/authorization/users/manage')
      .set('Authorization', `Bearer ${pairB.accessToken}`).expect(403);

    const rotated = (await request(server).post('/api/v1/auth/refresh')
      .send({ refreshToken: pairA.refreshToken }).expect(200)).body as { accessToken: string; refreshToken: string };
    await request(server).post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${rotated.accessToken}`).expect(200);
    await request(server).get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${rotated.accessToken}`).expect(401);
    await request(server).post('/api/v1/auth/refresh')
      .send({ refreshToken: rotated.refreshToken }).expect(401);
  }, 90_000);

  it('enforces the login rate limit against the configured real Redis instance', async () => {
    const email = `movy-rate-limit-${randomBytes(16).toString('hex')}@example.invalid`;
    const server = app!.getHttpServer();

    for (let attempt = 0; attempt < 10; attempt += 1) {
      await request(server).post('/api/v1/auth/login')
        .send({ email, password: 'wrong-password-for-test' }).expect(401);
    }
    await request(server).post('/api/v1/auth/login')
      .send({ email, password: 'wrong-password-for-test' }).expect(429);
  }, 90_000);
});
