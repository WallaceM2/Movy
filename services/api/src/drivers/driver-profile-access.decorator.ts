import { applyDecorators, SetMetadata } from '@nestjs/common';
import { RequirePermissions } from '../auth/permissions.decorator.js';

export const DRIVER_PROFILE_PERMISSIONS = 'movy:driver-profile-permissions';

/** Adds the existing global permission policy and explicit metadata for focused HTTP tests. */
export function RequireDriverProfilePermissions(...permissions: string[]): MethodDecorator {
  if (permissions.length === 0 || permissions.some((permission) => !permission.trim())) {
    throw new TypeError('Driver profile routes require explicit permissions.');
  }

  const policyPermissions = Object.freeze([...permissions]);
  return applyDecorators(
    RequirePermissions(...policyPermissions),
    SetMetadata(DRIVER_PROFILE_PERMISSIONS, policyPermissions),
  );
}
