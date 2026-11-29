import { MigrationExecutor, type DataSource, type MigrationInterface, type QueryRunner } from 'typeorm';
import { validatePostgresTestTarget } from '../../config/environment-file.js';

export const EXPECTED_BASE_MIGRATIONS = [
  { name: 'InitialPlatformFoundation1795564800000', timestamp: '1795564800000' },
  { name: 'OutboxQueueReconciliation1795651200000', timestamp: '1795651200000' },
] as const;

export const EXPECTED_MOVY_MIGRATIONS = [
  ...EXPECTED_BASE_MIGRATIONS,
  { name: 'PassengerProfileUpdatedAt1795737600000', timestamp: '1795737600000' },
] as const;

export const EXPECTED_DRIVER_VEHICLES_MIGRATIONS = [
  ...EXPECTED_BASE_MIGRATIONS,
  { name: 'DriverVehicles1795824000000', timestamp: '1795824000000' },
] as const;

export const EXPECTED_MOVY_DRIVER_VEHICLES_MIGRATIONS = [
  ...EXPECTED_MOVY_MIGRATIONS,
  EXPECTED_DRIVER_VEHICLES_MIGRATIONS[2],
] as const;

const EXPECTED_MIGRATION_REGISTRIES: readonly (readonly MigrationRecord[])[] = [
  EXPECTED_BASE_MIGRATIONS,
  EXPECTED_MOVY_MIGRATIONS,
  EXPECTED_DRIVER_VEHICLES_MIGRATIONS,
  EXPECTED_MOVY_DRIVER_VEHICLES_MIGRATIONS,
];

export interface MigrationRecord {
  name: string;
  timestamp: string;
}

export interface MigrationSchemaState {
  migrationsTableExists: boolean;
  userProfilesTableExists: boolean;
  userProfilesUpdatedAtExists: boolean;
}

export interface MigrationExecutorEntityMetadata {
  tableType: string;
  synchronize?: boolean;
  columns: readonly { generatedType?: unknown }[];
}

interface DatabaseIdentity extends MigrationSchemaState {
  currentUser: string;
  currentDatabase: string;
  currentSchema: string;
}

interface DatabaseIdentityRow {
  current_user: string;
  current_database: string;
  current_schema: string;
  migrations_table_exists: boolean;
  user_profiles_table_exists: boolean;
  user_profiles_updated_at_exists: boolean;
}

export class MigrationSafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationSafetyError';
  }
}

function getMigrationTimestamp(name: string): string | undefined {
  return /(\d{13})$/.exec(name)?.[1];
}

export function describeMigrations(migrations: readonly MigrationInterface[]): MigrationRecord[] {
  return migrations.map((migration) => {
    const name = migration.name ?? migration.constructor.name;
    const timestamp = getMigrationTimestamp(name);
    if (!timestamp) throw new MigrationSafetyError(`Migration name has no 13-digit timestamp: ${name}.`);
    return { name, timestamp };
  });
}

function assertMigrationSequence(actual: readonly MigrationRecord[], expected: readonly MigrationRecord[], label: string): void {
  if (actual.length !== expected.length || actual.some((item, index) => {
    const expectedItem = expected[index];
    return !expectedItem || item.name !== expectedItem.name || item.timestamp !== expectedItem.timestamp;
  })) {
    throw new MigrationSafetyError(`${label} differs from the reviewed MOVY migration sequence.`);
  }
}

function migrationSequencesMatch(actual: readonly MigrationRecord[], expected: readonly MigrationRecord[]): boolean {
  return actual.length === expected.length && actual.every((migration, index) => {
    const expectedMigration = expected[index];
    return migration.name === expectedMigration?.name && migration.timestamp === expectedMigration.timestamp;
  });
}

function assertAppliedMigrationsAreRegisteredInOrder(
  registered: readonly MigrationRecord[],
  applied: readonly MigrationRecord[],
): void {
  let registeredIndex = 0;
  for (const migration of applied) {
    while (registeredIndex < registered.length && registered[registeredIndex]?.name !== migration.name) {
      registeredIndex += 1;
    }
    const expected = registered[registeredIndex];
    if (!expected || expected.timestamp !== migration.timestamp) {
      throw new MigrationSafetyError('Applied migration history is not an ordered subset of the reviewed MOVY registry.');
    }
    registeredIndex += 1;
  }
}

