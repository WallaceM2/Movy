import { ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { AuthorizationContext } from './auth.types.js';
import type { ResourceAuthorizationSnapshot, ResourceRouteAccessPolicy } from './resource-authorization.types.js';

@Injectable()
export class ResourceAuthorizationService {
  assertAccess(
    actor: AuthorizationContext | undefined,
    resource: ResourceAuthorizationSnapshot,
    policy: ResourceRouteAccessPolicy,
  ): true {
    if (!actor?.userId || !actor.sessionId) {
      throw new UnauthorizedException('A valid authenticated context is required');
    }

    if (!actor.permissionCodes.includes(policy.permission)) {
      throw new ForbiddenException('Required permission is missing');
    }

    if (policy.allowedRoleCodes
      && !policy.allowedRoleCodes.some((roleCode) => actor.roleCodes.includes(roleCode))) {
      throw new ForbiddenException('Required permission is missing');
    }

    const validSnapshot = resource.resourceType === policy.resourceType
      && typeof resource.resourceId === 'string'
      && resource.resourceId.length > 0
      && Array.isArray(resource.ownerUserIds)
      && Array.isArray(resource.linkedUserIds)
      && Array.isArray(resource.resourceScopeKeys)
      && Array.isArray(resource.actorScopeKeys);

    if (!validSnapshot) throw new NotFoundException('Resource not found');

    const relationships = new Set(policy.relationships);
    const isOwner = relationships.has('owner') && resource.ownerUserIds.includes(actor.userId);
    const isLinked = relationships.has('linked') && resource.linkedUserIds.includes(actor.userId);
    const isWithinScope = relationships.has('scope')
      && resource.resourceScopeKeys.length > 0
      && resource.resourceScopeKeys.every((scope) => resource.actorScopeKeys.includes(scope));

    if (!isOwner && !isLinked && !isWithinScope) {
      // Hide whether an inaccessible resource exists from callers who only know its ID.
      throw new NotFoundException('Resource not found');
    }

    return true;
  }
}
