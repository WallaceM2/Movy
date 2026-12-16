import {
  DataSource,
  MigrationExecutor,
  type DataSourceOptions,
  type MigrationInterface,
  type QueryRunner,
} from 'typeorm';
import { DATABASE_MIGRATIONS } from '../database.constants.js';
import { assertCycle01DockerTarget } from './cycle01-docker-target.js';
import { assertCycle01DedicatedEnvironment } from './cycle01-dedicated-environment.js';
import { CYCLE01_CONNECTION_TIMEOUT_MS } from './cycle01-authorization-safety.js';
import {
  assertCycle01MarkerTableAndValue,
  assertCycle01SyntheticDatabaseState,
  CYCLE01_DATABASE_PREFLIGHT_SQL,
  CYCLE01_LOCK_TIMEOUT_SQL,
  CYCLE01_PREPARATION_LOCK_SQL,
  isCycle01Postgis37,
  type Cycle01MarkerExpectation,
} from './cycle01-synthetic-database-state.js';

export const CYCLE01_SYNTHETIC_MIGRATION_SEQUENCE = [
  { name: 'InitialPlatformFoundation1795564800000', timestamp: '1795564800000' },
  { name: 'OutboxQueueReconciliation1795651200000', timestamp: '1795651200000' },
  { name: 'PassengerProfileUpdatedAt1795737600000', timestamp: '1795737600000' },
  { name: 'DriverVehicles1795824000000', timestamp: '1795824000000' },
  { name: 'VehicleDocuments1795910400000', timestamp: '1795910400000' },
] as const;

export const CYCLE01_SYNTHETIC_MIGRATION_LOCK_TIMEOUT = '5s';

const MIGRATION_HISTORY_SQL = [
  'SELECT name::text AS name, "timestamp"::text AS timestamp',
  'FROM public.migrations',
  'ORDER BY "timestamp", name',
].join('\n');

export class Cycle01SyntheticMigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Cycle01SyntheticMigrationError';
  }
}

export interface Cycle01SyntheticMigrationEnvironment {
  MOVY_CYCLE01_DATABASE_URL?: string | undefined;
  MOVY_CYCLE01_CLONE_ID?: string | undefined;
  [key: string]: string | undefined;
}

export interface Cycle01SyntheticDatabasePreflightRow {
  current_user: string;
  current_database: string;
  current_schema: string | null;
  server_address: string | null;
  server_port: number | string | null;
  ssl_enabled: boolean | null;
  is_superuser: boolean;
  migrations_table_exists: boolean;
  marker_table_exists: boolean;
  can_create_in_database: boolean;
  can_create_in_public: boolean;
  non_extension_relation_count: number | string;
  non_extension_schema_count: number | string;
  non_extension_function_count: number | string;
  non_extension_type_count: number | string;
  extensions: string[];
  postgis_available_version: string | null;
  postgis_installed_version: string | null;
  large_object_count: number | string;
}

export type Cycle01SyntheticMigrationQueryRunner = Pick<
  QueryRunner,
  'connect' | 'release' | 'query' | 'startTransaction' | 'commitTransaction' | 'rollbackTransaction' | 'isTransactionActive'
>;

export type Cycle01SyntheticMigrationDataSource = Pick<
  DataSource,
  'initialize' | 'destroy' | 'isInitialized' | 'createQueryRunner'
>;

export type Cycle01SyntheticMigrationClass = new () => MigrationInterface;

export interface Cycle01SyntheticMigrationExecutor {
  transaction: 'all' | 'each' | 'none';
  getPendingMigrations(): Promise<readonly { name: string }[]>;
  executePendingMigrations(): Promise<readonly { name: string }[]>;
}

export interface Cycle01SyntheticMigrationDependencies {
  migrations?: readonly Cycle01SyntheticMigrationClass[];
  createDataSource?: (options: DataSourceOptions) => Cycle01SyntheticMigrationDataSource;
  createMigrationExecutor?: (
    dataSource: Cycle01SyntheticMigrationDataSource,
    queryRunner: Cycle01SyntheticMigrationQueryRunner,
  ) => Cycle01SyntheticMigrationExecutor;
  verifyDockerTarget?: (environment: Record<string, string | undefined>) => Promise<void>;
}

