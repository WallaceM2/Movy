import { CanActivate, ExecutionContext, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { ResourceAccessResolverRegistry } from './resource-access-resolver.registry.js';
import { ResourceAuthorizationService } from './resource-authorization.service.js';

@Injectable()
export class ResourceAccessGuard implements CanActivate {
  constructor(
    private readonly resolvers: ResourceAccessResolverRegistry,
    private readonly authorization: ResourceAuthorizationService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      throw new ForbiddenException('Resource authorization is not configured');
    }

    const request = context.switchToHttp().getRequest<Request>();
    const policy = request.routeAccessPolicy;
    if (!policy) throw new ForbiddenException('Route access policy is not configured');
    if (policy.kind !== 'resource') return true;

    const actor = request.authorizationContext;
    if (!actor) throw new UnauthorizedException('A valid authenticated context is required');

    const resourceId = request.params[policy.idParam];
    if (typeof resourceId !== 'string' || resourceId.trim().length === 0 || resourceId.length > 128) {
      throw new NotFoundException('Resource not found');
    }

    const resolver = this.resolvers.get(policy.resourceType);
    if (!resolver) throw new ForbiddenException('Resource authorization is not configured');

    const resource = await resolver.resolve(resourceId, actor.userId);
    if (!resource) throw new NotFoundException('Resource not found');
    if (resource.resourceType !== policy.resourceType || resource.resourceId !== resourceId) {
      throw new NotFoundException('Resource not found');
    }

    return this.authorization.assertAccess(actor, resource, policy);
  }
}
