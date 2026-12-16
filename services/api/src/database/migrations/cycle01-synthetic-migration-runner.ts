import { isIP } from 'node:net';
import {
  DataSource,
  MigrationExecutor,
  type DataSourceOptions,
  type MigrationInterface,
  type QueryRunner,
} from 'typeorm';
import { DATABASE_MIGRATIONS } from '../database.constants.js';
import {
  CYCLE01_CONNECTION_TIMEOUT_MS,
  CYCLE01_DATABASE_TARGET,
  parseCycle01CloneId,
  parseCycle01DatabaseUrl,
} from './cycle01-authorization-safety.js';

export const CYCLE01_SYNTHETIC_MIGRATION_SEQUENCE = [
  { name: 'InitialPlatformFoundation1795564800000', timestamp: '1795564800000' },
  { name: 'OutboxQueueReconciliation1795651200000', timestamp: '1795651200000' },
  { name: 'PassengerProfileUpdatedAt1795737600000', timestamp: '1795737600000' },
  { name: 'DriverVehicles1795824000000', timestamp: '1795824000000' },
  { name: 'VehicleDocuments1795910400000', timestamp: '1795910400000' },
] as const;

export const CYCLE01_SYNTHETIC_MIGRATION_LOCK_TIMEOUT = '5s';

const ALLOWED_POSTGIS_EXTENSIONS = new Set([
  'postgis',
  'postgis_raster',
  'postgis_topology',
  'postgis_tiger_geocoder',
  'fuzzystrmatch',
  'address_standardizer',
  'address_standardizer_data_us',
]);

const ALLOWED_ENVIRONMENT_KEYS = new Set([
  'MOVY_CYCLE01_DATABASE_URL',
  'MOVY_CYCLE01_CLONE_ID',
]);

const FORBIDDEN_ENVIRONMENT_PREFIXES = [
  'DATABASE_',
  'DB_',
  'MOVY_',
  'REDIS_',
  'POSTGRES_',
  'PG',
  'DOTENV_',
  'TYPEORM_',
  'MIGRATION_',
] as const;

const FORBIDDEN_ENVIRONMENT_KEYS = new Set([
  'DATABASE_URL',
  'MOVY_TEST_DATABASE_URL',
  'MOVY_TEST_REDIS_URL',
  'REDIS_URL',
  'NODE_OPTIONS',
  'NODE_PATH',
  'PGPASSWORD',
  'PGPASSFILE',
]);

const DATABASE_PREFLIGHT_SQL = [
  'SELECT current_user::text AS current_user,',
  '       current_database()::text AS current_database,',
  '       current_schema()::text AS current_schema,',
  '       inet_server_addr()::text AS server_address,',
  '       inet_server_port() AS server_port,',
  '       (SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid = pg_backend_pid()) AS ssl_enabled,',
  '       (SELECT rolsuper FROM pg_catalog.pg_roles WHERE rolname = current_user) AS is_superuser,',
  "       to_regclass('public.migrations') IS NOT NULL AS migrations_table_exists,",
  '       has_database_privilege(current_user, current_database(), \'CREATE\') AS can_create_in_database,',
  "       has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_in_public,",
  "       (SELECT count(*)::int FROM pg_catalog.pg_class c",
  '        INNER JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace',
  "        WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')",
  "          AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'",
  "          AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f', 'i', 'I')",
  "          AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d",
  "                          WHERE d.classid = 'pg_catalog.pg_class'::regclass",
  "                            AND d.objid = c.oid AND d.deptype = 'e')) AS non_extension_relation_count,",
  "       (SELECT count(*)::int FROM pg_catalog.pg_namespace n",
  "        WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'public')",
  "          AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'",
  "          AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d",
  "                          WHERE d.classid = 'pg_catalog.pg_namespace'::regclass",
  "                            AND d.objid = n.oid AND d.deptype = 'e')) AS non_extension_schema_count,",
  "       (SELECT count(*)::int FROM pg_catalog.pg_proc p",
  "        INNER JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace",
  "        WHERE n.nspname = 'public'",
  "          AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d",
  "                          WHERE d.classid = 'pg_catalog.pg_proc'::regclass",
  "                            AND d.objid = p.oid AND d.deptype = 'e')) AS non_extension_function_count,",
  "       (SELECT count(*)::int FROM pg_catalog.pg_type t",
  "        INNER JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace",
  "        WHERE n.nspname = 'public'",
  "          AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d",
  "                          WHERE d.classid = 'pg_catalog.pg_type'::regclass",
  "                            AND d.objid = t.oid AND d.deptype = 'e')) AS non_extension_type_count,",
  "       (SELECT COALESCE(array_agg(extname::text ORDER BY extname), ARRAY[]::text[])",
  "        FROM pg_catalog.pg_extension WHERE extname <> 'plpgsql') AS extensions,",
  "       (SELECT default_version::text FROM pg_catalog.pg_available_extensions",
  "        WHERE name = 'postgis') AS postgis_available_version,",
  "       (SELECT extversion::text FROM pg_catalog.pg_extension WHERE extname = 'postgis')",
  "         AS postgis_installed_version,",
  '       (SELECT count(*)::int FROM pg_catalog.pg_largeobject_metadata) AS large_object_count',
].join('\n');

const MIGRATION_HISTORY_SQL = [
  'SELECT name::text AS name, "timestamp"::text AS timestamp',
  'FROM public.migrations',
  'ORDER BY "timestamp", name',
].join('\n');

