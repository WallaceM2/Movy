import { DataSource, type DataSourceOptions, type QueryRunner } from 'typeorm';
import { createCycle01DataSourceOptions } from './cycle01-authorization-safety.js';
import { assertCycle01DedicatedEnvironment } from './cycle01-dedicated-environment.js';
import { assertCycle01DockerTarget } from './cycle01-docker-target.js';
import {
  assertCycle01MarkerTableAndValue,
  assertCycle01SyntheticDatabaseState,
  CYCLE01_DATABASE_PREFLIGHT_SQL,
  CYCLE01_LOCK_TIMEOUT_SQL,
  CYCLE01_PREPARATION_LOCK_SQL,
  type Cycle01DatabasePreflightRow,
  type Cycle01SqlQuery,
} from './cycle01-synthetic-database-state.js';

export const CYCLE01_MARKER_PROVISION_LOCK_TIMEOUT = '5s';
export const CYCLE01_MARKER_TABLE_DDL = [
  'CREATE TABLE public.movy_cycle01_clone_identity (',
  '  singleton boolean NOT NULL,',
  '  clone_id uuid NOT NULL,',
  '  CONSTRAINT pk_movy_cycle01_clone_identity PRIMARY KEY (singleton),',
  '  CONSTRAINT uq_movy_cycle01_clone_identity_clone_id UNIQUE (clone_id),',
  '  CONSTRAINT ck_movy_cycle01_clone_identity_singleton CHECK (singleton)',
  ')',
].join('\n');
const MARKER_INSERT_SQL =
  'INSERT INTO public.movy_cycle01_clone_identity (singleton, clone_id) VALUES (TRUE, $1::uuid) RETURNING singleton, clone_id::text AS clone_id';
const MARKER_PROVISION_ADVISORY_LOCK = CYCLE01_PREPARATION_LOCK_SQL;

export class Cycle01MarkerProvisionerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Cycle01MarkerProvisionerError';
  }
}

export type Cycle01MarkerProvisionerQueryRunner = Pick<
  QueryRunner,
  'connect' | 'release' | 'query' | 'startTransaction' | 'commitTransaction' | 'rollbackTransaction' | 'isTransactionActive'
>;
export type Cycle01MarkerProvisionerDataSource = Pick<
  DataSource,
  'initialize' | 'destroy' | 'isInitialized' | 'createQueryRunner'
>;

export interface Cycle01MarkerProvisionerDependencies {
  createDataSource?: (options: DataSourceOptions) => Cycle01MarkerProvisionerDataSource;
  verifyDockerTarget?: (environment: Record<string, string | undefined>) => Promise<void>;
}

function reject(message: string): never {
  throw new Cycle01MarkerProvisionerError(message);
}

export async function provisionCycle01CloneMarker(
  environment: Record<string, string | undefined> = process.env,
  dependencies: Cycle01MarkerProvisionerDependencies = {},
): Promise<void> {
  let target: ReturnType<typeof assertCycle01DedicatedEnvironment>;
  try {
    target = assertCycle01DedicatedEnvironment(environment);
  } catch {
    reject('Cycle 01 marker provisioner requires only the dedicated URL and UUID v4 environment variables.');
  }

  const verifyDockerTarget = dependencies.verifyDockerTarget ?? assertCycle01DockerTarget;
  try {
    await verifyDockerTarget(environment);
  } catch {
    reject('The dedicated Cycle 01 Docker container and loopback port mapping could not be verified.');
  }

  let options: DataSourceOptions;
  try {
    options = createCycle01DataSourceOptions(environment);
  } catch {
    reject('Cycle 01 marker provisioner rejected the database target or connection configuration.');
  }
  const sourceFactory = dependencies.createDataSource ?? ((sourceOptions) => new DataSource(sourceOptions));
  let dataSource: Cycle01MarkerProvisionerDataSource | undefined;
  let queryRunner: Cycle01MarkerProvisionerQueryRunner | undefined;
  let primaryError = false;
  let cleanupFailed = false;

  try {
    dataSource = sourceFactory(options);
    await dataSource.initialize();
    queryRunner = dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    const timeoutRows = await queryRunner.query(
      CYCLE01_LOCK_TIMEOUT_SQL,
      [CYCLE01_MARKER_PROVISION_LOCK_TIMEOUT],
    ) as Array<{ lock_timeout_enabled: boolean }>;
    if (timeoutRows[0]?.lock_timeout_enabled !== true) reject('Cycle 01 marker lock timeout could not be established.');

    const lockRows = await queryRunner.query(MARKER_PROVISION_ADVISORY_LOCK) as Array<{ acquired: boolean }>;
    if (lockRows[0]?.acquired !== true) reject('Another Cycle 01 schema operation holds the advisory lock.');

    const stateRows = await queryRunner.query(CYCLE01_DATABASE_PREFLIGHT_SQL) as Cycle01DatabasePreflightRow[];
    try {
      assertCycle01SyntheticDatabaseState(stateRows, 'absent');
    } catch {
      reject('Cycle 01 marker can only be provisioned into the exact fresh isolated database state.');
    }

    await queryRunner.query(CYCLE01_MARKER_TABLE_DDL);
    const insertedRows = await queryRunner.query(MARKER_INSERT_SQL, [target.cloneId]) as Array<{ singleton: boolean; clone_id: string }>;
    if (
      insertedRows.length !== 1
      || insertedRows[0]?.singleton !== true
      || insertedRows[0]?.clone_id?.toLowerCase() !== target.cloneId
    ) {
      reject('Cycle 01 marker insert did not return exactly the assigned UUID.');
    }

    const query: Cycle01SqlQuery = (sql, parameters) => queryRunner!.query(sql, parameters);
    await assertCycle01MarkerTableAndValue(query, target.cloneId);
    await queryRunner.commitTransaction();
    if (queryRunner.isTransactionActive) reject('Cycle 01 marker transaction commit was not confirmed; do not reuse this database.');
  } catch {
    primaryError = true;
    if (queryRunner?.isTransactionActive) {
      try {
        await queryRunner.rollbackTransaction();
      } catch {
        cleanupFailed = true;
      }
      if (queryRunner.isTransactionActive) cleanupFailed = true;
    }
  } finally {
    if (queryRunner) {
      try {
        await queryRunner.release();
      } catch {
        cleanupFailed = true;
      }
    }
    if (dataSource?.isInitialized) {
      try {
        await dataSource.destroy();
      } catch {
        cleanupFailed = true;
      }
    }
  }

  if (primaryError) {
    reject(cleanupFailed
      ? 'Cycle 01 marker provision failed and rollback or connection cleanup was not confirmed; do not reuse this database.'
      : 'Cycle 01 marker provision failed; database state was not approved for reuse.');
  }
  if (cleanupFailed) reject('Cycle 01 marker was provisioned but connection cleanup was not confirmed; do not reuse this database.');
}
