import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import {
  DRIVER_VEHICLE_RESOURCE_ACCESS,
  type DriverVehicleResourceAccessPolicy,
} from './driver-vehicle-resource-access.decorator.js';
import { DriverVehicleResourceResolverRegistry } from './driver-vehicle-resource-resolver.registry.js';

@Injectable()
export class DriverVehicleResourceAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly resolvers: DriverVehicleResourceResolverRegistry,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      throw new ForbiddenException('Driver vehicle resource policy is not configured.');
    }
    const policy = this.reflector.get<DriverVehicleResourceAccessPolicy>(
      DRIVER_VEHICLE_RESOURCE_ACCESS,
      context.getHandler(),
    );
    if (!this.isValidPolicy(policy)) {
      throw new ForbiddenException('Driver vehicle resource policy is not configured.');
    }

    const request = context.switchToHttp().getRequest<Request>();
    const userId = request.user?.userId;
    if (!userId) throw new UnauthorizedException('A valid authenticated context is required.');

    const vehicleId = request.params[policy.idParam];
    if (typeof vehicleId !== 'string' || !this.isUuid(vehicleId)) {
      throw new NotFoundException('Vehicle not found.');
    }

    const resolver = this.resolvers.get(policy.resourceType);
    if (!resolver) throw new ForbiddenException('Driver vehicle ownership resolver is not registered.');
    const resource = await resolver.resolve(vehicleId);
    if (!resource
      || resource.resourceType !== policy.resourceType
      || resource.resourceId !== vehicleId
      || resource.ownerUserId !== userId) {
      throw new NotFoundException('Vehicle not found.');
    }
    return true;
  }

  private isValidPolicy(value: unknown): value is DriverVehicleResourceAccessPolicy {
    if (!value || typeof value !== 'object') return false;
    const policy = value as Record<string, unknown>;
    return Object.keys(policy).length === 4
      && policy.resourceType === 'driver_vehicle'
      && policy.idParam === 'vehicleId'
      && policy.relationship === 'owner'
      && typeof policy.permission === 'string'
      && policy.permission.trim().length > 0
      && policy.permission.trim() === policy.permission;
  }

  private isUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value);
  }
}
