import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import {
  PublicRoute,
  ROUTE_ACCESS_POLICIES,
  AuthenticatedRoute,
  resolveRouteAccessPolicy,
} from './route-access-policy.decorator.js';
import { RouteAccessPolicyGuard } from './route-access-policy.guard.js';
import { AuthController } from './auth.controller.js';
import { HealthController } from '../health/health.controller.js';

class ParentController {
  @PublicRoute()
  inheritedHandler(): void {}
}

class ChildController extends ParentController {}

class OwnController {
  @PublicRoute()
  publicHandler(): void {}
}

class OverrideController extends ParentController {
  @AuthenticatedRoute()
  override inheritedHandler(): void {}
}

function createContext(
  controller: Function,
  handler: Function,
  request: Record<string, unknown> = {},
  type = 'http',
): ExecutionContext {
  return {
    getType: () => type,
    getClass: () => controller,
    getHandler: () => handler,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('RouteAccessPolicyGuard', () => {
  const guard = new RouteAccessPolicyGuard();

  it('accepts a policy attached to an own handler and stores the resolved policy on the request', () => {
    const request: Record<string, unknown> = {};
    expect(guard.canActivate(createContext(OwnController, OwnController.prototype.publicHandler, request))).toBe(true);
    expect(request.routeAccessPolicy).toEqual({ kind: 'public' });
  });

  it('denies a handler without policy metadata', () => {
    expect(() => guard.canActivate(createContext(OwnController, function unmarked() {})))
      .toThrow(ForbiddenException);
  });

  it('denies inherited policy metadata but permits an explicit override on the child handler', () => {
    expect(() => guard.canActivate(createContext(ChildController, ParentController.prototype.inheritedHandler)))
      .toThrow(ForbiddenException);
    const request: Record<string, unknown> = {};
    expect(guard.canActivate(createContext(
      OverrideController,
      OverrideController.prototype.inheritedHandler,
      request,
    ))).toBe(true);
    expect(request.routeAccessPolicy).toEqual({ kind: 'authenticated' });
  });

  it('denies class-level policy metadata to prevent inherited or broad public access', () => {
    Reflect.defineMetadata(ROUTE_ACCESS_POLICIES, [{ kind: 'public' }], OwnController);
    try {
      expect(() => guard.canActivate(createContext(OwnController, OwnController.prototype.publicHandler)))
        .toThrow(ForbiddenException);
    } finally {
      Reflect.deleteMetadata(ROUTE_ACCESS_POLICIES, OwnController);
    }
  });

  it('denies contexts outside HTTP until they have an explicit compatible policy', () => {
    expect(() => guard.canActivate(createContext(OwnController, OwnController.prototype.publicHandler, {}, 'rpc')))
      .toThrow(ForbiddenException);
  });

  it('keeps existing auth and health routes explicitly public or authenticated as intended', () => {
    expect(resolveRouteAccessPolicy(AuthController, AuthController.prototype.login)).toEqual({ kind: 'public' });
    expect(resolveRouteAccessPolicy(AuthController, AuthController.prototype.refresh)).toEqual({ kind: 'public' });
    expect(resolveRouteAccessPolicy(AuthController, AuthController.prototype.logout)).toEqual({ kind: 'authenticated' });
    expect(resolveRouteAccessPolicy(AuthController, AuthController.prototype.me)).toEqual({ kind: 'authenticated' });
    expect(resolveRouteAccessPolicy(HealthController, HealthController.prototype.live)).toEqual({ kind: 'public' });
    expect(resolveRouteAccessPolicy(HealthController, HealthController.prototype.ready)).toEqual({ kind: 'public' });
  });
});
