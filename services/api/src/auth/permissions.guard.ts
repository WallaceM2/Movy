import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';
import type { Request } from 'express';
import { REQUIRED_PERMISSIONS } from './permissions.decorator.js';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly dataSource: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS, [
      context.getHandler(),
      context.getClass(),
    ]) ?? [];
    if (required.length === 0) return true;

    const request = context.switchToHttp().getRequest<Request>();
    if (!request.user) throw new ForbiddenException('Required permission is missing');

    const grantedRows = await this.dataSource.query(
      `SELECT DISTINCT p.code
       FROM user_roles ur
       INNER JOIN roles r ON r.id = ur.role_id AND r.active = true
       INNER JOIN role_permissions rp ON rp.role_id = r.id
       INNER JOIN permissions p ON p.id = rp.permission_id
       WHERE ur.user_id = $1 AND p.code = ANY($2::varchar[])`,
      [request.user.userId, required],
    ) as Array<{ code: string }>;

    const granted = new Set(grantedRows.map(({ code }) => code));
    const allowed = required.every((permission) => granted.has(permission));
    if (!allowed) throw new ForbiddenException('Required permission is missing');
    return true;
  }
}
