import type { INestApplication } from '@nestjs/common';
import type { DataSource } from 'typeorm';

export const CYCLE01_CLEANUP_STEP_DEADLINE_MS = 2_000;

type Cycle01DataSourceLifecycle = Pick<DataSource, 'isInitialized' | 'initialize' | 'destroy' | 'driver'>;
type Cycle01ApplicationLifecycle = Pick<INestApplication, 'close'>;
export type Cycle01CleanupStatus = 'confirmed' | 'failed' | 'deadline-exceeded';

export class Cycle01CleanupDeadlineError extends Error {
  constructor(label: string) {
    super('Cycle 01 cleanup deadline exceeded for ' + label + '.');
    this.name = 'Cycle01CleanupDeadlineError';
  }
}

export class Cycle01DataSourceInitializationError extends Error {
  readonly cleanupStatus: Cycle01CleanupStatus;

  constructor(primaryCause: unknown, cleanupStatus: Cycle01CleanupStatus) {
    super(
      cleanupStatus === 'confirmed'
        ? 'Cycle 01 DataSource initialization failed; harness aborted.'
        : 'Cycle 01 DataSource initialization failed and partial cleanup was not confirmed; execution is blocked.',
      { cause: primaryCause },
    );
    this.name = 'Cycle01DataSourceInitializationError';
    this.cleanupStatus = cleanupStatus;
  }
}

export async function withCycle01Deadline<T>(
  label: string,
  operation: () => Promise<T>,
  timeoutMs = CYCLE01_CLEANUP_STEP_DEADLINE_MS,
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error('Cycle 01 cleanup deadline must be a positive finite number.');
  }

  // Promise.race bounds how long this caller waits; it does not cancel operation.
  // The runner terminates the Jest child at its hard deadline and blocks clone reuse.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const task = Promise.resolve().then(operation);
  const deadline = new Promise<T>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Cycle01CleanupDeadlineError(label)),
      timeoutMs,
    );
  });

  try {
    return await Promise.race([task, deadline]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function initializeCycle01DataSource(
  dataSource: Cycle01DataSourceLifecycle,
  onPartialDisconnectAttempt: () => void = () => undefined,
  cleanupDeadlineMs = CYCLE01_CLEANUP_STEP_DEADLINE_MS,
): Promise<void> {
  if (dataSource.isInitialized) {
    throw new Error('Cycle 01 DataSource must be new before initialization.');
  }

  try {
    await dataSource.initialize();
  } catch (primaryCause) {
    let cleanupStatus: Cycle01CleanupStatus = 'failed';

    try {
      onPartialDisconnectAttempt();
      // Driver.disconnect is part of TypeORM 1.1.3's public Driver interface.
      // A failure here is retained only as a sanitized status, never as a message.
      await withCycle01Deadline(
        'partial PostgreSQL driver disconnect',
        () => dataSource.driver.disconnect(),
        cleanupDeadlineMs,
      );
      cleanupStatus = 'confirmed';
    } catch (cleanupError) {
      cleanupStatus = cleanupError instanceof Cycle01CleanupDeadlineError
        ? 'deadline-exceeded'
        : 'failed';
    }

    // Keep the original initialize exception as cause in memory; the exposed
    // message and cleanupStatus are generic and contain no connection details.
    throw new Cycle01DataSourceInitializationError(primaryCause, cleanupStatus);
  }
}

export interface CloseCycle01ResourcesOptions {
  app?: Cycle01ApplicationLifecycle | undefined;
  dataSource?: Cycle01DataSourceLifecycle | undefined;
  cleanupFixtures?: (() => Promise<unknown>) | undefined;
  initializationAttempted: boolean;
  partialDisconnectAttempted: boolean;
  deadlineMs?: number | undefined;
}

export async function closeCycle01Resources({
  app,
  dataSource,
  cleanupFixtures,
  initializationAttempted,
  partialDisconnectAttempted,
  deadlineMs = CYCLE01_CLEANUP_STEP_DEADLINE_MS,
}: CloseCycle01ResourcesOptions): Promise<void> {
  const failures: string[] = [];
  const attempt = async (label: string, operation: () => Promise<unknown>): Promise<void> => {
    try {
      await withCycle01Deadline(label, operation, deadlineMs);
    } catch (error) {
      failures.push(label + (error instanceof Cycle01CleanupDeadlineError
        ? ' (deadline exceeded)'
        : ' (failed)'));
    }
  };

  if (cleanupFixtures) await attempt('synthetic fixture cleanup', cleanupFixtures);
  if (app) await attempt('Nest application close', () => app.close());

  if (dataSource?.isInitialized) {
    await attempt('TypeORM DataSource destroy', () => dataSource.destroy());
  } else if (dataSource && initializationAttempted && !partialDisconnectAttempted) {
    await attempt('partial PostgreSQL driver disconnect', () => dataSource.driver.disconnect());
  }

  if (failures.length > 0) {
    throw new Error(
      'Cycle 01 cleanup was not confirmed for: '
      + failures.join(', ')
      + '. Timed-out operations may continue until the Jest child is terminated; do not reuse the clone.',
    );
  }
}