import { describe, expect, it, jest } from '@jest/globals';
import type { DataSourceOptions } from 'typeorm';
import { CYCLE01_DATABASE_TARGET } from './cycle01-database-target.js';
import {
  CYCLE01_MARKER_TABLE_DDL,
  Cycle01MarkerProvisionerError,
  provisionCycle01CloneMarker,
  type Cycle01MarkerProvisionerDataSource,
} from './cycle01-marker-provisioner.js';
import type { Cycle01DatabasePreflightRow } from './cycle01-synthetic-database-state.js';

const databaseUrl = 'postgresql://movy_test:temporary-cycle01-password@127.0.0.1:55433/movy_test';
const cloneId = '8e2d54fb-a14d-4ad4-b984-25ed541e7810';
const environment = (overrides: Record<string, string | undefined> = {}) => ({
  MOVY_CYCLE01_DATABASE_URL: databaseUrl,
  MOVY_CYCLE01_CLONE_ID: cloneId,
  ...overrides,
});
function validState(overrides: Partial<Cycle01DatabasePreflightRow> = {}): Cycle01DatabasePreflightRow {
  return {
    current_user: 'movy_test', current_database: 'movy_test', current_schema: 'public',
    server_address: '172.22.0.4', server_port: 5432, ssl_enabled: false, is_superuser: true,
    migrations_table_exists: false, marker_table_exists: false,
    can_create_in_database: true, can_create_in_public: true,
    non_extension_relation_count: 0, non_extension_schema_count: 0,
    non_extension_function_count: 0, non_extension_type_count: 0, extensions: ['postgis'],
    postgis_available_version: '3.7.0', postgis_installed_version: '3.7.0', large_object_count: 0,
    ...overrides,
  };
}

function fakeProvisioner(overrides: {
  state?: Cycle01DatabasePreflightRow;
  insertRows?: Array<{ singleton: boolean; clone_id: string }>;
  markerRows?: Array<{ singleton: boolean; clone_id: string }>;
  initializeError?: Error;
  queryErrorOn?: string;
  rollbackError?: Error;
  releaseError?: Error;
  destroyError?: Error;
} = {}) {
  const statements: string[] = [];
  const parameters: unknown[][] = [];
  const state = { initialized: false, transaction: false };
  const query = jest.fn(async (sql: string, values?: unknown[]): Promise<unknown> => {
    statements.push(sql);
    parameters.push(values ?? []);
    if (overrides.queryErrorOn && sql.includes(overrides.queryErrorOn)) throw new Error('synthetic query failure');
    if (sql.includes('set_config')) return [{ lock_timeout_enabled: true }];
    if (sql.includes('pg_try_advisory_xact_lock')) return [{ acquired: true }];
    if (sql.includes('to_regclass')) return [overrides.state ?? validState()];
    if (sql.startsWith('CREATE TABLE')) return [];
    if (sql.startsWith('INSERT INTO public.movy_cycle01_clone_identity')) {
      return overrides.insertRows ?? [{ singleton: true, clone_id: cloneId }];
    }
    if (sql.includes('information_schema.columns')) return [
      { column_name: 'singleton', data_type: 'boolean', udt_name: 'bool', is_nullable: 'NO' },
      { column_name: 'clone_id', data_type: 'uuid', udt_name: 'uuid', is_nullable: 'NO' },
    ];
    if (sql.includes('pg_get_constraintdef')) return [
      { contype: 'c', definition: 'CHECK (singleton)', validated: true },
      { contype: 'p', definition: 'PRIMARY KEY (singleton)', validated: true },
      { contype: 'u', definition: 'UNIQUE (clone_id)', validated: true },
    ];
    if (sql.includes('SELECT singleton, clone_id::text')) return overrides.markerRows ?? [{ singleton: true, clone_id: cloneId }];
    if (sql.includes('pg_get_userbyid')) return [{ owner_matches: true, user_trigger_count: 0, index_count: 2, rule_count: 0, row_security_enabled: false, force_row_security: false }];
    throw new Error('unexpected statement in test fake');
  });
  const runner = {
    get isTransactionActive() { return state.transaction; },
    connect: jest.fn(async () => undefined),
    release: jest.fn(async () => { if (overrides.releaseError) throw overrides.releaseError; }),
    startTransaction: jest.fn(async () => { state.transaction = true; }),
    commitTransaction: jest.fn(async () => { state.transaction = false; }),
    rollbackTransaction: jest.fn(async () => { if (overrides.rollbackError) throw overrides.rollbackError; state.transaction = false; }),
    query,
  };
  const dataSource = {
    get isInitialized() { return state.initialized; },
    initialize: jest.fn(async () => { if (overrides.initializeError) throw overrides.initializeError; state.initialized = true; }),
    destroy: jest.fn(async () => { if (overrides.destroyError) throw overrides.destroyError; state.initialized = false; }),
    createQueryRunner: jest.fn(() => runner),
  };
  const verifyDockerTarget = jest.fn(async () => undefined);
  const createDataSource = jest.fn((_options: DataSourceOptions) => dataSource);
  return {
    statements, parameters, runner, dataSource,
    dependencies: {
      verifyDockerTarget,
      createDataSource: createDataSource as unknown as (options: DataSourceOptions) => Cycle01MarkerProvisionerDataSource,
    },
    verifyDockerTarget,
    createDataSource,
    query,
  };
}

