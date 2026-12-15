import 'reflect-metadata';

export const ROUTE_ACCESS_POLICIES = Symbol('movy:route-access-policies');

export type ResourceRelationship = 'owner' | 'linked' | 'scope';

export interface ResourceRoutePolicyOptions {
  resourceType: string;
  idParam: string;
  permission: string;
  relationships: readonly ResourceRelationship[];
  allowedRoleCodes?: readonly string[];
}

export type RouteAccessPolicy =
  | { readonly kind: 'public' }
  | { readonly kind: 'authenticated' }
  | { readonly kind: 'permissions'; readonly permissions: readonly string[] }
  | ({ readonly kind: 'resource' } & ResourceRoutePolicyOptions);

function appendRoutePolicy(policy: RouteAccessPolicy): MethodDecorator {
  return (_target, _propertyKey, descriptor) => {
    const handler = descriptor?.value;
    if (typeof handler !== 'function') {
      throw new TypeError('MOVY access policies can only be applied to route methods.');
    }

    const current = Reflect.getOwnMetadata(ROUTE_ACCESS_POLICIES, handler) as unknown;
    const policies = Array.isArray(current) ? current : [];
    Reflect.defineMetadata(
      ROUTE_ACCESS_POLICIES,
      Object.freeze([...policies, Object.freeze(policy)]),
      handler,
    );
  };
}

/** Explicitly marks a handler as public. This bypasses authentication only for this handler. */
export function PublicRoute(): MethodDecorator {
  return appendRoutePolicy({ kind: 'public' });
}

/** Requires an active authenticated session but no additional RBAC permission. */
export function AuthenticatedRoute(): MethodDecorator {
  return appendRoutePolicy({ kind: 'authenticated' });
}

/** Requires an authenticated session and every listed permission. */
export function RequirePermissions(...permissions: string[]): MethodDecorator {
  return appendRoutePolicy({ kind: 'permissions', permissions: Object.freeze([...permissions]) });
}

/** Requires RBAC plus a server-side relationship or scope check for the selected resource. */
export function RequireResourceAccess(options: ResourceRoutePolicyOptions): MethodDecorator {
  return appendRoutePolicy({
    kind: 'resource',
    resourceType: options.resourceType,
    idParam: options.idParam,
    permission: options.permission,
    relationships: Object.freeze([...options.relationships]),
    ...(options.allowedRoleCodes ? { allowedRoleCodes: Object.freeze([...options.allowedRoleCodes]) } : {}),
  });
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.trim() === value;
}

function isUniqueNonEmptyStringList(value: unknown): value is readonly string[] {
  return Array.isArray(value)
    && value.length > 0
    && value.every(isNonEmptyString)
    && new Set(value).size === value.length;
}

function isRouteAccessPolicy(value: unknown): value is RouteAccessPolicy {
  if (!value || typeof value !== 'object' || !('kind' in value)) return false;
  const policy = value as Record<string, unknown>;

  if (policy.kind === 'public' || policy.kind === 'authenticated') {
    return Object.keys(policy).length === 1;
  }

  if (policy.kind === 'permissions') {
    return Object.keys(policy).length === 2 && isUniqueNonEmptyStringList(policy.permissions);
  }

  if (policy.kind !== 'resource') return false;
  const allowedKeys = new Set([
    'kind',
    'resourceType',
    'idParam',
    'permission',
    'relationships',
    'allowedRoleCodes',
  ]);
  if (Object.keys(policy).some((key) => !allowedKeys.has(key))) return false;

  const relationships = policy.relationships;
  const validRelationships = Array.isArray(relationships)
    && relationships.length > 0
    && relationships.every((relationship) => ['owner', 'linked', 'scope'].includes(String(relationship)))
    && new Set(relationships).size === relationships.length;
  const validRoles = policy.allowedRoleCodes === undefined
    || isUniqueNonEmptyStringList(policy.allowedRoleCodes);

  return isNonEmptyString(policy.resourceType)
    && isNonEmptyString(policy.idParam)
    && isNonEmptyString(policy.permission)
    && validRelationships
    && validRoles;
}

/**
 * Access policies are deliberately method-local. Class metadata, inherited handlers,
 * absent metadata, and stacked/conflicting policies all resolve to no policy and deny.
 */
export function resolveRouteAccessPolicy(
  controller: Function,
  handler: Function,
): RouteAccessPolicy | undefined {
  if (typeof controller !== 'function' || typeof controller.prototype !== 'object') return undefined;

  const ownHandler = Object.getOwnPropertyDescriptor(controller.prototype, handler.name);
  if (!ownHandler || ownHandler.value !== handler) return undefined;

  let currentController: object | null = controller;
  while (currentController && currentController !== Function.prototype) {
    if (Reflect.hasOwnMetadata(ROUTE_ACCESS_POLICIES, currentController)) return undefined;
    currentController = Object.getPrototypeOf(currentController) as object | null;
  }

  const policies = Reflect.getOwnMetadata(ROUTE_ACCESS_POLICIES, handler) as unknown;
  if (!Array.isArray(policies) || policies.length !== 1 || !isRouteAccessPolicy(policies[0])) return undefined;
  return policies[0];
}
