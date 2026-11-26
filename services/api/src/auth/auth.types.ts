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

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthenticatedRequest['user'];
  }
}

export interface AuthTokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
}
