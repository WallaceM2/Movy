import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { Request } from 'express';

interface GrantedAccessRow {
  role_code: string;
  permission_code: string;
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly dataSource: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const policy = request.routeAccessPolicy;
    if (!policy) throw new ForbiddenException('Route access policy is not configured');
    if (policy.kind === 'public') return true;
    if (!request.user) throw new UnauthorizedException('A valid authenticated context is required');

    const required = policy.kind === 'permissions'
      ? policy.permissions
      : policy.kind === 'resource'
        ? [policy.permission]
        : [];

    if (required.length === 0) {
      request.authorizationContext = {
        userId: request.user.userId,
        sessionId: request.user.sessionId,
        roleCodes: [],
        permissionCodes: [],
      };
      return true;
    }

    const grantedRows = await this.dataSource.query(
      `SELECT DISTINCT r.code AS role_code, p.code AS permission_code
       FROM user_roles ur
       INNER JOIN roles r ON r.id = ur.role_id AND r.active = true
       INNER JOIN role_permissions rp ON rp.role_id = r.id
       INNER JOIN permissions p ON p.id = rp.permission_id
       WHERE ur.user_id = $1 AND p.code = ANY($2::varchar[])`,
      [request.user.userId, required],
    ) as GrantedAccessRow[];

    const granted = new Set(grantedRows.map(({ permission_code }) => permission_code));
    const allowed = required.every((permission) => granted.has(permission));
    if (!allowed) throw new ForbiddenException('Required permission is missing');

    request.authorizationContext = {
      userId: request.user.userId,
      sessionId: request.user.sessionId,
      roleCodes: [...new Set(grantedRows.map(({ role_code }) => role_code))],
      permissionCodes: [...granted],
    };
    return true;
  }
}