function reject(message: string): never {
  throw new Cycle01SyntheticMigrationError(message);
}

export function assertCycle01SyntheticMigrationEnvironment(
  environment: Cycle01SyntheticMigrationEnvironment,
): { databaseUrl: string; cloneId: string } {
  try {
    return assertCycle01DedicatedEnvironment(environment);
  } catch {
    reject('Cycle 01 synthetic migration environment or target is invalid.');
  }
}

function migrationName(migration: Cycle01SyntheticMigrationClass): string {
  return migration.name;
}

function migrationTimestamp(name: string): string | undefined {
  return /(\d{13})$/.exec(name)?.[1];
}

export function assertCycle01SyntheticMigrationRegistry(
  migrations: readonly Cycle01SyntheticMigrationClass[],
): void {
  const actual = migrations.map(migrationName);
  if (
    actual.length !== CYCLE01_SYNTHETIC_MIGRATION_SEQUENCE.length
    || actual.some((name, index) => {
      const expected = CYCLE01_SYNTHETIC_MIGRATION_SEQUENCE[index];
      return name !== expected?.name || migrationTimestamp(name) !== expected.timestamp;
    })
  ) {
    reject('Cycle 01 synthetic runner requires the exact five reviewed migrations in chronological order.');
  }
}

export function createCycle01SyntheticMigrationOptions(
  environment: Cycle01SyntheticMigrationEnvironment,
  migrations: readonly Cycle01SyntheticMigrationClass[] = DATABASE_MIGRATIONS,
): DataSourceOptions {
  const { databaseUrl } = assertCycle01SyntheticMigrationEnvironment(environment);
  assertCycle01SyntheticMigrationRegistry(migrations);

  return {
    type: 'postgres',
    url: databaseUrl,
    ssl: false,
    synchronize: false,
    migrationsRun: false,
    migrationsTransactionMode: 'all',
    migrationsTableName: 'migrations',
    migrations: [...migrations],
    entities: [],
    extra: {
      max: 1,
      connectionTimeoutMillis: CYCLE01_CONNECTION_TIMEOUT_MS,
    },
    logging: false,
  };
}

export function assertCycle01SyntheticDatabaseEmpty(
  rows: readonly Cycle01SyntheticDatabasePreflightRow[],
  markerExpectation: Cycle01MarkerExpectation = 'absent',
): void {
  try {
    assertCycle01SyntheticDatabaseState(rows, markerExpectation);
  } catch {
    reject('Cycle 01 database is not in the exact expected fresh local PostGIS state; no migration was run.');
  }
}

function assertMigrationNames(
  actual: readonly string[],
  label: string,
): void {
  const expected = CYCLE01_SYNTHETIC_MIGRATION_SEQUENCE.map(({ name }) => name);
  if (actual.length !== expected.length || actual.some((name, index) => name !== expected[index])) {
    reject('Cycle 01 ' + label + ' does not match the exact reviewed five-migration sequence.');
  }
}

function assertMigrationHistory(
  rows: readonly { name: string; timestamp: string | number }[],
): void {
  const expected = CYCLE01_SYNTHETIC_MIGRATION_SEQUENCE;
  if (
    rows.length !== expected.length
    || rows.some((row, index) => {
      const item = expected[index];
      return row.name !== item?.name || String(row.timestamp) !== item.timestamp;
    })
  ) {
    reject('Cycle 01 migration history does not match the exact reviewed sequence; do not reuse this database.');
  }
}

function createMigrationExecutor(
  dataSource: Cycle01SyntheticMigrationDataSource,
  queryRunner: Cycle01SyntheticMigrationQueryRunner,
): Cycle01SyntheticMigrationExecutor {
  const executor = new MigrationExecutor(dataSource as DataSource, queryRunner as QueryRunner);
  executor.transaction = 'all';
  return executor;
}

