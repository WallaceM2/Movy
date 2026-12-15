import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module.js';
import { AuthSessionEntity, RefreshTokenEntity, UserEntity } from '../database/entities.js';
import { AUTHORIZATION_GUARD_PROVIDERS } from './authorization-guard.providers.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { LoginRateLimiterService } from './login-rate-limiter.service.js';
import { PasswordHasherService } from './password-hasher.service.js';
import { PermissionsGuard } from './permissions.guard.js';
import { ResourceAccessResolverRegistry } from './resource-access-resolver.registry.js';
import { ResourceAuthorizationService } from './resource-authorization.service.js';

@Module({
  imports: [
    AuditModule,
    TypeOrmModule.forFeature([UserEntity, AuthSessionEntity, RefreshTokenEntity]),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        signOptions: {
          algorithm: 'HS256',
          issuer: config.getOrThrow<string>('JWT_ISSUER'),
          audience: config.getOrThrow<string>('JWT_AUDIENCE'),
          expiresIn: config.get<number>('ACCESS_TOKEN_TTL_SECONDS') ?? 900,
        },
        verifyOptions: {
          algorithms: ['HS256'],
          issuer: config.getOrThrow<string>('JWT_ISSUER'),
          audience: config.getOrThrow<string>('JWT_AUDIENCE'),
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    PasswordHasherService,
    LoginRateLimiterService,
    JwtAuthGuard,
    PermissionsGuard,
    ResourceAccessResolverRegistry,
    ResourceAuthorizationService,
    ...AUTHORIZATION_GUARD_PROVIDERS,
  ],
  exports: [AuthService, JwtAuthGuard, PermissionsGuard, PasswordHasherService, ResourceAccessResolverRegistry, ResourceAuthorizationService],
})
export class AuthModule {}
