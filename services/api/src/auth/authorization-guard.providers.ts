import { APP_GUARD } from '@nestjs/core';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { PermissionsGuard } from './permissions.guard.js';
import { ResourceAccessGuard } from './resource-access.guard.js';
import { RouteAccessPolicyGuard } from './route-access-policy.guard.js';

/** The APP_GUARD provider order is security-sensitive: validate policy, authenticate, authorize, then scope. */
export const AUTHORIZATION_GUARD_PROVIDERS = [
  { provide: APP_GUARD, useClass: RouteAccessPolicyGuard },
  { provide: APP_GUARD, useClass: JwtAuthGuard },
  { provide: APP_GUARD, useClass: PermissionsGuard },
  { provide: APP_GUARD, useClass: ResourceAccessGuard },
] as const;
