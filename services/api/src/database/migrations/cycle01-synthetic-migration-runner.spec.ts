import { describe, expect, it, jest } from '@jest/globals';
import type { DataSourceOptions } from 'typeorm';
import { DATABASE_MIGRATIONS } from '../database.constants.js';
import { CYCLE01_DATABASE_PREFLIGHT_SQL } from './cycle01-synthetic-database-state.js';
import {
  assertCycle01SyntheticDatabaseEmpty,
  assertCycle01SyntheticMigrationEnvironment,
  assertCycle01SyntheticMigrationRegistry,
  createCycle01SyntheticMigrationOptions,
  Cycle01SyntheticMigrationError,
  runCycle01SyntheticMigrations,
  type Cycle01SyntheticDatabasePreflightRow,
  type Cycle01SyntheticMigrationClass,
  type Cycle01SyntheticMigrationDataSource,
  type Cycle01SyntheticMigrationExecutor,
  type Cycle01SyntheticMigrationQueryRunner,
} from './cycle01-synthetic-migration-runner.js';

const validUrl = 'postgresql://movy_test:synthetic-cycle01-password@127.0.0.1:55433/movy_test';
const validCloneId = '8e2d54fb-a14d-4ad4-b984-25ed541e7810';

function environment(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    MOVY_CYCLE01_DATABASE_URL: validUrl,
    MOVY_CYCLE01_CLONE_ID: validCloneId,
    ...overrides,
  };
}

function preflightRow(overrides: Partial<Cycle01SyntheticDatabasePreflightRow> = {}): Cycle01SyntheticDatabasePreflightRow {
  return {
    current_user: 'movy_test',
    current_database: 'movy_test',
    current_schema: 'public',
    server_address: '172.22.0.4',
    server_port: 5432,
    ssl_enabled: false,
    is_superuser: true,
    migrations_table_exists: false,
    marker_table_exists: false,
    can_create_in_database: true,
    can_create_in_public: true,
    non_extension_relation_count: 0,
    non_extension_schema_count: 0,
    non_extension_function_count: 0,
    non_extension_type_count: 0,
    extensions: ['postgis'],
    postgis_available_version: '3.7.0',
    postgis_installed_version: '3.7.0',
    large_object_count: 0,
    ...overrides,
  };
}

const expectedHistory = [
  { name: 'InitialPlatformFoundation1795564800000', timestamp: '1795564800000' },
  { name: 'OutboxQueueReconciliation1795651200000', timestamp: '1795651200000' },
  { name: 'PassengerProfileUpdatedAt1795737600000', timestamp: '1795737600000' },
  { name: 'DriverVehicles1795824000000', timestamp: '1795824000000' },
  { name: 'VehicleDocuments1795910400000', timestamp: '1795910400000' },
];