export function assertExpectedMigrationRegistry(registered: readonly MigrationRecord[]): void {
  if (!EXPECTED_MIGRATION_REGISTRIES.some((expected) => migrationSequencesMatch(registered, expected))) {
    throw new MigrationSafetyError('Registered migrations differ from the reviewed MOVY migration sequence.');
  }
}

export function assertPassengerTestMigrationHistory(
  registered: readonly MigrationRecord[],
  applied: readonly MigrationRecord[],
): void {
  assertExpectedMigrationRegistry(registered);
  assertMigrationSequence(applied, registered, 'Applied migration history');
}

export function assertPassengerMigrationPreconditions(
  registered: readonly MigrationRecord[],
  applied: readonly MigrationRecord[],
  schema: MigrationSchemaState,
): void {
  assertExpectedMigrationRegistry(registered);
  if (!registered.some(({ name }) => name === EXPECTED_MOVY_MIGRATIONS[2].name)) {
    throw new MigrationSafetyError('The reviewed Passenger migration must be registered for the Passenger target.');
  }
  assertMigrationSequence(applied, EXPECTED_MOVY_MIGRATIONS.slice(0, 2), 'Applied migration history');

  if (!schema.migrationsTableExists) {
    throw new MigrationSafetyError('public.migrations must already exist; the runner will not initialize migration history.');
  }
  if (!schema.userProfilesTableExists) {
    throw new MigrationSafetyError('public.user_profiles must already exist before the Passenger migration.');
  }
  if (schema.userProfilesUpdatedAtExists) {
    throw new MigrationSafetyError('public.user_profiles.updated_at already exists while its migration is pending.');
  }
}

export function assertPassengerTestSchema(schema: MigrationSchemaState, passengerMigrationRegistered: boolean): void {
  if (!schema.migrationsTableExists) {
    throw new MigrationSafetyError('public.migrations is missing; tests will not create migration history.');
  }
  if (!schema.userProfilesTableExists) {
    throw new MigrationSafetyError('public.user_profiles is missing; tests will not create or alter schema.');
  }
  if (schema.userProfilesUpdatedAtExists !== passengerMigrationRegistered) {
    throw new MigrationSafetyError('public.user_profiles.updated_at does not match the registered Passenger migration state.');
  }
}

export function assertPassengerTestTargetConfiguration(
  dataSourceUrl: unknown,
  environment: Record<string, string | undefined> = process.env,
): void {
  const target = validatePostgresTestTarget(environment.MOVY_TEST_DATABASE_URL);
  if (dataSourceUrl !== target.connectionString) {
    throw new MigrationSafetyError('The DataSource URL does not exactly match the validated MOVY_TEST_DATABASE_URL.');
  }
}

export function assertPassengerTestDataSourceConfiguration(
  optionsValue: unknown,
  environment: Record<string, string | undefined> = process.env,
): void {
  if (typeof optionsValue !== 'object' || optionsValue === null || Array.isArray(optionsValue)) {
    throw new MigrationSafetyError('Integration DataSource options are invalid.');
  }
  const options = optionsValue as Record<string, unknown>;
  if (options.type !== 'postgres') {
    throw new MigrationSafetyError('Integration suites require a PostgreSQL DataSource.');
  }
  assertPassengerTestTargetConfiguration(options.url, environment);
  assertNoAutomaticSchemaChanges(options);

  const expectedPassword = decodeURIComponent(new URL(environment.MOVY_TEST_DATABASE_URL!).password);
  if (
    (options.host !== undefined && options.host !== '127.0.0.1')
    || (options.port !== undefined && options.port !== 55432)
    || (options.username !== undefined && options.username !== 'movy_test')
    || (options.database !== undefined && options.database !== 'movy_test')
    || (options.password !== undefined && options.password !== expectedPassword)
    || (options.schema !== undefined && options.schema !== 'public')
    || (options.migrationsTableName !== undefined && options.migrationsTableName !== 'migrations')
    || options.socketPath !== undefined
    || options.domain !== undefined
    || options.replication !== undefined
    || options.driver !== undefined
  ) {
    throw new MigrationSafetyError('Integration DataSource contains an unsupported connection or schema override.');
  }

  if (options.ssl !== false) {
    throw new MigrationSafetyError('Local test DataSource must use the explicit non-TLS PostgreSQL setting.');
  }

  if (options.extra !== undefined) {
    if (typeof options.extra !== 'object' || options.extra === null || Array.isArray(options.extra)) {
      throw new MigrationSafetyError('Integration DataSource extra options are invalid.');
    }
    const unexpectedExtraOptions = Object.keys(options.extra).filter((key) => key !== 'max');
    if (unexpectedExtraOptions.length > 0) {
      throw new MigrationSafetyError('Integration DataSource extra options may not override the validated connection target.');
    }
  }
}

