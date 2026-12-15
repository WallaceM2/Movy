import type { AuthorizationContext } from './auth.types.js';
import type { RouteAccessPolicy } from './route-access-policy.decorator.js';

export type ResourceRouteAccessPolicy = Extract<RouteAccessPolicy, { kind: 'resource' }>;

/**
 * A minimal access snapshot assembled by a server-side resolver from authoritative data.
 * Never build this object from request body, query parameters, headers, or client claims.
 */
export interface ResourceAuthorizationSnapshot {
  resourceType: string;
  resourceId: string;
  ownerUserIds: readonly string[];
  linkedUserIds: readonly string[];
  resourceScopeKeys: readonly string[];
  actorScopeKeys: readonly string[];
}

export interface ResourceAccessResolver {
  readonly resourceType: string;
  resolve(resourceId: string, actorUserId: string): Promise<ResourceAuthorizationSnapshot | null>;
}

export type { AuthorizationContext };