function fakeDataSource(options: {
  preflight?: Cycle01SyntheticDatabasePreflightRow[];
  history?: Array<{ name: string; timestamp: string }>;
  installedPostgisVersion?: string;
  pending?: Array<{ name: string }>;
  applied?: Array<{ name: string }>;
  lockTimeoutEnabled?: boolean;
  lockAcquired?: boolean;
  initializeError?: Error;
  destroyError?: Error;
  commitError?: Error;
  commitLeavesActive?: boolean;
  rollbackLeavesActive?: boolean;
} = {}) {
  const calls: string[] = [];
  const order: string[] = [];
  const state = { initialized: false, transactionActive: false };
  const query = jest.fn(async (sql: string): Promise<unknown> => {
    calls.push(sql);
    if (sql.includes('set_config')) {
      order.push('timeout');
      return [{ lock_timeout_enabled: options.lockTimeoutEnabled ?? true }];
    }
    if (sql.includes('pg_try_advisory_xact_lock')) {
      order.push('lock');
      return [{ acquired: options.lockAcquired ?? true }];
    }
    if (sql.includes('to_regclass')) {
      order.push('preflight');
      return options.preflight ?? [preflightRow({ marker_table_exists: true })];
    }
    if (sql.includes('information_schema.columns') && sql.includes('movy_cycle01_clone_identity')) {
      order.push('marker-columns');
      return [
        { column_name: 'singleton', data_type: 'boolean', udt_name: 'bool', is_nullable: 'NO' },
        { column_name: 'clone_id', data_type: 'uuid', udt_name: 'uuid', is_nullable: 'NO' },
      ];
    }
    if (sql.includes('pg_get_constraintdef') && sql.includes('movy_cycle01_clone_identity')) {
      order.push('marker-constraints');
      return [
        { contype: 'c', definition: 'CHECK (singleton)', validated: true },
        { contype: 'p', definition: 'PRIMARY KEY (singleton)', validated: true },
        { contype: 'u', definition: 'UNIQUE (clone_id)', validated: true },
      ];
    }
    if (sql.includes('SELECT singleton, clone_id::text')) {
      order.push('marker-row');
      return [{ singleton: true, clone_id: validCloneId }];
    }
    if (sql.includes('pg_get_userbyid')) {
      order.push('marker-controls');
      return [{ owner_matches: true, user_trigger_count: 0, index_count: 2, rule_count: 0, row_security_enabled: false, force_row_security: false }];
    }
    if (sql.includes('FROM public.migrations')) {
      order.push('history');
      return options.history ?? expectedHistory;
    }
    if (sql.includes("extname = 'postgis'")) {
      order.push('postgis');
      return [{ version: options.installedPostgisVersion ?? '3.7.0' }];
    }
    throw new Error('Unexpected query in unit test.');
  });

  const queryRunner = {
    get isTransactionActive() {
      return state.transactionActive;
    },
    connect: jest.fn(async () => {
      order.push('connect');
    }),
    release: jest.fn(async () => {
      order.push('release');
    }),
    startTransaction: jest.fn(async () => {
      state.transactionActive = true;
      order.push('begin');
    }),
    commitTransaction: jest.fn(async () => {
      if (options.commitError) throw options.commitError;
      if (!options.commitLeavesActive) state.transactionActive = false;
      order.push('commit');
    }),
    rollbackTransaction: jest.fn(async () => {
      if (!options.rollbackLeavesActive) state.transactionActive = false;
      order.push('rollback');
    }),
    query,
  };

  const source = {
    get isInitialized() {
      return state.initialized;
    },
    initialize: jest.fn(async () => {
      if (options.initializeError) throw options.initializeError;
      state.initialized = true;
      order.push('initialize');
    }),
    destroy: jest.fn(async () => {
      if (options.destroyError) throw options.destroyError;
      state.initialized = false;
      order.push('destroy');
    }),
    createQueryRunner: jest.fn(() => queryRunner),
  };

  const migrationExecutor = {
    transaction: 'all' as const,
    getPendingMigrations: jest.fn(async () => {
      order.push('pending');
      return options.pending ?? expectedHistory.map(({ name }) => ({ name }));
    }),
    executePendingMigrations: jest.fn(async () => {
      order.push('migrations');
      return options.applied ?? expectedHistory.map(({ name }) => ({ name }));
    }),
  };

  return {
    calls,
    order,
    queryRunner: queryRunner as unknown as Cycle01SyntheticMigrationQueryRunner,
    source: source as unknown as Cycle01SyntheticMigrationDataSource,
    migrationExecutor: migrationExecutor as Cycle01SyntheticMigrationExecutor,
    rawQueryRunner: queryRunner,
    rawSource: source,
    rawMigrationExecutor: migrationExecutor,
  };
}

function dependenciesFor(
  fake: ReturnType<typeof fakeDataSource>,
  createDataSource = jest.fn((_options: DataSourceOptions) => fake.source),
) {
  return {
    createDataSource,
    createMigrationExecutor: jest.fn(() => fake.migrationExecutor),
    verifyDockerTarget: jest.fn(async () => undefined),
  };
}

