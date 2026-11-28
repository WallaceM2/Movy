import { CanActivate, ExecutionContext, ForbiddenException, INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { jest } from '@jest/globals';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard.js';
import { PermissionsGuard } from '../src/auth/permissions.guard.js';
import { DRIVER_PROFILE_PERMISSIONS } from '../src/drivers/driver-profile-access.decorator.js';
import { DriverAccessGuard } from '../src/drivers/driver-access.guard.js';
import { DriverController } from '../src/drivers/driver.controller.js';
import { DriverRoleGuard } from '../src/drivers/driver-role.guard.js';
import { DriverService } from '../src/drivers/driver.service.js';

interface SyntheticAccount {
  roles: readonly string[];
  permissions: readonly string[];
}

class DriverPolicyTestGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const permissions = this.reflector.getAllAndOverride<readonly string[]>(DRIVER_PROFILE_PERMISSIONS, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!permissions?.length) throw new ForbiddenException('Route access policy is not configured');
    Object.assign(context.switchToHttp().getRequest<Request>(), {
      routeAccessPolicy: { kind: 'permissions', permissions: [...permissions] },
    });
    return true;
  }
}

describe('DriverController HTTP authorization and validation', () => {
  let app: INestApplication;
  let accounts: Map<string, SyntheticAccount>;
  const driverService = {
    getOwnProfile: jest.fn(async (userId: string | undefined) => ({
      id: `profile-${userId}`,
      displayName: `Profile for ${userId}`,
      createdAt: new Date('2026-11-28T10:00:00.000Z'),
    })),
    initializeOwnProfile: jest.fn(async (userId: string | undefined, displayName: string) => ({
      id: `profile-${userId}`,
      displayName,
      createdAt: new Date('2026-11-28T10:00:00.000Z'),
    })),
    updateOwnProfile: jest.fn(async (userId: string | undefined, displayName: string) => ({
      id: `profile-${userId}`,
      displayName,
      createdAt: new Date('2026-11-28T10:00:00.000Z'),
    })),
  };

  const dataSourceQuery = jest.fn(async (sql: string, parameters: unknown[] = []): Promise<unknown[]> => {
    if (sql.includes('auth_sessions')) return [{ active: true }];
    const userId = String(parameters[0] ?? '');
    const account = accounts.get(userId);
    if (sql.includes('has_driver_role')) {
      return [{
        has_driver_role: account?.roles.includes('driver') ?? false,
        has_passenger_role: account?.roles.includes('passenger') ?? false,
      }];
    }
    const requested = parameters[1];
    const requestedPermissions = Array.isArray(requested) ? requested : [];
    return (account?.permissions ?? [])
      .filter((permission) => requestedPermissions.includes(permission))
      .flatMap((permission) => (account?.roles ?? []).map((role) => ({
        code: permission,
        permission_code: permission,
        role_code: role,
      })));
  });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [DriverController],
      providers: [
        DriverAccessGuard,
        JwtAuthGuard,
        PermissionsGuard,
        DriverRoleGuard,
        { provide: DriverService, useValue: driverService },
        {
          provide: JwtService,
          useValue: {
            verifyAsync: jest.fn(async (token: string) => {
              const tokenClaims: Record<string, { sub: string; sid: string }> = {
                'driver-a': { sub: 'driver-user-a', sid: 'session-driver-a' },
                'driver-b': { sub: 'driver-user-b', sid: 'session-driver-b' },
                passenger: { sub: 'passenger-user', sid: 'session-passenger' },
                dual: { sub: 'dual-user', sid: 'session-dual' },
                'driver-no-permission': { sub: 'driver-no-permission-user', sid: 'session-no-permission' },
              };
              const claims = tokenClaims[token];
              if (!claims) throw new Error('invalid synthetic token');
              return claims;
            }),
          },
        },
        { provide: DataSource, useValue: { query: dataSourceQuery } },
      ],
    }).compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.use((requestContext: Request, _response: Response, next: NextFunction) => {
      (requestContext as Request & { requestId: string }).requestId = '00000000-0000-4000-8000-000000000003';
      next();
    });
    app.useGlobalGuards(new DriverPolicyTestGuard(new Reflector()));
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });

  beforeEach(() => {
    accounts = new Map([
      ['driver-user-a', { roles: ['driver'], permissions: ['profile:read:self', 'profile:update:self'] }],
      ['driver-user-b', { roles: ['driver'], permissions: ['profile:read:self', 'profile:update:self'] }],
      ['passenger-user', { roles: ['passenger'], permissions: ['profile:read:self', 'profile:update:self'] }],
      ['dual-user', { roles: ['driver', 'passenger'], permissions: ['profile:read:self', 'profile:update:self'] }],
      ['driver-no-permission-user', { roles: ['driver'], permissions: [] }],
    ]);
  });

  afterAll(async () => app.close());

  it('rejects anonymous and invalid-token requests before reaching the service', async () => {
    await request(app.getHttpServer()).get('/api/v1/drivers/me').expect(401);
    await request(app.getHttpServer()).get('/api/v1/drivers/me')
      .set('Authorization', 'Bearer invalid').expect(401);
    expect(driverService.getOwnProfile).not.toHaveBeenCalled();
  });

  it('requires both the explicit permission and the Driver role, rejecting Passenger and dual-role accounts', async () => {
    await request(app.getHttpServer()).get('/api/v1/drivers/me')
      .set('Authorization', 'Bearer passenger').expect(403);
    await request(app.getHttpServer()).get('/api/v1/drivers/me')
      .set('Authorization', 'Bearer dual').expect(403);
    accounts.set('driver-no-permission-user', { roles: ['driver'], permissions: [] });
    await request(app.getHttpServer()).get('/api/v1/drivers/me')
      .set('Authorization', 'Bearer driver-no-permission').expect(403);
    expect(driverService.getOwnProfile).not.toHaveBeenCalled();
  });

  it('binds profile reads and updates to the authenticated identity, ignoring client-selected owners', async () => {
    await request(app.getHttpServer()).get('/api/v1/drivers/me?userId=driver-user-b')
      .set('Authorization', 'Bearer driver-a')
      .expect(200)
      .expect((response) => expect(response.body).toMatchObject({ id: 'profile-driver-user-a' }));
    expect(driverService.getOwnProfile).toHaveBeenCalledWith('driver-user-a');

    await request(app.getHttpServer()).patch('/api/v1/drivers/me')
      .set('Authorization', 'Bearer driver-a')
      .send({ displayName: 'Updated Driver' })
      .expect(200);
    expect(driverService.updateOwnProfile).toHaveBeenCalledWith(
      'driver-user-a',
      'Updated Driver',
      '00000000-0000-4000-8000-000000000003',
    );
  });

  it('rejects owner identifiers, unsupported fields, and invalid profile names', async () => {
    await request(app.getHttpServer()).post('/api/v1/drivers/me')
      .set('Authorization', 'Bearer driver-a')
      .send({ displayName: 'Driver', userId: 'driver-user-b' })
      .expect(400);
    await request(app.getHttpServer()).post('/api/v1/drivers/me')
      .set('Authorization', 'Bearer driver-a')
      .send({ displayName: 'Driver', licenseNumber: 'not-in-this-cycle' })
      .expect(400);
    await request(app.getHttpServer()).patch('/api/v1/drivers/me')
      .set('Authorization', 'Bearer driver-a')
      .send({ displayName: '   ' })
      .expect(400);
    expect(driverService.initializeOwnProfile).not.toHaveBeenCalled();
    expect(driverService.updateOwnProfile).not.toHaveBeenCalled();
  });

  it('creates an allow-listed profile for the authenticated Driver account', async () => {
    await request(app.getHttpServer()).post('/api/v1/drivers/me')
      .set('Authorization', 'Bearer driver-a')
      .send({ displayName: '  Driver A  ' })
      .expect(201)
      .expect((response) => expect(response.body).toMatchObject({
        id: 'profile-driver-user-a',
        displayName: 'Driver A',
      }));
    expect(driverService.initializeOwnProfile).toHaveBeenCalledWith(
      'driver-user-a',
      'Driver A',
      '00000000-0000-4000-8000-000000000003',
    );
  });
});
