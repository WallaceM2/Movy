import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { jest } from '@jest/globals';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { DRIVER_PROFILE_PERMISSIONS } from '../src/drivers/driver-profile-access.decorator.js';
import { DriverAccessGuard } from '../src/drivers/driver-access.guard.js';
import { DriverVehicleResourceAccessGuard } from '../src/drivers/vehicles/driver-vehicle-resource-access.guard.js';
import { DriverVehicleResourceResolverRegistry } from '../src/drivers/vehicles/driver-vehicle-resource-resolver.registry.js';
import { DriverVehiclesController } from '../src/drivers/vehicles/driver-vehicles.controller.js';
import { DriverVehiclesService } from '../src/drivers/vehicles/driver-vehicles.service.js';
import type { DriverVehicleView } from '../src/drivers/vehicles/driver-vehicle.types.js';

interface TestAccount {
  userId: string;
  roles: readonly string[];
  permissions: readonly string[];
}

class DriverVehiclesTestAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly accounts: Map<string, TestAccount>,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<readonly string[]>(DRIVER_PROFILE_PERMISSIONS, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required?.length) throw new ForbiddenException('Driver access policy is not configured.');

    const request = context.switchToHttp().getRequest<Request>();
    const authorization = request.header('authorization');
    const token = authorization?.match(/^Bearer ([A-Za-z0-9._~-]+)$/)?.[1];
    if (!token) throw new UnauthorizedException('A valid access token is required.');
    const account = this.accounts.get(token);
    if (!account) throw new UnauthorizedException('A valid access token is required.');
    if (account.roles.length !== 1 || account.roles[0] !== 'driver') {
      throw new ForbiddenException('An active Driver account is required.');
    }
    if (!required.every((permission) => account.permissions.includes(permission))) {
      throw new ForbiddenException('Required permission is missing.');
    }

    request.user = { userId: account.userId, sessionId: `session-${token}` };
    return true;
  }
}

const vehicle: DriverVehicleView = {
  id: '11111111-1111-4111-8111-111111111111',
  category: 'car',
  make: 'Fabricante',
  model: 'Modelo',
  version: 'Versão',
  manufactureYear: 2020,
  modelYear: 2021,
  color: 'Azul',
  plate: 'ABC-1234',
  carSpecs: { doorCount: 4, seatCount: 5, airConditioning: true },
  motorcycleSpecs: null,
  status: 'draft',
  createdAt: new Date('2026-11-29T12:00:00.000Z'),
  updatedAt: new Date('2026-11-29T12:00:00.000Z'),
  removedAt: null,
};