export function assertNoAutomaticSchemaChanges(optionsValue: unknown): void {
  if (typeof optionsValue !== 'object' || optionsValue === null || Array.isArray(optionsValue)) {
    throw new MigrationSafetyError('DataSource options are invalid for read-only migration inspection.');
  }
  const options = optionsValue as Record<string, unknown>;
  if (options.migrationsRun !== false || options.synchronize !== false) {
    throw new MigrationSafetyError('Integration DataSource must keep migrationsRun and synchronize disabled.');
  }
}

export function requireMigrationLockTimeout(value: string | undefined): string {
  if (!value || value !== value.trim()) {
    throw new MigrationSafetyError('MOVY_MIGRATION_LOCK_TIMEOUT must be explicitly set to a reviewed, non-zero PostgreSQL interval.');
  }
  return value;
}

export function assertMigrationExecutorHasNoImplicitMetadataDdl(
  entities: readonly MigrationExecutorEntityMetadata[],
): void {
  const requiresMetadataTable = entities.some((entity) =>
    (entity.tableType === 'view' && entity.synchronize === true)
    || entity.columns.some((column) => column.generatedType !== undefined && column.generatedType !== null),
  );
  if (requiresMetadataTable) {
    throw new MigrationSafetyError('TypeORM metadata would require additional schema DDL; the Passenger migration runner fails closed.');
  }
}

async function readDatabaseIdentity(executor: DataSource | QueryRunner): Promise<DatabaseIdentity> {
  const rows = await executor.query(`
    SELECT current_user AS current_user,
           current_database() AS current_database,
           current_schema() AS current_schema,
           to_regclass('public.migrations') IS NOT NULL AS migrations_table_exists,
           to_regclass('public.user_profiles') IS NOT NULL AS user_profiles_table_exists,
           EXISTS (
             SELECT 1 FROM pg_attribute
             WHERE attrelid = to_regclass('public.user_profiles')
               AND attname = 'updated_at'
               AND NOT attisdropped
           ) AS user_profiles_updated_at_exists
  `) as DatabaseIdentityRow[];
  const row = rows[0];
  if (!row) throw new MigrationSafetyError('PostgreSQL did not return database identity and schema state.');
  return {
    currentUser: row.current_user,
    currentDatabase: row.current_database,
    currentSchema: row.current_schema,
    migrationsTableExists: row.migrations_table_exists,
    userProfilesTableExists: row.user_profiles_table_exists,
    userProfilesUpdatedAtExists: row.user_profiles_updated_at_exists,
  };
}

async function readAppliedMigrations(executor: DataSource | QueryRunner): Promise<MigrationRecord[]> {
  const rows = await executor.query(
    'SELECT name, "timestamp"::text AS timestamp FROM public.migrations ORDER BY "timestamp", name',
  ) as MigrationRecord[];
  return rows.map((row) => ({ name: row.name, timestamp: String(row.timestamp) }));
}

function assertDatabaseIdentity(identity: DatabaseIdentity): void {
  if (identity.currentUser !== 'movy_test' || identity.currentDatabase !== 'movy_test' || identity.currentSchema !== 'public') {
    throw new MigrationSafetyError('Connected PostgreSQL identity does not match role/database/schema movy_test/movy_test/public.');
  }
}

function registeredMigrations(dataSource: DataSource): MigrationRecord[] {
  return describeMigrations(dataSource.migrations);
}

export async function assertPassengerTestDatabaseReady(dataSource: DataSource): Promise<void> {
  assertPassengerTestDataSourceConfiguration(dataSource.options);
  const identity = await readDatabaseIdentity(dataSource);
  assertDatabaseIdentity(identity);
  const registered = registeredMigrations(dataSource);
  assertExpectedMigrationRegistry(registered);
  const applied = await readAppliedMigrations(dataSource);
  assertPassengerTestMigrationHistory(registered, applied);
  assertPassengerTestSchema(
    identity,
    registered.some(({ name }) => name === EXPECTED_MOVY_MIGRATIONS[2].name),
  );
}

export async function assertPassengerMigrationDatabaseReady(
  dataSource: DataSource,
  queryRunner: QueryRunner,
): Promise<void> {
  assertPassengerTestDataSourceConfiguration(dataSource.options);
  const identity = await readDatabaseIdentity(queryRunner);
  assertDatabaseIdentity(identity);
  const applied = await readAppliedMigrations(queryRunner);
  assertPassengerMigrationPreconditions(registeredMigrations(dataSource), applied, identity);
}

