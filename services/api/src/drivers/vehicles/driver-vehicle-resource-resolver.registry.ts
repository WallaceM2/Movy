import { Injectable, OnModuleInit } from '@nestjs/common';
import { DriverVehicleOwnershipResolver } from './driver-vehicle-ownership.resolver.js';

@Injectable()
export class DriverVehicleResourceResolverRegistry implements OnModuleInit {
  private readonly resolvers = new Map<string, DriverVehicleOwnershipResolver>();

  constructor(private readonly driverVehicleResolver: DriverVehicleOwnershipResolver) {}

  onModuleInit(): void {
    this.register(this.driverVehicleResolver);
  }

  register(resolver: DriverVehicleOwnershipResolver): void {
    if (!resolver.resourceType || resolver.resourceType.trim() !== resolver.resourceType) {
      throw new Error('A Driver resource resolver must declare a resource type.');
    }
    if (this.resolvers.has(resolver.resourceType)) {
      throw new Error('Only one Driver resource resolver may be registered for a resource type.');
    }
    this.resolvers.set(resolver.resourceType, resolver);
  }

  get(resourceType: string): DriverVehicleOwnershipResolver | undefined {
    return this.resolvers.get(resourceType);
  }
}