const MIGRATION_LOCK_TIMEOUT_SQL = [
  'SELECT set_config(\'lock_timeout\', $1, true) AS lock_timeout,',
  "       isfinite(current_setting('lock_timeout')::interval)",
  "         AND current_setting('lock_timeout')::interval > interval '0' AS lock_timeout_enabled",
].join('\n');

const MIGRATION_ADVISORY_LOCK_SQL =
  "SELECT pg_try_advisory_xact_lock(hashtextextended('movy:schema-migrations', 0)) AS acquired";

export class Cycle01SyntheticMigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Cycle01SyntheticMigrationError';
  }
}

export interface Cycle01SyntheticMigrationEnvironment {
  MOVY_CYCLE01_DATABASE_URL?: string;
  MOVY_CYCLE01_CLONE_ID?: string;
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
}

function reject(message: string): never {
  throw new Cycle01SyntheticMigrationError(message);
}

export function assertCycle01SyntheticMigrationEnvironment(
  environment: Cycle01SyntheticMigrationEnvironment,
): { databaseUrl: string; cloneId: string } {
  const hasConflictingKey = Object.keys(environment).some((key) => {
    const normalized = key.toUpperCase();
    if (ALLOWED_ENVIRONMENT_KEYS.has(normalized)) return false;
    return FORBIDDEN_ENVIRONMENT_KEYS.has(normalized)
      || FORBIDDEN_ENVIRONMENT_PREFIXES.some((prefix) => normalized.startsWith(prefix));
  });

  if (hasConflictingKey) {
    reject('Cycle 01 synthetic migrations reject shared, ambient, or competing database configuration.');
  }

  try {
    const databaseUrl = parseCycle01DatabaseUrl(environment.MOVY_CYCLE01_DATABASE_URL);
    const cloneId = parseCycle01CloneId(environment.MOVY_CYCLE01_CLONE_ID);
    return { databaseUrl, cloneId };
  } catch {
    reject('Cycle 01 synthetic migration URL or UUID confirmation is invalid.');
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

function isLocalServerAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const parts = address.split('.').map(Number);
    const first = parts[0];
    const second = parts[1];
    if (first === undefined || second === undefined) return false;
    return first === 10
      || first === 127
      || (first === 172 && second >= 16 && second <= 31)
      || (first === 192 && second === 168)
      || (first === 169 && second === 254);
  }
  if (version !== 6) return false;

  const normalized = address.toLowerCase();
  if (normalized.startsWith('::ffff:')) {
    return isLocalServerAddress(normalized.slice('::ffff:'.length));
  }
  return normalized === '::1'
    || normalized.startsWith('fc')
    || normalized.startsWith('fd')
    || /^fe[89ab]/.test(normalized);
}

function isZero(value: number | string): boolean {
  return Number.isInteger(Number(value)) && Number(value) === 0;
}

function isPostgis37(value: string | null): boolean {
  return typeof value === 'string' && /^3\.7(?:\.|$)/.test(value);
}

export function assertCycle01SyntheticDatabaseEmpty(
  rows: readonly Cycle01SyntheticDatabasePreflightRow[],
): void {
  const row = rows[0];
  const serverPort = Number(row?.server_port);
  const extensions = row?.extensions;

  if (
    rows.length !== 1
    || !row
    || row.current_user !== CYCLE01_DATABASE_TARGET.username
    || row.current_database !== CYCLE01_DATABASE_TARGET.database
    || row.current_schema !== 'public'
    || typeof row.server_address !== 'string'
    || !isLocalServerAddress(row.server_address)
    || !Number.isInteger(serverPort)
    || serverPort < 1
    || serverPort > 65535
    || row.ssl_enabled !== false
    || row.migrations_table_exists !== false
    || row.can_create_in_database !== true
    || row.can_create_in_public !== true
    || (row.postgis_installed_version === null && row.is_superuser !== true)
    || !isZero(row.non_extension_relation_count)
    || !isZero(row.non_extension_schema_count)
    || !isZero(row.non_extension_function_count)
    || !isZero(row.non_extension_type_count)
    || !isZero(row.large_object_count)
    || !Array.isArray(extensions)
    || extensions.some((extension) => !ALLOWED_POSTGIS_EXTENSIONS.has(extension))
    || !isPostgis37(row.postgis_available_version)
    || (row.postgis_installed_version !== null && !isPostgis37(row.postgis_installed_version))
  ) {
    reject('Cycle 01 database is not a fresh local PostGIS target; no migration was run.');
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
      MIGRATION_LOCK_TIMEOUT_SQL,
      [CYCLE01_SYNTHETIC_MIGRATION_LOCK_TIMEOUT],
    ) as Array<{ lock_timeout_enabled: boolean }>;
    if (timeoutRows[0]?.lock_timeout_enabled !== true) {
      reject('The Cycle 01 migration lock timeout could not be established.');
    }

    const lockRows = await queryRunner.query(MIGRATION_ADVISORY_LOCK_SQL) as Array<{ acquired: boolean }>;
    if (lockRows[0]?.acquired !== true) {
      reject('Another MOVY schema migration currently holds the migration lock; no migration was run.');
    }

    const preflightRows = await queryRunner.query(DATABASE_PREFLIGHT_SQL) as Cycle01SyntheticDatabasePreflightRow[];
    assertCycle01SyntheticDatabaseEmpty(preflightRows);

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

    const postgisRows = await queryRunner.query(
      "SELECT extversion::text AS version FROM pg_catalog.pg_extension WHERE extname = 'postgis'",
    ) as Array<{ version: string }>;
    if (postgisRows.length !== 1 || !isPostgis37(postgisRows[0]?.version ?? null)) {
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