describe('Cycle 01 synthetic migration runner', () => {
  it('counts the marker table as the only permitted pre-existing relation and excludes its indexes', () => {
    expect(CYCLE01_DATABASE_PREFLIGHT_SQL).toContain("to_regclass('public.movy_cycle01_clone_identity') IS NOT NULL");
    expect(CYCLE01_DATABASE_PREFLIGHT_SQL).toContain("marker_table.relname = 'movy_cycle01_clone_identity'");
  });

  it('accepts only the dedicated loopback target and explicit UUID v4', () => {
    expect(assertCycle01SyntheticMigrationEnvironment(environment())).toEqual({
      databaseUrl: validUrl,
      cloneId: validCloneId,
    });
  });

  it.each([
    ['host', 'postgresql://movy_test:pw@192.0.2.10:55433/movy_test'],
    ['port', 'postgresql://movy_test:pw@127.0.0.1:5432/movy_test'],
    ['database', 'postgresql://movy_test:pw@127.0.0.1:55433/movy_dev'],
    ['user', 'postgresql://postgres:pw@127.0.0.1:55433/movy_test'],
    ['missing password', 'postgresql://movy_test@127.0.0.1:55433/movy_test'],
    ['SSL or query override', 'postgresql://movy_test:pw@127.0.0.1:55433/movy_test?sslmode=require'],
    ['fragment override', 'postgresql://movy_test:pw@127.0.0.1:55433/movy_test#target'],
  ])('rejects invalid destination (%s)', (_label, databaseUrl) => {
    expect(() => assertCycle01SyntheticMigrationEnvironment(environment({
      MOVY_CYCLE01_DATABASE_URL: databaseUrl,
    }))).toThrow(Cycle01SyntheticMigrationError);
  });

  it('rejects missing URL or invalid, non-v4 UUID confirmation', () => {
    expect(() => assertCycle01SyntheticMigrationEnvironment(environment({
      MOVY_CYCLE01_DATABASE_URL: undefined,
    }))).toThrow(Cycle01SyntheticMigrationError);
    expect(() => assertCycle01SyntheticMigrationEnvironment(environment({
      MOVY_CYCLE01_CLONE_ID: '8e2d54fb-a14d-1ad4-b984-25ed541e7810',
    }))).toThrow(Cycle01SyntheticMigrationError);
  });

  it.each([
    'DATABASE_URL',
    'MOVY_TEST_DATABASE_URL',
    'MOVY_TEST_REDIS_URL',
    'REDIS_URL',
    'REDIS_HOST',
    'PGHOST',
    'PGPASSWORD',
    'POSTGRES_PASSWORD',
    'DATABASE_SSL',
    'DATABASE_POOL_SIZE',
    'DOTENV_CONFIG_PATH',
    'TYPEORM_CONNECTION',
    'NODE_OPTIONS',
    'MOVY_CYCLE01_RUN_HTTP',
  ])('rejects conflicting environment key %s even when empty', (key) => {
    expect(() => assertCycle01SyntheticMigrationEnvironment(environment({ [key]: '' })))
      .toThrow(Cycle01SyntheticMigrationError);
  });

  it('builds a fixed DataSource with only the reviewed registry and no automatic schema changes', () => {
    const options = createCycle01SyntheticMigrationOptions(environment());
    expect(options).toMatchObject({
      type: 'postgres',
      url: validUrl,
      ssl: false,
      synchronize: false,
      migrationsRun: false,
      migrationsTransactionMode: 'all',
      migrationsTableName: 'migrations',
      entities: [],
      extra: { max: 1, connectionTimeoutMillis: 5000 },
    });
    expect(options.migrations).toEqual(DATABASE_MIGRATIONS);
  });

  it('rejects a missing, extra, duplicated, or reordered migration', () => {
    const migrations = DATABASE_MIGRATIONS as readonly Cycle01SyntheticMigrationClass[];
    expect(() => assertCycle01SyntheticMigrationRegistry(migrations)).not.toThrow();
    expect(() => assertCycle01SyntheticMigrationRegistry(migrations.slice(0, 4))).toThrow(Cycle01SyntheticMigrationError);
    expect(() => assertCycle01SyntheticMigrationRegistry([...migrations, migrations[0]!])).toThrow(Cycle01SyntheticMigrationError);
    expect(() => assertCycle01SyntheticMigrationRegistry([...migrations].reverse())).toThrow(Cycle01SyntheticMigrationError);
    const alteredTimestamp = class InitialPlatformFoundation1795564800001 {} as unknown as Cycle01SyntheticMigrationClass;
    expect(() => assertCycle01SyntheticMigrationRegistry([alteredTimestamp, ...migrations.slice(1)])).toThrow(
      Cycle01SyntheticMigrationError,
    );
  });

  it('accepts an empty application schema with only the PostGIS extension objects', () => {
    expect(() => assertCycle01SyntheticDatabaseEmpty([preflightRow()])).not.toThrow();
  });

  it('allows only the exact clone marker as the sole non-extension object before migration', () => {
    expect(() => assertCycle01SyntheticDatabaseEmpty([preflightRow({ marker_table_exists: true })], 'present'))
      .not.toThrow();
    expect(() => assertCycle01SyntheticDatabaseEmpty([preflightRow()], 'present'))
      .toThrow(Cycle01SyntheticMigrationError);
    expect(() => assertCycle01SyntheticDatabaseEmpty([preflightRow({ marker_table_exists: true })], 'absent'))
      .toThrow(Cycle01SyntheticMigrationError);
  });

  it.each([
    [{ migrations_table_exists: true }],
    [{ can_create_in_database: false }],
    [{ can_create_in_public: false }],
    [{ non_extension_relation_count: 1 }],
    [{ non_extension_schema_count: 1 }],
    [{ non_extension_function_count: 1 }],
    [{ non_extension_type_count: 1 }],
    [{ large_object_count: 1 }],
    [{ postgis_available_version: null }],
    [{ postgis_installed_version: '3.6.0' }],
    [{ postgis_installed_version: null, is_superuser: false }],
    [{ extensions: ['unreviewed_extension'] }],
    [{ current_user: 'postgres' }],
    [{ current_database: 'postgres' }],
    [{ current_schema: 'other' }],
    [{ server_address: '203.0.113.10' }],
    [{ ssl_enabled: true }],
  ])('rejects a non-empty or mismatched preflight state', (override) => {
    expect(() => assertCycle01SyntheticDatabaseEmpty([preflightRow(override)]))
      .toThrow(Cycle01SyntheticMigrationError);
  });

  it('runs precisely the five pending migrations inside one locked all-mode transaction', async () => {
    const fake = fakeDataSource();
    const dependencies = dependenciesFor(fake);
    await expect(runCycle01SyntheticMigrations(environment(), dependencies))
      .resolves.toEqual(expectedHistory.map(({ name }) => name));

    expect(dependencies.createDataSource).toHaveBeenCalledTimes(1);
    expect(fake.rawSource.createQueryRunner).toHaveBeenCalledTimes(1);
    expect(fake.rawQueryRunner.startTransaction).toHaveBeenCalledTimes(1);
    expect(fake.rawQueryRunner.commitTransaction).toHaveBeenCalledTimes(1);
    expect(fake.rawQueryRunner.rollbackTransaction).not.toHaveBeenCalled();
    expect(fake.rawMigrationExecutor.getPendingMigrations).toHaveBeenCalledTimes(1);
    expect(fake.rawMigrationExecutor.executePendingMigrations).toHaveBeenCalledTimes(1);
    expect(fake.rawMigrationExecutor.transaction).toBe('all');
    expect(fake.rawQueryRunner.release).toHaveBeenCalledTimes(1);
    expect(fake.rawSource.destroy).toHaveBeenCalledTimes(1);
    expect(fake.order.indexOf('lock')).toBeLessThan(fake.order.indexOf('preflight'));
    expect(fake.order.indexOf('preflight')).toBeLessThan(fake.order.indexOf('pending'));
    expect(fake.order.indexOf('marker-controls')).toBeLessThan(fake.order.indexOf('pending'));
    expect(fake.order.indexOf('pending')).toBeLessThan(fake.order.indexOf('migrations'));
    expect(fake.order.indexOf('migrations')).toBeLessThan(fake.order.indexOf('history'));
    expect(fake.order.indexOf('history')).toBeLessThan(fake.order.indexOf('commit'));
    expect(fake.order.lastIndexOf('marker-controls')).toBeGreaterThan(fake.order.indexOf('history'));
    expect(fake.calls.every((sql) => sql.trimStart().startsWith('SELECT'))).toBe(true);
    expect(fake.calls.some((sql) => sql.includes('movy_cycle01_clone_identity'))).toBe(true);
    expect(fake.calls.join('\n')).not.toContain('CREATE TABLE');
    expect(dependencies.verifyDockerTarget).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid environment before creating the DataSource', async () => {
    const fake = fakeDataSource();
    const dependencies = dependenciesFor(fake);
    await expect(runCycle01SyntheticMigrations(environment({
      DATABASE_URL: 'postgresql://not-used',
    }), dependencies)).rejects.toThrow(Cycle01SyntheticMigrationError);
    expect(dependencies.createDataSource).not.toHaveBeenCalled();
    expect(dependencies.verifyDockerTarget).not.toHaveBeenCalled();
  });

  it('requires an exact Docker target verification before creating the DataSource', async () => {
    const fake = fakeDataSource();
    const dependencies = dependenciesFor(fake);
    dependencies.verifyDockerTarget.mockRejectedValueOnce(new Error('wrong published target'));
    await expect(runCycle01SyntheticMigrations(environment(), dependencies))
      .rejects.toThrow();
    expect(dependencies.createDataSource).not.toHaveBeenCalled();
  });

  it('does not request a migration executor when the preflight finds existing application objects', async () => {
    const fake = fakeDataSource({ preflight: [preflightRow({ non_extension_relation_count: 1 })] });
    const dependencies = dependenciesFor(fake);
    await expect(runCycle01SyntheticMigrations(environment(), dependencies))
      .rejects.toThrow(Cycle01SyntheticMigrationError);
    expect(dependencies.createMigrationExecutor).not.toHaveBeenCalled();
    expect(fake.rawMigrationExecutor.executePendingMigrations).not.toHaveBeenCalled();
    expect(fake.rawQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(fake.rawQueryRunner.commitTransaction).not.toHaveBeenCalled();
  });

  it('fails closed when another migration runner holds the advisory lock', async () => {
    const fake = fakeDataSource({ lockAcquired: false });
    const dependencies = dependenciesFor(fake);
    await expect(runCycle01SyntheticMigrations(environment(), dependencies))
      .rejects.toThrow('Another MOVY schema migration currently holds the migration lock');
    expect(fake.rawSource.createQueryRunner).toHaveBeenCalledTimes(1);
    expect(fake.rawMigrationExecutor.executePendingMigrations).not.toHaveBeenCalled();
    expect(fake.rawQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('rejects any pending sequence that differs from the exact five before application', async () => {
    const fake = fakeDataSource({ pending: expectedHistory.slice(0, 4).map(({ name }) => ({ name })) });
    const dependencies = dependenciesFor(fake);
    await expect(runCycle01SyntheticMigrations(environment(), dependencies))
      .rejects.toThrow(Cycle01SyntheticMigrationError);
    expect(fake.rawMigrationExecutor.executePendingMigrations).not.toHaveBeenCalled();
    expect(fake.rawQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('rolls back when the committed history candidate differs from the reviewed list', async () => {
    const fake = fakeDataSource({ history: expectedHistory.slice(0, 4) });
    const dependencies = dependenciesFor(fake);
    await expect(runCycle01SyntheticMigrations(environment(), dependencies))
      .rejects.toThrow(Cycle01SyntheticMigrationError);
    expect(fake.rawQueryRunner.commitTransaction).not.toHaveBeenCalled();
    expect(fake.rawQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('rolls back when PostGIS postconditions do not match before commit', async () => {
    const fake = fakeDataSource({ installedPostgisVersion: '3.6.0' });
    const dependencies = dependenciesFor(fake);
    await expect(runCycle01SyntheticMigrations(environment(), dependencies))
      .rejects.toThrow(Cycle01SyntheticMigrationError);
    expect(fake.rawQueryRunner.commitTransaction).not.toHaveBeenCalled();
    expect(fake.rawQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('rejects when the migration executor does not return exactly the five applied names', async () => {
    const fake = fakeDataSource({ applied: expectedHistory.slice(0, 4).map(({ name }) => ({ name })) });
    const dependencies = dependenciesFor(fake);
    await expect(runCycle01SyntheticMigrations(environment(), dependencies))
      .rejects.toThrow(Cycle01SyntheticMigrationError);
    expect(fake.rawQueryRunner.commitTransaction).not.toHaveBeenCalled();
    expect(fake.rawQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('sanitizes migration failures and rolls the whole transaction back', async () => {
    const fake = fakeDataSource();
    fake.rawMigrationExecutor.executePendingMigrations.mockRejectedValueOnce(new Error(validUrl));
    const dependencies = dependenciesFor(fake);
    await expect(runCycle01SyntheticMigrations(environment(), dependencies))
      .rejects.toThrow('Cycle 01 migration failed; do not reuse this database without review.');
    expect(fake.rawQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(fake.rawQueryRunner.commitTransaction).not.toHaveBeenCalled();
  });

  it('does not report success when commit leaves the transaction active', async () => {
    const fake = fakeDataSource({ commitLeavesActive: true });
    await expect(runCycle01SyntheticMigrations(environment(), dependenciesFor(fake)))
      .rejects.toThrow('migration transaction commit was not confirmed');
    expect(fake.rawQueryRunner.commitTransaction).toHaveBeenCalledTimes(1);
    expect(fake.rawQueryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('fails closed when rollback returns without ending the transaction', async () => {
    const fake = fakeDataSource({
      preflight: [preflightRow({ non_extension_relation_count: 1 })],
      rollbackLeavesActive: true,
    });
    await expect(runCycle01SyntheticMigrations(environment(), dependenciesFor(fake)))
      .rejects.toThrow('rollback or connection cleanup was not confirmed');
  });

  it('fails closed when cleanup cannot be confirmed', async () => {
    const fake = fakeDataSource({ destroyError: new Error(validUrl) });
    const dependencies = dependenciesFor(fake);
    await expect(runCycle01SyntheticMigrations(environment(), dependencies))
      .rejects.toThrow('connection cleanup was not confirmed');
  });

  it('never creates the clone identity marker', async () => {
    const fake = fakeDataSource();
    await runCycle01SyntheticMigrations(environment(), dependenciesFor(fake));
    expect(fake.calls.every((sql) => sql.trimStart().startsWith('SELECT'))).toBe(true);
    expect(fake.calls.join('\n')).not.toContain('CREATE TABLE');
  });
});
