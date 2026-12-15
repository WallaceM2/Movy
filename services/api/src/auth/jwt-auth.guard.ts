import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import type { Request } from 'express';
import { AccessClaims } from './auth.types.js';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly dataSource: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const policy = request.routeAccessPolicy;
    if (!policy) throw new ForbiddenException('Route access policy is not configured');
    if (policy.kind === 'public') return true;

    const authorization = request.header('authorization');
    const match = authorization?.match(/^Bearer ([A-Za-z0-9._~-]+)$/);
    if (!match?.[1]) throw new UnauthorizedException('A valid access token is required');

    let claims: AccessClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessClaims>(match[1]);
    } catch {
      throw new UnauthorizedException('A valid access token is required');
    }

    if (!claims.sub || !claims.sid) throw new UnauthorizedException('A valid access token is required');

    const activeSessions = await this.dataSource.query(
      `SELECT 1 FROM auth_sessions s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.id = $1 AND s.user_id = $2 AND s.revoked_at IS NULL
         AND s.expires_at > now() AND u.status = 'active'
       LIMIT 1`,
      [claims.sid, claims.sub],
    ) as unknown[];

    if (activeSessions.length === 0) throw new UnauthorizedException('The access session is no longer active');

    request.user = { userId: claims.sub, sessionId: claims.sid };
    return true;
  }
}
