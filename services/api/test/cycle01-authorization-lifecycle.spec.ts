import { describe, expect, it, jest } from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import {
  closeCycle01Resources,
  Cycle01DataSourceInitializationError,
  initializeCycle01DataSource,
  withCycle01Deadline,
} from './cycle01-authorization-lifecycle.js';

function mockDataSource(overrides: Record<string, unknown> = {}) {
  const source = {
    isInitialized: false,
    initialize: jest.fn(async () => undefined),
    destroy: jest.fn(async () => undefined),
    driver: { disconnect: jest.fn(async () => undefined) },
    ...overrides,
  };
  return source as unknown as DataSource & {
    initialize: ReturnType<typeof jest.fn>;
    destroy: ReturnType<typeof jest.fn>;
    driver: { disconnect: ReturnType<typeof jest.fn> };
  };
}

function messageSurface(error: Error): string {
  return [
    error.message,
    error.stack ?? '',
    JSON.stringify(error),
  ].join('\n');
}

describe('Cycle 01 resource lifecycle', () => {
  it('does not disconnect after successful DataSource initialization', async () => {
    const source = mockDataSource({
      initialize: jest.fn(async function (this: { isInitialized: boolean }) {
        this.isInitialized = true;
      }),
    });

    await expect(initializeCycle01DataSource(source)).resolves.toBeUndefined();
    expect(source.driver.disconnect).not.toHaveBeenCalled();
  });

  it('preserves the original initialize exception as cause when partial disconnect is confirmed', async () => {
    const primary = new Error('synthetic initialization failure with private URL marker');
    const source = mockDataSource({
      initialize: jest.fn(async () => { throw primary; }),
    });
    const onPartialDisconnectAttempt = jest.fn();

    let caught: unknown;
    try {
      await initializeCycle01DataSource(source, onPartialDisconnectAttempt);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Cycle01DataSourceInitializationError);
    expect(caught).toMatchObject({
      cause: primary,
      cleanupStatus: 'confirmed',
    });
    expect(onPartialDisconnectAttempt).toHaveBeenCalledTimes(1);
    expect(source.driver.disconnect).toHaveBeenCalledTimes(1);
    const surface = messageSurface(caught as Error);
    expect(surface).not.toContain('private URL marker');
    expect((caught as Error).message).toMatch(/initialization failed/);
  });

  it('keeps the initialize exception primary when disconnect also fails and sanitizes both messages', async () => {
    const primary = new Error('postgresql://secret-user:secret-password@private-host/db');
    const secondary = new Error('cleanup contains secret-credential and private-host');
    const source = mockDataSource({
      initialize: jest.fn(async () => { throw primary; }),
      driver: { disconnect: jest.fn(async () => { throw secondary; }) },
    });

    let caught: unknown;
    try {
      await initializeCycle01DataSource(source);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Cycle01DataSourceInitializationError);
    expect(caught).toMatchObject({
      cause: primary,
      cleanupStatus: 'failed',
    });
    const surface = messageSurface(caught as Error);
    expect(surface).not.toContain('secret-user');
    expect(surface).not.toContain('secret-password');
    expect(surface).not.toContain('private-host');
    expect(surface).not.toContain('secret-credential');
    expect((caught as Error).message).toMatch(/execution is blocked/);
  });

  it('records a sanitized deadline outcome when partial disconnect does not settle', async () => {
    const primary = new Error('synthetic initialize failure');
    const source = mockDataSource({
      initialize: jest.fn(async () => { throw primary; }),
      driver: { disconnect: jest.fn(() => new Promise<void>(() => undefined)) },
    });

    let caught: unknown;
    try {
      await initializeCycle01DataSource(source, undefined, 5);
    } catch (error) {
      caught = error;
    }

    expect(caught).toMatchObject({
      cause: primary,
      cleanupStatus: 'deadline-exceeded',
    });
    expect((caught as Error).message).not.toMatch(/secret|password|postgresql:\/\//i);
  });

  it('attempts the public driver disconnect if initialize fails before isInitialized', async () => {
    const source = mockDataSource({
      initialize: jest.fn(async () => {
        throw new Error('synthetic connect failure');
      }),
    });

    await expect(initializeCycle01DataSource(source))
      .rejects.toMatchObject({ cleanupStatus: 'confirmed' });
    expect(source.driver.disconnect).toHaveBeenCalledTimes(1);
  });

  it('preserves the initialize exception when later initialization work fails after connect', async () => {
    const primary = new Error('synthetic failure after driver connect');
    const source = mockDataSource({
      initialize: jest.fn(async function (this: { isInitialized: boolean }) {
        this.isInitialized = true;
        throw primary;
      }),
    });

    let caught: unknown;
    try {
      await initializeCycle01DataSource(source);
    } catch (error) {
      caught = error;
    }

    expect(caught).toMatchObject({
      cause: primary,
      cleanupStatus: 'confirmed',
    });
    expect(source.driver.disconnect).toHaveBeenCalledTimes(1);
    expect((caught as Error).message).not.toContain('synthetic failure after driver connect');
  });
  it('blocks when partial driver cleanup cannot be confirmed', async () => {
    const source = mockDataSource({
      initialize: jest.fn(async () => {
        throw new Error('synthetic connect failure');
      }),
      driver: { disconnect: jest.fn(async () => { throw new Error('pool state unavailable'); }) },
    });

    await expect(initializeCycle01DataSource(source))
      .rejects.toMatchObject({ cleanupStatus: 'failed' });
  });

  it('attempts DataSource destroy after application close rejects', async () => {
    const source = mockDataSource({ isInitialized: true });
    const app = { close: jest.fn(async () => { throw new Error('synthetic app close failure'); }) };

    await expect(closeCycle01Resources({
      app: app as unknown as INestApplication,
      dataSource: source,
      initializationAttempted: true,
      partialDisconnectAttempted: false,
    })).rejects.toThrow(/Nest application close/);
    expect(app.close).toHaveBeenCalledTimes(1);
    expect(source.destroy).toHaveBeenCalledTimes(1);
  });

  it('reports DataSource destroy failure after attempting the close', async () => {
    const source = mockDataSource({
      isInitialized: true,
      destroy: jest.fn(async () => { throw new Error('synthetic datasource close failure'); }),
    });
    const app = { close: jest.fn(async () => undefined) };

    await expect(closeCycle01Resources({
      app: app as unknown as INestApplication,
      dataSource: source,
      initializationAttempted: true,
      partialDisconnectAttempted: false,
    })).rejects.toThrow(/TypeORM DataSource destroy/);
    expect(app.close).toHaveBeenCalledTimes(1);
    expect(source.destroy).toHaveBeenCalledTimes(1);
  });

  it('continues DataSource teardown after application close times out', async () => {
    const source = mockDataSource({ isInitialized: true });
    const app = { close: jest.fn(() => new Promise<void>(() => undefined)) };

    await expect(closeCycle01Resources({
      app: app as unknown as INestApplication,
      dataSource: source,
      initializationAttempted: true,
      partialDisconnectAttempted: false,
      deadlineMs: 5,
    })).rejects.toThrow(/Nest application close \(deadline exceeded\)/);
    expect(source.destroy).toHaveBeenCalledTimes(1);
  });

  it('does not misrepresent a timeout as cancellation of the underlying cleanup', async () => {
    let finishCleanup: (() => void) | undefined;
    let cleanupFinished = false;
    const pendingCleanup = withCycle01Deadline(
      'synthetic delayed cleanup',
      () => new Promise<void>((resolve) => {
        finishCleanup = () => {
          cleanupFinished = true;
          resolve();
        };
      }),
      5,
    );

    await expect(pendingCleanup).rejects.toThrow(/deadline exceeded/);
    expect(cleanupFinished).toBe(false);
    expect(finishCleanup).toBeDefined();

    finishCleanup?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(cleanupFinished).toBe(true);
  });

  it('requires a finite positive cleanup deadline', async () => {
    await expect(withCycle01Deadline(
      'invalid deadline',
      async () => undefined,
      0,
    )).rejects.toThrow(/positive finite number/);
  });
});