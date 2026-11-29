import { applyDecorators, SetMetadata } from '@nestjs/common';
import { RequireDriverProfilePermissions } from '../driver-profile-access.decorator.js';

export const DRIVER_VEHICLE_RESOURCE_ACCESS = 'movy:driver-vehicle-resource-access';

export interface DriverVehicleResourceAccessPolicy {
  readonly resourceType: 'driver_vehicle';
  readonly idParam: 'vehicleId';
  readonly relationship: 'owner';
  readonly permission: string;
}

export function RequireDriverVehicleResourceAccess(permission: string): MethodDecorator {
  if (!permission || permission.trim() !== permission) {
    throw new TypeError('Driver vehicle routes require an explicit resource permission.');
  }

  const policy: DriverVehicleResourceAccessPolicy = Object.freeze({
    resourceType: 'driver_vehicle',
    idParam: 'vehicleId',
    relationship: 'owner',
    permission,
  });
  return applyDecorators(
    RequireDriverProfilePermissions(permission),
    SetMetadata(DRIVER_VEHICLE_RESOURCE_ACCESS, policy),
  );
}
