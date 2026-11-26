import { Controller, Get, INestApplication, Req, UseGuards, VersioningType } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { jest } from '@jest/globals';
import request from 'supertest';
import type { Request } from 'express';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard.js';
import { RequirePermissions } from '../src/auth/permissions.decorator.js';
import { PermissionsGuard } from '../src/auth/permissions.guard.js';

@Controller({ path: 'permission-test', version: '1' })
class PermissionTestController {
  @Get('audit')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('audit:read')
  readAudit(@Req() requestUser: Request) {
    return { actor: requestUser.user?.userId, access: 'granted' };
  }

  @Get('authenticated')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  readAuthenticated(@Req() requestUser: Request) {
    return { actor: requestUser.user?.userId, access: 'authenticated' };
  }
}

describe('authentication and authorization guards (HTTP integration)', () => {
  let app: INestApplication;
  let grantedPermissions: string[] = [];

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PermissionTestController],
      providers: [
        JwtAuthGuard,
        PermissionsGuard,
        Reflector,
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
              : Promise.resolve(grantedPermissions.map((code) => ({ code })))),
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

  it('rejects anonymous and invalid-token requests', async () => {
    await request(app.getHttpServer()).get('/api/v1/permission-test/audit').expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/permission-test/audit')
      .set('Authorization', 'Bearer invalid')
      .expect(401);
  });

  it('allows authenticated routes without permission metadata through PermissionsGuard', async () => {
    await request(app.getHttpServer()).get('/api/v1/permission-test/authenticated').expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/permission-test/authenticated')
      .set('Authorization', 'Bearer test-access-token')
      .expect(200)
      .expect({ actor: 'user-test-id', access: 'authenticated' });
  });

  it('denies an authenticated user without the required permission', async () => {
    grantedPermissions = [];
    await request(app.getHttpServer())
      .get('/api/v1/permission-test/audit')
      .set('Authorization', 'Bearer test-access-token')
      .expect(403);
  });

  it('allows the request when the role permission is present', async () => {
    grantedPermissions = ['audit:read'];
    await request(app.getHttpServer())
      .get('/api/v1/permission-test/audit')
      .set('Authorization', 'Bearer test-access-token')
      .expect(200, { actor: 'user-test-id', access: 'granted' });
  });
});
