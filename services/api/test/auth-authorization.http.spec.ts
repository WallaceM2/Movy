import { Controller, Get, INestApplication, Req, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { jest } from '@jest/globals';
import request from 'supertest';
import type { Request } from 'express';
import { AUTHORIZATION_GUARD_PROVIDERS } from '../src/auth/authorization-guard.providers.js';
import {
  AuthenticatedRoute,
  PublicRoute,
  RequirePermissions,
  RequireResourceAccess,
} from '../src/auth/route-access-policy.decorator.js';
import { ResourceAccessResolverRegistry } from '../src/auth/resource-access-resolver.registry.js';
import { ResourceAuthorizationService } from '../src/auth/resource-authorization.service.js';
import type {
  ResourceAccessResolver,
  ResourceAuthorizationSnapshot,
} from '../src/auth/resource-authorization.types.js';

@Controller({ path: 'policy-test', version: '1' })
class PolicyTestController {
  @Get('missing')
  missingPolicy() {
    return { access: 'must-not-run' };
  }

  @Get('public')
  @PublicRoute()
  publicRoute() {
    return { access: 'public' };
  }

  @Get('authenticated')
  @AuthenticatedRoute()
  authenticated(@Req() requestContext: Request) {
    return { actor: requestContext.user?.userId, access: 'authenticated' };
  }

  @Get('conflict')
  @PublicRoute()
  @AuthenticatedRoute()
  conflictingPolicy() {
    return { access: 'must-not-run' };
  }

  @Get('permission')
  @RequirePermissions('audit:read')
  permission(@Req() requestContext: Request) {
    return { actor: requestContext.user?.userId, access: 'granted' };
  }

  @Get('resource/:id')
  @RequireResourceAccess({
    resourceType: 'record',
    idParam: 'id',
    permission: 'record:read',
    relationships: ['owner', 'linked', 'scope'],
  })
  resource(@Req() requestContext: Request) {
    return { actor: requestContext.authorizationContext?.userId, access: 'resource-authorized' };
  }

  @Get('unknown-resource/:id')
  @RequireResourceAccess({
    resourceType: 'unregistered',
    idParam: 'id',
    permission: 'record:read',
    relationships: ['owner'],
  })
  unknownResourceResolver() {
    return { access: 'must-not-run' };
  }
}

class InMemoryRecordResolver implements ResourceAccessResolver {
  readonly resourceType = 'record';
  private readonly snapshots = new Map<string, ResourceAuthorizationSnapshot>([
    ['owned', {
      resourceType: 'record', resourceId: 'owned', ownerUserIds: ['user-test-id'],
      linkedUserIds: [], resourceScopeKeys: [], actorScopeKeys: [],
    }],
    ['linked', {
      resourceType: 'record', resourceId: 'linked', ownerUserIds: ['another-user'],
      linkedUserIds: ['user-test-id'], resourceScopeKeys: [], actorScopeKeys: [],
    }],
    ['other-users-record', {
      resourceType: 'record', resourceId: 'other-users-record', ownerUserIds: ['another-user'],
      linkedUserIds: [], resourceScopeKeys: [], actorScopeKeys: [],
    }],
    ['admin-without-scope', {
      resourceType: 'record', resourceId: 'admin-without-scope', ownerUserIds: [],
      linkedUserIds: [], resourceScopeKeys: ['caruaru'], actorScopeKeys: [],
    }],
    ['admin-in-scope', {
      resourceType: 'record', resourceId: 'admin-in-scope', ownerUserIds: [],
      linkedUserIds: [], resourceScopeKeys: ['caruaru'], actorScopeKeys: ['caruaru'],
    }],
  ]);

  async resolve(resourceId: string): Promise<ResourceAuthorizationSnapshot | null> {
    return this.snapshots.get(resourceId) ?? null;
  }
}

describe('fail-closed route and resource authorization (HTTP integration)', () => {
  let app: INestApplication;
  let grantedAccess: Array<{ role_code: string; permission_code: string }> = [];
  const resolverRegistry = new ResourceAccessResolverRegistry();
  resolverRegistry.register(new InMemoryRecordResolver());

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PolicyTestController],
      providers: [
        ...AUTHORIZATION_GUARD_PROVIDERS,
        ResourceAuthorizationService,
        { provide: ResourceAccessResolverRegistry, useValue: resolverRegistry },
        {
          provide: JwtService,
          useValue: {
            verifyAsync: jest.fn(async (token: string) => {
              if (token === 'invalid') throw new Error('bad token');
              return { sub: 'user-test-id', sid: 'session-test-id' };
            }),
          },
        },
        {
          provide: DataSource,
          useValue: {
            query: jest.fn((sql: string) => sql.includes('auth_sessions')
              ? Promise.resolve([{ active: true }])
              : Promise.resolve(grantedAccess)),
          },
        },
      ],
    }).compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    await app.init();
  });

  afterAll(async () => app.close());

  beforeEach(() => {
    grantedAccess = [];
  });

  const authenticated = (path: string) => request(app.getHttpServer()).get(path)
    .set('Authorization', 'Bearer valid');

  it('denies a route with no explicit policy before authentication can allow it', async () => {
    await request(app.getHttpServer()).get('/api/v1/policy-test/missing').expect(403);
  });

  it('allows a route only when it is explicitly marked public', async () => {
    await request(app.getHttpServer()).get('/api/v1/policy-test/public')
      .expect(200, { access: 'public' });
  });

  it('requires a valid active identity on an explicitly authenticated route', async () => {
    await request(app.getHttpServer()).get('/api/v1/policy-test/authenticated').expect(401);
    await request(app.getHttpServer()).get('/api/v1/policy-test/authenticated')
      .set('Authorization', 'Bearer invalid').expect(401);
    await authenticated('/api/v1/policy-test/authenticated')
      .expect(200, { actor: 'user-test-id', access: 'authenticated' });
  });

  it('denies stacked conflicting policies instead of applying the last decorator', async () => {
    await request(app.getHttpServer()).get('/api/v1/policy-test/conflict').expect(403);
  });

  it('denies missing or incorrect permission and allows a granted permission', async () => {
    await authenticated('/api/v1/policy-test/permission').expect(403);

    grantedAccess = [{ role_code: 'passenger', permission_code: 'reports:read' }];
    await authenticated('/api/v1/policy-test/permission').expect(403);

    grantedAccess = [{ role_code: 'operator', permission_code: 'audit:read' }];
    await authenticated('/api/v1/policy-test/permission')
      .expect(200, { actor: 'user-test-id', access: 'granted' });
  });

  it('requires both permission and an owner or legitimate linked-user relationship', async () => {
    await request(app.getHttpServer()).get('/api/v1/policy-test/resource/owned').expect(401);

    grantedAccess = [{ role_code: 'passenger', permission_code: 'record:read' }];
    await authenticated('/api/v1/policy-test/resource/owned')
      .expect(200, { actor: 'user-test-id', access: 'resource-authorized' });
    await authenticated('/api/v1/policy-test/resource/linked')
      .expect(200, { actor: 'user-test-id', access: 'resource-authorized' });
  });

  it('does not grant access merely because the caller knows another user’s resource ID', async () => {
    grantedAccess = [{ role_code: 'passenger', permission_code: 'record:read' }];
    await authenticated('/api/v1/policy-test/resource/other-users-record').expect(404);
  });

  it('does not let an administrator role replace a permission or resource scope', async () => {
    grantedAccess = [{ role_code: 'platform_admin', permission_code: 'record:read' }];
    await authenticated('/api/v1/policy-test/resource/admin-without-scope').expect(404);
    await authenticated('/api/v1/policy-test/resource/admin-in-scope')
      .expect(200, { actor: 'user-test-id', access: 'resource-authorized' });
  });

  it('fails closed when a resource type has no registered server-side resolver', async () => {
    grantedAccess = [{ role_code: 'operator', permission_code: 'record:read' }];
    await authenticated('/api/v1/policy-test/unknown-resource/owned').expect(403);
  });

  it('returns the same not-found response for an unknown resource ID', async () => {
    grantedAccess = [{ role_code: 'passenger', permission_code: 'record:read' }];
    await authenticated('/api/v1/policy-test/resource/unknown').expect(404);
  });
});
