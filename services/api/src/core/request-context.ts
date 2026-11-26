import { randomUUID } from 'node:crypto';
import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

declare module 'express-serve-static-core' {
  interface Request {
    requestId: string;
  }
}

@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  use(request: Request, response: Response, next: NextFunction): void {
    const suppliedId = request.header('x-request-id');
    const existingId = request.requestId;
    const requestId = existingId ?? (suppliedId && UUID_PATTERN.test(suppliedId) ? suppliedId : randomUUID());

    request.requestId = requestId;
    response.setHeader('x-request-id', requestId);
    next();
  }
}