export async function runCycle01SyntheticMigrations(
  environment: Cycle01SyntheticMigrationEnvironment = process.env,
  dependencies: Cycle01SyntheticMigrationDependencies = {},
): Promise<readonly string[]> {
  const migrations = dependencies.migrations ?? DATABASE_MIGRATIONS;
  const verifiedEnvironment = assertCycle01SyntheticMigrationEnvironment(environment);
  const verifyDockerTarget = dependencies.verifyDockerTarget ?? assertCycle01DockerTarget;
  await verifyDockerTarget(environment);
  const options = createCycle01SyntheticMigrationOptions(environment, migrations);
  const sourceFactory = dependencies.createDataSource
    ?? ((dataSourceOptions) => new DataSource(dataSourceOptions));
  const executorFactory = dependencies.createMigrationExecutor ?? createMigrationExecutor;

  let dataSource: Cycle01SyntheticMigrationDataSource | undefined;
  let queryRunner: Cycle01SyntheticMigrationQueryRunner | undefined;
  let hasPrimaryError = false;
  let primaryError: unknown;
  let cleanupFailed = false;

  try {
    dataSource = sourceFactory(options);
    await dataSource.initialize();
    queryRunner = dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    const timeoutRows = await queryRunner.query(
      CYCLE01_LOCK_TIMEOUT_SQL,
      [CYCLE01_SYNTHETIC_MIGRATION_LOCK_TIMEOUT],
    ) as Array<{ lock_timeout_enabled: boolean }>;
    if (timeoutRows[0]?.lock_timeout_enabled !== true) {
      reject('The Cycle 01 migration lock timeout could not be established.');
    }

    const lockRows = await queryRunner.query(CYCLE01_PREPARATION_LOCK_SQL) as Array<{ acquired: boolean }>;
    if (lockRows[0]?.acquired !== true) {
      reject('Another MOVY schema migration currently holds the migration lock; no migration was run.');
    }

    const preflightRows = await queryRunner.query(CYCLE01_DATABASE_PREFLIGHT_SQL) as Cycle01SyntheticDatabasePreflightRow[];
    assertCycle01SyntheticDatabaseEmpty(preflightRows, 'present');
    await assertCycle01MarkerTableAndValue((sql, parameters) => queryRunner!.query(sql, parameters), verifiedEnvironment.cloneId);

    const migrationExecutor = executorFactory(dataSource, queryRunner);
    migrationExecutor.transaction = 'all';

    const pendingMigrations = await migrationExecutor.getPendingMigrations();
    assertMigrationNames(pendingMigrations.map(({ name }) => name), 'pending migrations');

    const appliedMigrations = await migrationExecutor.executePendingMigrations();
    assertMigrationNames(appliedMigrations.map(({ name }) => name), 'applied migrations');

    const historyRows = await queryRunner.query(MIGRATION_HISTORY_SQL) as Array<{
      name: string;
      timestamp: string | number;
    }>;
    assertMigrationHistory(historyRows);
    await assertCycle01MarkerTableAndValue((sql, parameters) => queryRunner!.query(sql, parameters), verifiedEnvironment.cloneId);

    const postgisRows = await queryRunner.query(
      "SELECT extversion::text AS version FROM pg_catalog.pg_extension WHERE extname = 'postgis'",
    ) as Array<{ version: string }>;
    if (postgisRows.length !== 1 || !isCycle01Postgis37(postgisRows[0]?.version ?? null)) {
      reject('Cycle 01 migrations did not produce the expected PostGIS 3.7 extension; do not reuse this database.');
    }

    await queryRunner.commitTransaction();
    if (queryRunner.isTransactionActive) reject('Cycle 01 migration transaction commit was not confirmed; do not reuse this database.');
  } catch (error) {
    hasPrimaryError = true;
    primaryError = error;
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

  if (hasPrimaryError) {
    if (
      primaryError instanceof Cycle01SyntheticMigrationError
      && !cleanupFailed
      && queryRunner === undefined
    ) {
      throw primaryError;
    }
    if (
      primaryError instanceof Cycle01SyntheticMigrationError
      && !cleanupFailed
      && queryRunner !== undefined
      && !queryRunner.isTransactionActive
    ) {
      throw primaryError;
    }
    reject(cleanupFailed
      ? 'Cycle 01 migration failed and rollback or connection cleanup was not confirmed; do not reuse this database.'
      : 'Cycle 01 migration failed; do not reuse this database without review.');
  }

  if (cleanupFailed) {
    reject('Cycle 01 migration completed but connection cleanup was not confirmed; do not reuse this database.');
  }

  return CYCLE01_SYNTHETIC_MIGRATION_SEQUENCE.map(({ name }) => name);
}