describe('Cycle 01 independent clone marker provisioner', () => {
  it('proves Docker target before connecting and provisions one verified marker transactionally', async () => {
    const fake = fakeProvisioner();
    await expect(provisionCycle01CloneMarker(environment(), fake.dependencies)).resolves.toBeUndefined();
    expect(fake.verifyDockerTarget).toHaveBeenCalledTimes(1);
    expect(fake.verifyDockerTarget.mock.invocationCallOrder[0]).toBeLessThan(fake.createDataSource.mock.invocationCallOrder[0]!);
    expect(fake.dataSource.initialize).toHaveBeenCalledTimes(1);
    expect(fake.runner.startTransaction).toHaveBeenCalledTimes(1);
    expect(fake.statements.filter((sql) => sql.startsWith('CREATE TABLE'))).toEqual([CYCLE01_MARKER_TABLE_DDL]);
    const inserts = fake.statements.filter((sql) => sql.startsWith('INSERT INTO public.movy_cycle01_clone_identity'));
    expect(inserts).toHaveLength(1);
    expect(fake.parameters[fake.statements.indexOf(inserts[0]!) ]).toEqual([cloneId]);
    expect(fake.runner.commitTransaction).toHaveBeenCalledTimes(1);
    expect(fake.runner.rollbackTransaction).not.toHaveBeenCalled();
    expect(fake.runner.release).toHaveBeenCalledTimes(1);
    expect(fake.dataSource.destroy).toHaveBeenCalledTimes(1);
    expect(fake.statements.some((sql) => /\b(?:INSERT|UPDATE|DELETE)\b/i.test(sql) && !sql.startsWith('INSERT INTO public.movy_cycle01_clone_identity'))).toBe(false);
  });

  it.each([
    ['wrong host', environment({ MOVY_CYCLE01_DATABASE_URL: 'postgresql://movy_test:pw@localhost:55433/movy_test' })],
    ['wrong database', environment({ MOVY_CYCLE01_DATABASE_URL: 'postgresql://movy_test:pw@127.0.0.1:55433/movy_dev' })],
    ['invalid UUID', environment({ MOVY_CYCLE01_CLONE_ID: 'not-a-v4' })],
    ['shared target override', environment({ DATABASE_URL: databaseUrl })],
  ])('rejects %s before Docker, DataSource, or database operations', async (_label, env) => {
    const fake = fakeProvisioner();
    await expect(provisionCycle01CloneMarker(env, fake.dependencies)).rejects.toBeInstanceOf(Cycle01MarkerProvisionerError);
    expect(fake.verifyDockerTarget).not.toHaveBeenCalled();
    expect(fake.createDataSource).not.toHaveBeenCalled();
  });

  it('rejects a missing or wrong Docker publication before creating a DataSource', async () => {
    const fake = fakeProvisioner();
    fake.verifyDockerTarget.mockRejectedValueOnce(new Error('target mismatch'));
    await expect(provisionCycle01CloneMarker(environment(), fake.dependencies)).rejects.toThrow(/Docker container/);
    expect(fake.createDataSource).not.toHaveBeenCalled();
  });

  it.each([
    ['preexisting marker table', { marker_table_exists: true }],
    ['preexisting migration history', { migrations_table_exists: true }],
    ['preexisting application relation', { non_extension_relation_count: 1 }],
    ['wrong database identity', { current_database: 'movy_dev' }],
    ['wrong role', { current_user: 'postgres' }],
    ['remote server address', { server_address: '203.0.113.17' }],
    ['SSL enabled', { ssl_enabled: true }],
  ])('refuses a non-fresh database (%s) without creating or inserting', async (_label, override) => {
    const fake = fakeProvisioner({ state: validState(override) });
    await expect(provisionCycle01CloneMarker(environment(), fake.dependencies)).rejects.toThrow();
    expect(fake.statements.some((sql) => sql.startsWith('CREATE TABLE'))).toBe(false);
    expect(fake.statements.some((sql) => sql.startsWith('INSERT INTO'))).toBe(false);
    expect(fake.runner.rollbackTransaction).toHaveBeenCalledTimes(1);
    expect(fake.runner.commitTransaction).not.toHaveBeenCalled();
  });

  it('rolls back if the insert does not return exactly the requested UUID', async () => {
    const fake = fakeProvisioner({ insertRows: [{ singleton: true, clone_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }] });
    await expect(provisionCycle01CloneMarker(environment(), fake.dependencies)).rejects.toThrow(/marker provision failed/);
    expect(fake.runner.commitTransaction).not.toHaveBeenCalled();
    expect(fake.runner.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('fails closed if marker shape, ownership, triggers, or row count diverge', async () => {
    const fake = fakeProvisioner({ markerRows: [] });
    await expect(provisionCycle01CloneMarker(environment(), fake.dependencies)).rejects.toThrow();
    expect(fake.runner.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('does not reveal URL or clone ID from database errors', async () => {
    const fake = fakeProvisioner({ queryErrorOn: 'pg_try_advisory_xact_lock' });
    await expect(provisionCycle01CloneMarker(environment(), fake.dependencies)).rejects.toThrow(/marker provision failed/);
    const error = await provisionCycle01CloneMarker(environment(), {
      ...fake.dependencies,
      verifyDockerTarget: jest.fn(async () => { throw new Error(databaseUrl + ' ' + cloneId); }),
    }).catch((caught: unknown) => caught);
    expect(String(error)).not.toContain(databaseUrl);
    expect(String(error)).not.toContain(cloneId);
  });

  it('uses the immutable dedicated database target', () => {
    expect(CYCLE01_DATABASE_TARGET).toEqual({ host: '127.0.0.1', port: 55433, database: 'movy_test', username: 'movy_test' });
  });
});
