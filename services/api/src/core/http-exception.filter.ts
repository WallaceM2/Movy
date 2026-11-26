import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { Request, Response } from 'express';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: PinoLogger) {
    this.logger.setContext(HttpExceptionFilter.name);
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const status = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const requestId = request.requestId ?? 'unknown';

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error({
        requestId,
        method: request.method,
        errorName: this.safeErrorName(exception),
        sqlState: this.safeSqlState(exception),
      }, 'Request failed');
    } else {
      this.logger.warn({ requestId, status, method: request.method }, 'Request rejected');
    }

    const safeMessage = status >= HttpStatus.INTERNAL_SERVER_ERROR
      ? 'Internal server error'
      : exception instanceof HttpException
        ? this.extractSafeMessage(exception)
        : 'Request rejected';

    response.status(status).json({
      statusCode: status,
      error: this.errorCode(status),
      message: safeMessage,
      requestId,
      timestamp: new Date().toISOString(),
      path: request.path,
    });
  }

  private safeErrorName(exception: unknown): string {
    const name = exception instanceof Error ? exception.name : 'UnknownError';
    return /^[A-Za-z][A-Za-z0-9_.]{0,63}$/.test(name) ? name : 'UnknownError';
  }

  private safeSqlState(exception: unknown): string | undefined {
    if (typeof exception !== 'object' || exception === null || !('driverError' in exception)) return undefined;
    const driverError = (exception as { driverError?: unknown }).driverError;
    if (typeof driverError !== 'object' || driverError === null || !('code' in driverError)) return undefined;
    const code = (driverError as { code?: unknown }).code;
    return typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? code : undefined;
  }

  private extractSafeMessage(exception: HttpException): string {
    const payload = exception.getResponse();
    if (typeof payload === 'string') return payload;
    if (typeof payload === 'object' && payload !== null && 'message' in payload) {
      const message = (payload as { message?: unknown }).message;
      if (typeof message === 'string') return message;
      if (Array.isArray(message) && message.every((item) => typeof item === 'string')) return message.join('; ');
    }
    return exception.message;
  }

  private errorCode(status: number): string {
    if (status === 400) return 'BAD_REQUEST';
    if (status === 401) return 'UNAUTHENTICATED';
    if (status === 403) return 'FORBIDDEN';
    if (status === 404) return 'NOT_FOUND';
    if (status === 429) return 'RATE_LIMITED';
    if (status >= 500) return 'INTERNAL_ERROR';
    return 'REQUEST_REJECTED';
  }
}
