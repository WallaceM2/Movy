import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { resolveRouteAccessPolicy } from './route-access-policy.decorator.js';

@Injectable()
export class RouteAccessPolicyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') {
      throw new ForbiddenException('Route access policy is not configured');
    }

    const policy = resolveRouteAccessPolicy(context.getClass(), context.getHandler());
    if (!policy) throw new ForbiddenException('Route access policy is not configured');

    const request = context.switchToHttp().getRequest<Request>();
    request.routeAccessPolicy = policy;
    return true;
  }
}
