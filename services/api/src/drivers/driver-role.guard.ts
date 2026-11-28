import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { Request } from 'express';

interface DriverRoleRow {
  has_driver_role: boolean;
  has_passenger_role: boolean;
}

@Injectable()
export class DriverRoleGuard implements CanActivate {
  constructor(private readonly dataSource: DataSource) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      throw new ForbiddenException('Driver role authorization is not configured');
    }

    const request = context.switchToHttp().getRequest<Request>();
    const userId = request.user?.userId;
    if (!userId) throw new UnauthorizedException('A valid authenticated context is required');

    const rows = await this.dataSource.query(
      `SELECT COALESCE(bool_or(r.code = 'driver' AND r.active = true), false) AS has_driver_role,
              COALESCE(bool_or(r.code = 'passenger'), false) AS has_passenger_role
       FROM user_roles ur
       INNER JOIN roles r ON r.id = ur.role_id
       WHERE ur.user_id = $1`,
      [userId],
    ) as DriverRoleRow[];

    if (rows[0]?.has_driver_role !== true || rows[0]?.has_passenger_role === true) {
      throw new ForbiddenException('An active Driver account is required');
    }
    return true;
  }
}