export async function runPassengerTestMigration(dataSource: DataSource): Promise<void> {
  const lockTimeout = requireMigrationLockTimeout(process.env.MOVY_MIGRATION_LOCK_TIMEOUT);

  assertPassengerTestDataSourceConfiguration(dataSource.options);
  const queryRunner = dataSource.createQueryRunner();
  await queryRunner.connect();
  try {
    await queryRunner.startTransaction();

    const timeoutRows = await queryRunner.query(
      `SELECT set_config('lock_timeout', $1, true) AS lock_timeout,
              isfinite(current_setting('lock_timeout')::interval)
                AND current_setting('lock_timeout')::interval > interval '0' AS lock_timeout_enabled`,
      [lockTimeout],
    ) as Array<{ lock_timeout: string; lock_timeout_enabled: boolean }>;
    if (timeoutRows[0]?.lock_timeout_enabled !== true) {
      throw new MigrationSafetyError('MOVY_MIGRATION_LOCK_TIMEOUT must be a finite, non-zero interval.');
    }

    const lockRows = await queryRunner.query(
      "SELECT pg_try_advisory_xact_lock(hashtextextended('movy:schema-migrations', 0)) AS acquired",
    ) as Array<{ acquired: boolean }>;
    if (lockRows[0]?.acquired !== true) {
      throw new MigrationSafetyError('Another MOVY schema migration currently holds the migration lock.');
    }

    await assertPassengerMigrationDatabaseReady(dataSource, queryRunner);
    assertMigrationExecutorHasNoImplicitMetadataDdl(dataSource.entityMetadatas);

    const executor = new MigrationExecutor(dataSource, queryRunner);
    executor.transaction = 'all';
    const passengerMigration = (await executor.getPendingMigrations())
      .find(({ name }) => name === EXPECTED_MOVY_MIGRATIONS[2].name);
    if (!passengerMigration) {
      throw new MigrationSafetyError('The runner did not execute exactly the expected Passenger migration.');
    }
    await executor.executeMigration(passengerMigration);

    const identity = await readDatabaseIdentity(queryRunner);
    assertDatabaseIdentity(identity);
    assertPassengerTestSchema(identity, true);
    const registered = registeredMigrations(dataSource);
    assertExpectedMigrationRegistry(registered);
    assertAppliedMigrationsAreRegisteredInOrder(registered, await readAppliedMigrations(queryRunner));
    await queryRunner.commitTransaction();
  } catch (error) {
    if (queryRunner.isTransactionActive) await queryRunner.rollbackTransaction();
    throw error;
  } finally {
    await queryRunner.release();
  }
}

export async function readOnlyMigrationStatus(dataSource: DataSource, passengerTarget = false): Promise<{
  historyExists: boolean;
  applied: MigrationRecord[];
  pending: MigrationRecord[];
  unexpectedApplied: MigrationRecord[];
}> {
  if (passengerTarget) {
    assertPassengerTestDataSourceConfiguration(dataSource.options);
    const identity = await readDatabaseIdentity(dataSource);
    assertDatabaseIdentity(identity);
    if (!identity.migrationsTableExists) {
      return { historyExists: false, applied: [], pending: registeredMigrations(dataSource), unexpectedApplied: [] };
    }
    const applied = await readAppliedMigrations(dataSource);
    const registered = registeredMigrations(dataSource);
    assertExpectedMigrationRegistry(registered);
    return {
      historyExists: true,
      applied,
      pending: registered.filter((migration) => !applied.some((item) => item.name === migration.name)),
      unexpectedApplied: applied.filter((migration) => !registered.some((item) => item.name === migration.name)),
    };
  }

  const identity = await readDatabaseIdentity(dataSource);
  if (!identity.migrationsTableExists) {
    return { historyExists: false, applied: [], pending: registeredMigrations(dataSource), unexpectedApplied: [] };
  }
  const applied = await readAppliedMigrations(dataSource);
  const registered = registeredMigrations(dataSource);
  assertExpectedMigrationRegistry(registered);
  return {
    historyExists: true,
    applied,
    pending: registered.filter((migration) => !applied.some((item) => item.name === migration.name)),
    unexpectedApplied: applied.filter((migration) => !registered.some((item) => item.name === migration.name)),
  };
}
