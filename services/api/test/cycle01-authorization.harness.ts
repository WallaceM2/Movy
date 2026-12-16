import { randomBytes, randomUUID } from 'node:crypto';
import { Controller, Get, type INestApplication, Req, VersioningType } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { jest, beforeAll, afterAll, describe, it } from '@jest/globals';
import type { Request } from 'express';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { AUTHORIZATION_GUARD_PROVIDERS } from '../src/auth/authorization-guard.providers.js';
import { RequirePermissions, RequireResourceAccess } from '../src/auth/route-access-policy.decorator.js';
import { ResourceAccessResolverRegistry } from '../src/auth/resource-access-resolver.registry.js';
import { ResourceAuthorizationService } from '../src/auth/resource-authorization.service.js';
import type { ResourceAccessResolver, ResourceAuthorizationSnapshot } from '../src/auth/resource-authorization.types.js';
import {
  assertCycle01DatabaseReady,
  createCycle01DataSourceOptions,
} from '../src/database/migrations/cycle01-authorization-safety.js';
import { assertCycle01DockerTarget } from '../src/database/migrations/cycle01-docker-target.js';
import {
  cleanupTrackedSyntheticUsers,
  insertTrackedSyntheticUser,
  type Cycle01FixtureQuery,
} from './cycle01-authorization-fixtures.js';
import {
  closeCycle01Resources,
  initializeCycle01DataSource,
} from './cycle01-authorization-lifecycle.js';

const TEST_ISSUER = 'movy-cycle01-authorization-harness';
const TEST_AUDIENCE = 'movy-cycle01-local-test';
const TEST_TIMEOUT_MS = 15_000;
const HTTP_RESPONSE_TIMEOUT_MS = 2_000;
const HTTP_DEADLINE_TIMEOUT_MS = 3_000;

interface ActorFixture {
  userId: string;
  sessionId: string;
  roleCode: string;
  profileId?: string;
}

interface RoleRow {
  id: string;
  code: string;
}

interface PermissionRow {
  role_code: string;
  permission_code: string;
}

class UserProfileResolver implements ResourceAccessResolver {
  readonly resourceType = 'cycle01-user-profile';

  constructor(private readonly dataSource: DataSource) {}

  async resolve(resourceId: string, _actorUserId: string): Promise<ResourceAuthorizationSnapshot | null> {
    const rows = await this.dataSource.query(
      'SELECT id::text AS id, user_id::text AS user_id FROM public.user_profiles WHERE id = $1::uuid LIMIT 1',
      [resourceId],
    ) as Array<{ id: string; user_id: string }>;
    const profile = rows[0];
    if (!profile) return null;
    return {
      resourceType: this.resourceType,
      resourceId: profile.id,
      ownerUserIds: [profile.user_id],
      linkedUserIds: [],
      resourceScopeKeys: [],
      actorScopeKeys: [],
    };
  }
}

function apiGet(app: INestApplication, path: string) {
  return request(app.getHttpServer())
    .get(path)
    .timeout({ response: HTTP_RESPONSE_TIMEOUT_MS, deadline: HTTP_DEADLINE_TIMEOUT_MS });
}

@Controller({ path: 'cycle01-authorization', version: '1' })
class Cycle01AuthorizationController {
  @Get('manage')
  @RequirePermissions('users:manage')
  manage(@Req() requestContext: Request) {
    return { allowed: true, userId: requestContext.user?.userId };
  }

  @Get('profiles/:profileId')
  @RequireResourceAccess({
    resourceType: 'cycle01-user-profile',
    idParam: 'profileId',
    permission: 'profile:read:self',
    relationships: ['owner'],
  })
  readOwnProfile(@Req() requestContext: Request) {
    return { allowed: true, userId: requestContext.authorizationContext?.userId };
  }
}

