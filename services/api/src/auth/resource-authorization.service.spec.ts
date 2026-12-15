import { ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { AuthorizationContext } from './auth.types.js';
import type { ResourceAuthorizationSnapshot, ResourceRouteAccessPolicy } from './resource-authorization.types.js';
import { ResourceAuthorizationService } from './resource-authorization.service.js';

const policy: ResourceRouteAccessPolicy = {
  kind: 'resource',
  resourceType: 'record',
  idParam: 'id',
  permission: 'record:read',
  relationships: ['owner', 'linked', 'scope'],
};

const actor: AuthorizationContext = {
  userId: 'user-a',
  sessionId: 'session-a',
  roleCodes: ['passenger'],
  permissionCodes: ['record:read'],
};

const resource: ResourceAuthorizationSnapshot = {
  resourceType: 'record',
  resourceId: 'record-a',
  ownerUserIds: ['user-a'],
  linkedUserIds: [],
  resourceScopeKeys: [],
  actorScopeKeys: [],
};

describe('ResourceAuthorizationService', () => {
  const service = new ResourceAuthorizationService();

  it('allows a permissioned owner or linked user based on server-side relationships', () => {
    expect(service.assertAccess(actor, resource, policy)).toBe(true);
    expect(service.assertAccess(actor, {
      ...resource,
      ownerUserIds: ['user-b'],
      linkedUserIds: ['user-a'],
    }, policy)).toBe(true);
  });

  it('rejects a missing authenticated authorization context', () => {
    expect(() => service.assertAccess(undefined, resource, policy)).toThrow(UnauthorizedException);
  });

  it('requires the explicit permission even when the caller is the owner', () => {
    expect(() => service.assertAccess({ ...actor, permissionCodes: [] }, resource, policy))
      .toThrow(ForbiddenException);
  });

  it('does not let an administrator role bypass an explicit resource scope', () => {
    const administrator = { ...actor, roleCodes: ['platform_admin'] };
    expect(() => service.assertAccess(administrator, {
      ...resource,
      ownerUserIds: [],
      resourceScopeKeys: ['city:caruaru'],
      actorScopeKeys: [],
    }, { ...policy, relationships: ['scope'] })).toThrow(NotFoundException);

    expect(service.assertAccess(administrator, {
      ...resource,
      ownerUserIds: [],
      resourceScopeKeys: ['city:caruaru'],
      actorScopeKeys: ['city:caruaru'],
    }, { ...policy, relationships: ['scope'], allowedRoleCodes: ['platform_admin'] })).toBe(true);
  });

  it('conceals missing and mismatched resource snapshots', () => {
    expect(() => service.assertAccess(actor, { ...resource, resourceType: 'other' }, policy))
      .toThrow(NotFoundException);
    expect(() => service.assertAccess(actor, { ...resource, resourceId: '' }, policy))
      .toThrow(NotFoundException);
  });
});
