import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { PermissionsGuard } from '../auth/permissions.guard.js';
import { DRIVER_PROFILE_PERMISSIONS } from './driver-profile-access.decorator.js';
import { DriverRoleGuard } from './driver-role.guard.js';

interface DriverAuthorizationContext {
  permissionCodes: readonly string[];
}

type RequestWithAuthorizationContext = Request & {
  authorizationContext?: DriverAuthorizationContext;
};

@Injectable()
export class DriverAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtAuthGuard,
    private readonly permissions: PermissionsGuard,
    private readonly driverRole: DriverRoleGuard,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      throw new ForbiddenException('Driver access policy is not configured');
    }

    const required = this.reflector.getAllAndOverride<readonly string[]>(DRIVER_PROFILE_PERMISSIONS, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required?.length || new Set(required).size !== required.length) {
      throw new ForbiddenException('Driver access policy is not configured');
    }

    const request = context.switchToHttp().getRequest<RequestWithAuthorizationContext>();
    if (!request.user) await this.jwt.canActivate(context);
    if (!request.user) throw new UnauthorizedException('A valid authenticated context is required');

    if (!request.authorizationContext) await this.permissions.canActivate(context);
    // The legacy PermissionsGuard does not expose granted codes; it already enforces the route
    // decorator itself. The consolidated global guard exposes the result for this extra check.
    if (request.authorizationContext
      && !required.every((permission) => request.authorizationContext!.permissionCodes.includes(permission))) {
      throw new ForbiddenException('Required permission is missing');
    }

    return this.driverRole.canActivate(context);
  }
}