describe('Cycle 01 real-guard HTTP harness', () => {
  jest.setTimeout(TEST_TIMEOUT_MS);

  let dataSource: DataSource | undefined;
  let app: INestApplication | undefined;
  let dataSourceInitializationAttempted = false;
  let partialDriverDisconnectAttempted = false;
  let jwt: JwtService;
  let alternateJwt: JwtService;
  let owner: ActorFixture;
  let otherPassenger: ActorFixture;
  let administrator: ActorFixture;
  let revokedSessionId: string;
  let profileId: string;
  const insertedUserIds: string[] = [];

  beforeAll(async () => {
    if (process.env.MOVY_CYCLE01_RUN_HTTP !== '1') {
      throw new Error('Run this HTTP harness only with test:authorization:cycle01.');
    }

    await assertCycle01DockerTarget(process.env);
    const options = createCycle01DataSourceOptions(process.env);
    dataSource = new DataSource(options);
    dataSourceInitializationAttempted = true;
    await initializeCycle01DataSource(dataSource, () => {
      partialDriverDisconnectAttempted = true;
    });
    await assertCycle01DatabaseReady(dataSource, process.env);

    const roleRows = await dataSource.query(
      'SELECT id::text AS id, code FROM public.roles WHERE active = true AND code = ANY($1::varchar[])',
      [['platform_admin', 'passenger']],
    ) as RoleRow[];
    const roleIds = new Map(roleRows.map((role) => [role.code, role.id]));
    if (!roleIds.has('platform_admin') || !roleIds.has('passenger')) {
      throw new Error('Cycle 01 fixture roles are missing from the isolated database.');
    }

    const permissionRows = await dataSource.query(
      'SELECT r.code AS role_code, p.code AS permission_code FROM public.roles AS r INNER JOIN public.role_permissions AS rp ON rp.role_id = r.id INNER JOIN public.permissions AS p ON p.id = rp.permission_id WHERE r.active = true AND r.code = ANY($1::varchar[]) AND p.code = ANY($2::varchar[])',
      [['platform_admin', 'passenger'], ['users:manage', 'profile:read:self']],
    ) as PermissionRow[];
    const grants = new Set(permissionRows.map((row) => row.role_code + ':' + row.permission_code));
    if (!grants.has('platform_admin:users:manage') || !grants.has('passenger:profile:read:self')) {
      throw new Error('Cycle 01 fixture permissions are missing from the isolated database.');
    }

    const fixtureQuery: Cycle01FixtureQuery = (sql, parameters) => dataSource!.query(sql, parameters);
    const createActor = async (roleCode: string, withProfile = false): Promise<ActorFixture> => {
      const userId = randomUUID();
      const sessionId = randomUUID();
      const actor: ActorFixture = { userId, sessionId, roleCode };

      await insertTrackedSyntheticUser(fixtureQuery, insertedUserIds, {
        id: userId,
        email: randomUUID() + '@example.invalid',
        passwordHash: 'cycle01-test-only-unusable-password-hash',
      });
      await dataSource!.query(
        'INSERT INTO public.auth_sessions (id, user_id, family_id, expires_at, revoked_at) VALUES ($1::uuid, $2::uuid, $3::uuid, now() + interval \'15 minutes\', NULL)',
        [sessionId, userId, randomUUID()],
      );
      await dataSource!.query(
        'INSERT INTO public.user_roles (user_id, role_id) VALUES ($1::uuid, $2::uuid)',
        [userId, roleIds.get(roleCode)],
      );

      if (withProfile) {
        actor.profileId = randomUUID();
        await dataSource!.query(
          'INSERT INTO public.user_profiles (id, user_id, profile_kind) VALUES ($1::uuid, $2::uuid, \'passenger\')',
          [actor.profileId, userId],
        );
      }
      return actor;
    };

    administrator = await createActor('platform_admin');
    owner = await createActor('passenger', true);
    otherPassenger = await createActor('passenger');
    profileId = owner.profileId!;

    revokedSessionId = randomUUID();
    await dataSource.query(
      'INSERT INTO public.auth_sessions (id, user_id, family_id, expires_at, revoked_at) VALUES ($1::uuid, $2::uuid, $3::uuid, now() + interval \'15 minutes\', now())',
      [revokedSessionId, otherPassenger.userId, randomUUID()],
    );

    const signingSecret = randomBytes(32).toString('base64url');
    const jwtOptions = {
      secret: signingSecret,
      signOptions: {
        algorithm: 'HS256' as const,
        issuer: TEST_ISSUER,
        audience: TEST_AUDIENCE,
        expiresIn: 300,
      },
      verifyOptions: {
        algorithms: ['HS256'] as ['HS256'],
        issuer: TEST_ISSUER,
        audience: TEST_AUDIENCE,
      },
    };
    jwt = new JwtService(jwtOptions);
    alternateJwt = new JwtService({ ...jwtOptions, secret: randomBytes(32).toString('base64url') });

    const testingModule = await Test.createTestingModule({
      controllers: [Cycle01AuthorizationController],
      providers: [
        ...AUTHORIZATION_GUARD_PROVIDERS,
        ResourceAccessResolverRegistry,
        ResourceAuthorizationService,
        { provide: DataSource, useValue: dataSource },
        { provide: JwtService, useValue: jwt },
      ],
    }).compile();

    app = testingModule.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.get(ResourceAccessResolverRegistry).register(new UserProfileResolver(dataSource));
    await app.init();
  });

  afterAll(async () => {
    const cleanupFixtures = dataSource?.isInitialized
      ? async () => {
        const fixtureQuery: Cycle01FixtureQuery = (sql, parameters) => dataSource!.query(sql, parameters);
        await cleanupTrackedSyntheticUsers(fixtureQuery, insertedUserIds);
      }
      : undefined;

    await closeCycle01Resources({
      cleanupFixtures,
      app,
      dataSource,
      initializationAttempted: dataSourceInitializationAttempted,
      partialDisconnectAttempted: partialDriverDisconnectAttempted,
    });
  });

  const bearer = async (actor: ActorFixture, sessionId = actor.sessionId, signer = jwt): Promise<string> =>
    signer.signAsync({ sub: actor.userId, sid: sessionId });

  it('accepts a genuine JWT signature only with an active session and required permission', async () => {
    const token = await bearer(administrator);
    await apiGet(app!, '/api/v1/cycle01-authorization/manage')
      .set('Authorization', 'Bearer ' + token)
      .expect(200, { allowed: true, userId: administrator.userId });
  });

  it('rejects missing, invalid-signature, and revoked-session tokens', async () => {
    await apiGet(app!, '/api/v1/cycle01-authorization/manage').expect(401);

    const invalidSignature = await bearer(administrator, administrator.sessionId, alternateJwt);
    await apiGet(app!, '/api/v1/cycle01-authorization/manage')
      .set('Authorization', 'Bearer ' + invalidSignature)
      .expect(401);

    const revoked = await bearer(otherPassenger, revokedSessionId);
    await apiGet(app!, '/api/v1/cycle01-authorization/manage')
      .set('Authorization', 'Bearer ' + revoked)
      .expect(401);
  });

  it('denies a valid active passenger session without the administrator permission', async () => {
    const token = await bearer(owner);
    await apiGet(app!, '/api/v1/cycle01-authorization/manage')
      .set('Authorization', 'Bearer ' + token)
      .expect(403);
  });

  it('allows the profile owner and hides the same resource from another passenger', async () => {
    const ownerToken = await bearer(owner);
    await apiGet(app!, '/api/v1/cycle01-authorization/profiles/' + profileId)
      .set('Authorization', 'Bearer ' + ownerToken)
      .expect(200, { allowed: true, userId: owner.userId });

    const otherToken = await bearer(otherPassenger);
    await apiGet(app!, '/api/v1/cycle01-authorization/profiles/' + profileId)
      .set('Authorization', 'Bearer ' + otherToken)
      .expect(404);
    await apiGet(app!, '/api/v1/cycle01-authorization/profiles/' + randomUUID())
      .set('Authorization', 'Bearer ' + ownerToken)
      .expect(404);
  });
});
