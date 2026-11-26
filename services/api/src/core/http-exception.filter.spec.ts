import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { jest } from '@jest/globals';
import type { PinoLogger } from 'nestjs-pino';
import { HttpExceptionFilter } from './http-exception.filter.js';

describe('HttpExceptionFilter', () => {
  it('returns a safe structured client error and logs request context', () => {
    const logger = {
      setContext: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    } as unknown as PinoLogger;
    const response = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    const request = { requestId: '9c3407d3-6faf-4456-a164-d949c33fd2fa', method: 'POST', path: '/api/v1/auth/login' };
    const host = {
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
    } as unknown as ArgumentsHost;
    const filter = new HttpExceptionFilter(logger);

    filter.catch(new BadRequestException('Invalid request'), host);

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
      statusCode: 400,
      error: 'BAD_REQUEST',
      message: 'Invalid request',
      requestId: request.requestId,
      path: request.path,
    }));
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: request.requestId, status: 400, method: request.method }),
      'Request rejected',
    );
  });

  it('does not expose an internal server error message to the client', () => {
    const logger = {
      setContext: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    } as unknown as PinoLogger;
    const response = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    const request = { requestId: '3c3407d3-6faf-4456-a164-d949c33fd2fa', method: 'GET', path: '/api/v1/private' };
    const host = {
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
    } as unknown as ArgumentsHost;
    const filter = new HttpExceptionFilter(logger);

    filter.catch(new Error('internal database password detail'), host);

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
      statusCode: 500,
      error: 'INTERNAL_ERROR',
      message: 'Internal server error',
      path: request.path,
    }));
    expect(JSON.stringify(response.json.mock.calls[0])).not.toContain('internal database password detail');
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it('does not expose or log internal exception messages, SQL, parameters, or PII', () => {
    const error = jest.fn();
    const logger = {
      setContext: jest.fn(),
      warn: jest.fn(),
      error,
    } as unknown as PinoLogger;
    const response = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    const request = { requestId: '3c3407d3-6faf-4456-a164-d949c33fd2fa', method: 'POST', path: '/api/v1/private' };
    const host = {
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
    } as unknown as ArgumentsHost;
    const filter = new HttpExceptionFilter(logger);
    const exception = Object.assign(new InternalServerErrorException('secret customer@example.invalid'), {
      query: 'SELECT * FROM users WHERE email = $1',
      parameters: ['customer@example.invalid'],
      driverError: { code: '23505', detail: 'customer@example.invalid' },
    });

    filter.catch(exception, host);

    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
      statusCode: 500,
      message: 'Internal server error',
    }));
    const log = error.mock.calls[0];
    const serialized = JSON.stringify(log);
    expect(serialized).toContain('23505');
    expect(serialized).not.toContain('customer@example.invalid');
    expect(serialized).not.toContain('SELECT * FROM users');
    expect(serialized).not.toContain('parameters');
  });
});