describe('Driver vehicles HTTP authorization and validation', () => {
  let app: INestApplication;
  const accounts = new Map<string, TestAccount>();
  const ownership = new Map<string, string>();
  const service = {
    listOwnVehicles: jest.fn(async (userId: string | undefined, options: object) => ({ items: [], ...options, hasMore: false, userId })),
    createOwnVehicle: jest.fn(async (userId: string | undefined) => ({ vehicle, replayed: false, userId })),
    getOwnVehicle: jest.fn(async () => vehicle),
    updateOwnVehicle: jest.fn(async () => vehicle),
    removeOwnVehicle: jest.fn(async () => ({ ...vehicle, status: 'removed' as const, removedAt: new Date() })),
  };

  beforeAll(async () => {
    const reflector = new Reflector();
    const registry = {
      get: (resourceType: string) => resourceType === 'driver_vehicle'
        ? { resolve: async (resourceId: string) => {
          const ownerUserId = ownership.get(resourceId);
          return ownerUserId
            ? { resourceType: 'driver_vehicle' as const, resourceId, ownerUserId }
            : null;
        } }
        : undefined,
    };
    const moduleBuilder = Test.createTestingModule({
      controllers: [DriverVehiclesController],
      providers: [
        { provide: DriverVehiclesService, useValue: service },
      ],
    }).overrideGuard(DriverAccessGuard)
      .useValue(new DriverVehiclesTestAccessGuard(reflector, accounts))
      .overrideGuard(DriverVehicleResourceAccessGuard)
      .useValue(new DriverVehicleResourceAccessGuard(reflector, registry as unknown as DriverVehicleResourceResolverRegistry));
    const module = await moduleBuilder.compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.use((request: Request, _response: Response, next: NextFunction) => {
      (request as Request & { requestId: string }).requestId = 'driver-vehicle-http-test';
      next();
    });
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });

  beforeEach(() => {
    accounts.clear();
    accounts.set('driver-a', {
      userId: 'driver-user-a',
      roles: ['driver'],
      permissions: [
        'driver:vehicles:read:self',
        'driver:vehicles:create:self',
        'driver:vehicles:update:self',
        'driver:vehicles:remove:self',
      ],
    });
    accounts.set('driver-b', {
      userId: 'driver-user-b',
      roles: ['driver'],
      permissions: [
        'driver:vehicles:read:self',
        'driver:vehicles:create:self',
        'driver:vehicles:update:self',
        'driver:vehicles:remove:self',
      ],
    });
    accounts.set('passenger', {
      userId: 'passenger-user',
      roles: ['passenger'],
      permissions: ['driver:vehicles:read:self'],
    });
    ownership.clear();
    ownership.set(vehicle.id, 'driver-user-a');
    jest.clearAllMocks();
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('requires an authenticated Driver role and the permission declared by each route', async () => {
    await request(app.getHttpServer()).get('/api/v1/drivers/me/vehicles').expect(401);
    await request(app.getHttpServer()).get('/api/v1/drivers/me/vehicles')
      .set('Authorization', 'Bearer passenger').expect(403);

    accounts.set('driver-no-read', { userId: 'driver-user-c', roles: ['driver'], permissions: [] });
    await request(app.getHttpServer()).get('/api/v1/drivers/me/vehicles')
      .set('Authorization', 'Bearer driver-no-read').expect(403);
    expect(service.listOwnVehicles).not.toHaveBeenCalled();
  });

  it('derives ownership from the authenticated session for create and list', async () => {
    await request(app.getHttpServer()).get('/api/v1/drivers/me/vehicles?limit=7&offset=2')
      .set('Authorization', 'Bearer driver-a').expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ items: [], limit: 7, offset: 2, hasMore: false }));
    expect(service.listOwnVehicles).toHaveBeenCalledWith('driver-user-a', expect.objectContaining({ limit: 7, offset: 2 }));

    await request(app.getHttpServer()).post('/api/v1/drivers/me/vehicles')
      .set('Authorization', 'Bearer driver-b')
      .set('Idempotency-Key', '00000000-0000-4000-8000-000000000001')
      .send({ category: 'car', make: 'A', model: 'B', version: 'C', manufactureYear: 2020, modelYear: 2021, color: 'Azul', plate: 'abc-1234' })
      .expect(201);
    expect(service.createOwnVehicle).toHaveBeenCalledWith(
      'driver-user-b',
      expect.objectContaining({ category: 'car' }),
      '00000000-0000-4000-8000-000000000001',
      expect.any(String),
    );
  });

  it('hides another Driver vehicle and fails closed when its resolver is absent', async () => {
    await request(app.getHttpServer()).get(`/api/v1/drivers/me/vehicles/${vehicle.id}`)
      .set('Authorization', 'Bearer driver-b').expect(404);
    await request(app.getHttpServer()).patch(`/api/v1/drivers/me/vehicles/${vehicle.id}`)
      .set('Authorization', 'Bearer driver-b').send({ color: 'Tentativa' }).expect(404);
    await request(app.getHttpServer()).delete(`/api/v1/drivers/me/vehicles/${vehicle.id}`)
      .set('Authorization', 'Bearer driver-b').expect(404);
    ownership.delete(vehicle.id);
    await request(app.getHttpServer()).get(`/api/v1/drivers/me/vehicles/${vehicle.id}`)
      .set('Authorization', 'Bearer driver-a').expect(404);
    expect(service.getOwnVehicle).not.toHaveBeenCalled();
    expect(service.updateOwnVehicle).not.toHaveBeenCalled();
    expect(service.removeOwnVehicle).not.toHaveBeenCalled();
  });

  it('rejects unsupported DTO fields and mismatched category-specific vehicle fields', async () => {
    await request(app.getHttpServer()).post('/api/v1/drivers/me/vehicles')
      .set('Authorization', 'Bearer driver-a')
      .set('Idempotency-Key', '00000000-0000-4000-8000-000000000002')
      .send({ category: 'car', make: 'A', model: 'B', version: 'C', manufactureYear: 2020, modelYear: 2021, color: 'Azul', plate: 'abc-1234', ownerId: 'driver-user-b' })
      .expect(400);
    await request(app.getHttpServer()).post('/api/v1/drivers/me/vehicles')
      .set('Authorization', 'Bearer driver-a')
      .set('Idempotency-Key', '00000000-0000-4000-8000-000000000003')
      .send({ category: 'car', make: 'A', model: 'B', version: 'C', manufactureYear: 2020, modelYear: 2021, color: 'Azul', plate: 'abc-1234', motorcycleSpecs: { displacementCc: 160 } })
      .expect(400);
    expect(service.createOwnVehicle).not.toHaveBeenCalled();
  });

  it('requires resource metadata and returns only the service response for owned vehicle operations', async () => {
    await request(app.getHttpServer()).get(`/api/v1/drivers/me/vehicles/${vehicle.id}`)
      .set('Authorization', 'Bearer driver-a').expect(200);
    await request(app.getHttpServer()).patch(`/api/v1/drivers/me/vehicles/${vehicle.id}`)
      .set('Authorization', 'Bearer driver-a')
      .send({ plate: 'xyz-9876' })
      .expect(200);
    await request(app.getHttpServer()).delete(`/api/v1/drivers/me/vehicles/${vehicle.id}`)
      .set('Authorization', 'Bearer driver-a').expect(200)
      .expect(({ body }) => expect(body.status).toBe('removed'));
    expect(service.getOwnVehicle).toHaveBeenCalledWith('driver-user-a', vehicle.id);
    expect(service.updateOwnVehicle).toHaveBeenCalledWith('driver-user-a', vehicle.id, expect.anything(), expect.any(String));
    expect(service.removeOwnVehicle).toHaveBeenCalledWith('driver-user-a', vehicle.id, expect.any(String));
  });
});
