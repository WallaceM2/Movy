import { Injectable } from '@nestjs/common';
import type { ResourceAccessResolver } from './resource-authorization.types.js';

@Injectable()
export class ResourceAccessResolverRegistry {
  private readonly resolvers = new Map<string, ResourceAccessResolver>();

  register(resolver: ResourceAccessResolver): void {
    const resourceType = resolver.resourceType;
    if (!resourceType || resourceType.trim() !== resourceType) {
      throw new Error('A resource access resolver must declare a resource type.');
    }
    if (this.resolvers.has(resourceType)) {
      throw new Error('Only one resource access resolver may be registered for a resource type.');
    }
    this.resolvers.set(resourceType, resolver);
  }

  get(resourceType: string): ResourceAccessResolver | undefined {
    return this.resolvers.get(resourceType);
  }
}
