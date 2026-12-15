import type { RouteAccessPolicy } from './route-access-policy.decorator.js';

export interface AccessClaims {
  sub: string;
  sid: string;
  iat?: number;
  exp?: number;
  iss?: string;
  aud?: string | string[];
}

export interface AuthenticatedRequest {
  user: {
    userId: string;
    sessionId: string;
  };
}

export interface AuthorizationContext {
  userId: string;
  sessionId: string;
  roleCodes: readonly string[];
  permissionCodes: readonly string[];
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthenticatedRequest['user'];
    routeAccessPolicy?: RouteAccessPolicy;
    authorizationContext?: AuthorizationContext;
  }
}

export interface AuthTokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
}
