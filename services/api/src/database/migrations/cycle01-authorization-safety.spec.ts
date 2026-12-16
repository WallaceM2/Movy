import { describe, expect, it } from '@jest/globals';
import type { DataSource } from 'typeorm';
import {
  assertCycle01DataSourceConfiguration,
  assertCycle01DatabaseReady,
  createCycle01DataSourceOptions,
  parseCycle01DatabaseUrl,
  parseCycle01CloneId,
  CYCLE01_CONNECTION_TIMEOUT_MS,
  type Cycle01MigrationRecord,
} from './cycle01-authorization-safety.js';
import {
  cleanupTrackedSyntheticUsers,
  insertTrackedSyntheticUser,
  type Cycle01FixtureQuery,
} from '../../../test/cycle01-authorization-fixtures.js';

const validUrl = 'postgresql://movy_test:synthetic-temporary-credential@127.0.0.1:55433/movy_test';
const validCloneId = '3a96b0c2-9ce7-4d11-86af-44d6b45f2c08';

function testEnvironment(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return { MOVY_CYCLE01_DATABASE_URL: validUrl, MOVY_CYCLE01_CLONE_ID: validCloneId, ...overrides };
}

function validOptions(url = validUrl): Record<string, unknown> {
  return {
    type: 'postgres',
    url,
    ssl: false,
    synchronize: false,
    migrationsRun: false,
    migrations: [],
    entities: [],
    extra: { max: 1, connectionTimeoutMillis: CYCLE01_CONNECTION_TIMEOUT_MS },
  };
}

const expectedColumns = [
  ['users', 'id', 'uuid', 'uuid', 'NO'],
  ['users', 'email', 'character varying', 'varchar', 'NO'],
  ['users', 'password_hash', 'character varying', 'varchar', 'NO'],
  ['users', 'status', 'USER-DEFINED', 'user_status', 'NO'],
  ['user_profiles', 'id', 'uuid', 'uuid', 'NO'],
  ['user_profiles', 'user_id', 'uuid', 'uuid', 'NO'],
  ['user_profiles', 'profile_kind', 'USER-DEFINED', 'profile_kind', 'NO'],
  ['roles', 'id', 'uuid', 'uuid', 'NO'],
  ['roles', 'code', 'character varying', 'varchar', 'NO'],
  ['roles', 'active', 'boolean', 'bool', 'NO'],
  ['permissions', 'id', 'uuid', 'uuid', 'NO'],
  ['permissions', 'code', 'character varying', 'varchar', 'NO'],
  ['user_roles', 'user_id', 'uuid', 'uuid', 'NO'],
  ['user_roles', 'role_id', 'uuid', 'uuid', 'NO'],
  ['role_permissions', 'role_id', 'uuid', 'uuid', 'NO'],
  ['role_permissions', 'permission_id', 'uuid', 'uuid', 'NO'],
  ['auth_sessions', 'id', 'uuid', 'uuid', 'NO'],
  ['auth_sessions', 'user_id', 'uuid', 'uuid', 'NO'],
  ['auth_sessions', 'family_id', 'uuid', 'uuid', 'NO'],
  ['auth_sessions', 'expires_at', 'timestamp with time zone', 'timestamptz', 'NO'],
  ['auth_sessions', 'revoked_at', 'timestamp with time zone', 'timestamptz', 'YES'],
  ['migrations', 'name', 'character varying', 'varchar', 'NO'],
  ['migrations', 'timestamp', 'bigint', 'int8', 'NO'],
].map(([table_name, column_name, data_type, udt_name, is_nullable]) => ({
  table_name, column_name, data_type, udt_name, is_nullable,
}));

const expectedConstraints = [
  ['users', 'PRIMARY KEY (id)'],
  ['user_profiles', 'PRIMARY KEY (id)'],
  ['user_profiles', 'UNIQUE (user_id)'],
  ['user_profiles', 'FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE'],
  ['roles', 'PRIMARY KEY (id)'],
  ['roles', 'UNIQUE (code)'],
  ['permissions', 'PRIMARY KEY (id)'],
  ['permissions', 'UNIQUE (code)'],
  ['user_roles', 'PRIMARY KEY (user_id, role_id)'],
  ['user_roles', 'FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE'],
  ['user_roles', 'FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE RESTRICT'],
  ['role_permissions', 'PRIMARY KEY (role_id, permission_id)'],
  ['role_permissions', 'FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE'],
  ['role_permissions', 'FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE RESTRICT'],
  ['auth_sessions', 'PRIMARY KEY (id)'],
  ['auth_sessions', 'FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE'],
].map(([table_name, definition]) => ({ table_name, definition, validated: true }));

const privilegeNames = [
  'users_select', 'users_insert', 'users_delete',
  'user_profiles_select', 'user_profiles_insert', 'user_profiles_delete',
  'roles_select', 'permissions_select',
  'user_roles_select', 'user_roles_insert', 'user_roles_delete',
  'role_permissions_select',
  'auth_sessions_select', 'auth_sessions_insert', 'auth_sessions_delete',
  'migrations_select',
];

const validHistory: Cycle01MigrationRecord[] = [
  { name: 'InitialPlatformFoundation1795564800000', timestamp: '1795564800000' },
  { name: 'OutboxQueueReconciliation1795651200000', timestamp: '1795651200000' },
  { name: 'PassengerProfileUpdatedAt1795737600000', timestamp: '1795737600000' },
  { name: 'DriverVehicles1795824000000', timestamp: '1795824000000' },
  { name: 'VehicleDocuments1795910400000', timestamp: '1795910400000' },
];

const validIdentity = {
  current_user: 'movy_test',
  current_database: 'movy_test',
  current_schema: 'public',
  server_address: '172.22.0.4',
  server_port: 5432,
  ssl_enabled: false,
  migrations_table_exists: true,
};

interface FakeOverrides {
  identity?: Record<string, unknown>;
  columns?: Array<Record<string, unknown>>;
  constraints?: Array<Record<string, unknown>>;
  privileges?: Record<string, boolean>;
  history?: Cycle01MigrationRecord[];
  markerRows?: Array<{ singleton?: boolean; clone_id: string }>;
}

function fakeDataSource(overrides: FakeOverrides = {}) {
  const calls: string[] = [];
  const options = createCycle01DataSourceOptions(testEnvironment());
  const query = async (sql: string): Promise<unknown> => {
    calls.push(sql);
    if (sql.includes('current_user::text')) return [overrides.identity ?? validIdentity];
    if (sql.includes('information_schema.columns') && sql.includes('movy_cycle01_clone_identity')) return [
      { column_name: 'singleton', data_type: 'boolean', udt_name: 'bool', is_nullable: 'NO' },
      { column_name: 'clone_id', data_type: 'uuid', udt_name: 'uuid', is_nullable: 'NO' },
    ];
    if (sql.includes('pg_get_constraintdef') && sql.includes('movy_cycle01_clone_identity')) return [
      { contype: 'c', definition: 'CHECK (singleton)', validated: true },
      { contype: 'p', definition: 'PRIMARY KEY (singleton)', validated: true },
      { contype: 'u', definition: 'UNIQUE (clone_id)', validated: true },
    ];
    if (sql.includes('SELECT singleton, clone_id::text')) {
      return (overrides.markerRows ?? [{ clone_id: validCloneId }]).map((row) => ({ singleton: row.singleton ?? true, clone_id: row.clone_id }));
    }
    if (sql.includes('pg_get_userbyid')) return [{ owner_matches: true, user_trigger_count: 0, index_count: 2, rule_count: 0, row_security_enabled: false, force_row_security: false }];
    if (sql.includes('information_schema.columns')) return overrides.columns ?? expectedColumns;
    if (sql.includes('pg_get_constraintdef')) return overrides.constraints ?? expectedConstraints;
    if (sql.includes('has_table_privilege')) {
      return [overrides.privileges ?? Object.fromEntries(privilegeNames.map((name) => [name, true]))];
    }
    if (sql.includes('ORDER BY "timestamp"')) return overrides.history ?? validHistory;
    throw new Error('Unexpected diagnostic query in unit fixture.');
  };
  return {
    calls,
    source: { options, query } as unknown as Pick<DataSource, 'options' | 'query'>,
  };
}

describe('Cycle 01 authorization target and database preflight', () => {
  it('accepts only the process-provided temporary target and disables automatic schema changes', () => {
    expect(parseCycle01DatabaseUrl(validUrl)).toBe(validUrl);
    const options = createCycle01DataSourceOptions(testEnvironment());
    expect(options).toMatchObject({
      type: 'postgres',
      url: validUrl,
      ssl: false,
      synchronize: false,
      migrationsRun: false,
      migrations: [],
      entities: [],
      extra: { max: 1, connectionTimeoutMillis: CYCLE01_CONNECTION_TIMEOUT_MS },
    });
    expect(options.extra).toEqual({ max: 1, connectionTimeoutMillis: 5_000 });
    expect(parseCycle01CloneId(validCloneId.toUpperCase())).toBe(validCloneId);
  });

  it('requires a process-only UUID clone marker before DataSource creation', () => {
    expect(() => createCycle01DataSourceOptions(testEnvironment({ MOVY_CYCLE01_CLONE_ID: undefined }))).toThrow(/MOVY_CYCLE01_CLONE_ID/);
    expect(() => parseCycle01CloneId('shared-environment')).toThrow(/MOVY_CYCLE01_CLONE_ID/);
  });

  it('rejects absent credentials, shared destinations, alternate hosts, and URL overrides', () => {
    const invalidUrls = [
      undefined,
      '',
      'postgresql://movy_test@127.0.0.1:55433/movy_test',
      'postgresql://movy_test:secret@localhost:55433/movy_test',
      'postgresql://movy_test:secret@10.0.0.2:55433/movy_test',
      'postgresql://movy_test:secret@127.0.0.1:55432/movy_test',
      'postgresql://movy_test:secret@127.0.0.1:5432/movy_test',
      'postgresql://movy_test:secret@127.0.0.1:55433/movy_dev',
      'postgresql://postgres:secret@127.0.0.1:55433/movy_test',
      'postgresql://movy_test:secret@127.0.0.1:55433/movy_test?sslmode=require',
      'postgresql://movy_test:secret@127.0.0.1:55433/movy_test?options=-c%20search_path=public',
      'postgresql://movy_test:secret@127.0.0.1:55433/movy_test#fragment',
    ];
    for (const url of invalidUrls) {
      expect(() => parseCycle01DatabaseUrl(url)).toThrow();
    }
  });

  it('rejects effective connection overrides and shared process URLs', () => {
    const valid = validOptions();
    const connectionOverrides: Array<[string, unknown]> = [
      ['host', '127.0.0.1'],
      ['port', 55433],
      ['username', 'movy_test'],
      ['database', 'movy_test'],
      ['password', 'secret'],
      ['socketPath', '/tmp/postgres.sock'],
    ];
    for (const [name, value] of connectionOverrides) {
      expect(() => assertCycle01DataSourceConfiguration(
        { ...valid, [name]: value },
        testEnvironment(),
      )).toThrow();
    }

    expect(() => assertCycle01DataSourceConfiguration(
      valid,
      testEnvironment({ DATABASE_URL: 'postgresql://postgres:secret@127.0.0.1:5432/movy_dev' }),
    )).toThrow();
    expect(() => assertCycle01DataSourceConfiguration(
      valid,
      testEnvironment({ MOVY_TEST_DATABASE_URL: 'shared-target' }),
    )).toThrow();
    expect(() => assertCycle01DataSourceConfiguration(
      valid,
      testEnvironment({ PGHOSTADDR: '203.0.113.4' }),
    )).toThrow();
  });

  it('rejects SSL, extra URL parameters, automatic migrations, synchronize, and nonempty registries', () => {
    const valid = validOptions();
    const invalidOptions = [
      { ...valid, ssl: true },
      { ...valid, url: validUrl + '?sslmode=disable' },
      { ...valid, migrationsRun: true },
      { ...valid, synchronize: true },
      { ...valid, migrations: [class UnauthorizedMigration {}] },
      { ...valid, extra: { max: 1, host: 'remote' } },
      { ...valid, extra: { max: 2 } },
      { ...valid, extra: { max: 1 } },
      { ...valid, extra: { max: 1, connectionTimeoutMillis: 1 } },
    ];
    for (const options of invalidOptions) {
      expect(() => assertCycle01DataSourceConfiguration(options, testEnvironment())).toThrow();
    }
  });

  it('validates server identity and allows an internal address behind local port mapping', async () => {
    const fixture = fakeDataSource();
    await expect(assertCycle01DatabaseReady(fixture.source, testEnvironment())).resolves.toMatchObject({
      database: 'movy_test',
      user: 'movy_test',
      schema: 'public',
      serverAddress: '172.22.0.4',
      serverPort: 5432,
      sslEnabled: false,
      cloneId: validCloneId,
      migrations: validHistory,
    });
    expect(fixture.calls.every((sql) => /^\s*SELECT\b/i.test(sql))).toBe(true);
    expect(fixture.calls.some((sql) => /^\s*(?:INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE)\b/i.test(sql))).toBe(false);
  });

  it('rejects a shared database with matching logical identity when its unique clone marker is absent or different', async () => {
    for (const markerRows of [
      [],
      [{ clone_id: 'e2d8b4a1-391e-471e-9257-c0130c9f9272' }],
      [
        { clone_id: validCloneId },
        { clone_id: 'e2d8b4a1-391e-471e-9257-c0130c9f9272' },
      ],
    ]) {
      const fixture = fakeDataSource({ markerRows });
      await expect(assertCycle01DatabaseReady(fixture.source, testEnvironment())).rejects.toThrow(/marker/i);
      expect(fixture.calls).toHaveLength(5);
      expect(fixture.calls.every((sql) => /^\s*SELECT\b/i.test(sql))).toBe(true);
    }
  });

  it('rejects a logical identity, SSL, or server endpoint that does not match the isolated target', async () => {
    for (const identity of [
      { ...validIdentity, current_database: 'movy_dev' },
      { ...validIdentity, current_user: 'postgres' },
      { ...validIdentity, current_schema: 'movy_test' },
      { ...validIdentity, ssl_enabled: true },
      { ...validIdentity, server_address: '8.8.8.8' },
      { ...validIdentity, server_port: null },
      { ...validIdentity, migrations_table_exists: false },
    ]) {
      const fixture = fakeDataSource({ identity });
      await expect(assertCycle01DatabaseReady(fixture.source, testEnvironment())).rejects.toThrow();
      expect(fixture.calls).toHaveLength(1);
    }
  });

  it('blocks missing or incompatible columns, constraints, privileges, and migration history', async () => {
    const missingColumn = expectedColumns.filter((row) => !(row.table_name === 'users' && row.column_name === 'status'));
    const wrongType = expectedColumns.map((row) => row.table_name === 'users' && row.column_name === 'id'
      ? { ...row, data_type: 'text' }
      : row);
    const missingConstraint = expectedConstraints.filter((row) => !(row.table_name === 'auth_sessions' && row.definition?.startsWith('FOREIGN KEY') === true));
    const insufficientPrivileges = { ...Object.fromEntries(privilegeNames.map((name) => [name, true])), users_insert: false };
    const incompleteHistory = validHistory.slice(0, 4);
    const unknownHistory = [...validHistory, { name: 'Unreviewed1796000000000', timestamp: '1796000000000' }];
    const reversedHistory = [...validHistory].reverse();

    for (const overrides of [
      { columns: missingColumn },
      { columns: wrongType },
      { constraints: missingConstraint },
      { privileges: insufficientPrivileges },
      { history: incompleteHistory },
      { history: unknownHistory },
      { history: reversedHistory },
    ]) {
      const fixture = fakeDataSource(overrides);
      await expect(assertCycle01DatabaseReady(fixture.source, testEnvironment())).rejects.toThrow();
      expect(fixture.calls.every((sql) => /^\s*SELECT\b/i.test(sql))).toBe(true);
    }
  });
});

describe('Cycle 01 fixture ownership and cleanup', () => {
  const collisionUserId = 'd9f69187-c677-4da8-8ed8-4f4d50ac9438';
  const syntheticUser = {
    id: collisionUserId,
    email: 'cycle01-fixture@example.invalid',
    passwordHash: 'test-only-hash',
  };

  it('does not schedule a colliding preexisting UUID for teardown', async () => {
    const preexistingIds = new Set([collisionUserId]);
    const calls: string[] = [];
    const query: Cycle01FixtureQuery = async (sql) => {
      calls.push(sql);
      if (sql.startsWith('INSERT INTO public.users')) {
        const error = new Error('duplicate key value violates unique constraint');
        Object.assign(error, { code: '23505' });
        throw error;
      }
      if (sql.startsWith('DELETE FROM public.users')) preexistingIds.delete(collisionUserId);
      return [];
    };
    const insertedUserIds: string[] = [];

    await expect(insertTrackedSyntheticUser(query, insertedUserIds, syntheticUser)).rejects.toMatchObject({ code: '23505' });
    await cleanupTrackedSyntheticUsers(query, insertedUserIds);

    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('RETURNING id::text AS id');
    expect(insertedUserIds).toEqual([]);
    expect(preexistingIds.has(collisionUserId)).toBe(true);
  });

  it('does not delete a UUID when the user INSERT fails before confirmation', async () => {
    const calls: string[] = [];
    const query: Cycle01FixtureQuery = async (sql) => {
      calls.push(sql);
      if (sql.startsWith('INSERT INTO public.users')) throw new Error('synthetic insert failure');
      return [];
    };
    const insertedUserIds: string[] = [];

    await expect(insertTrackedSyntheticUser(query, insertedUserIds, syntheticUser)).rejects.toThrow('synthetic insert failure');
    await cleanupTrackedSyntheticUsers(query, insertedUserIds);

    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('RETURNING id::text AS id');
    expect(insertedUserIds).toEqual([]);
  });

  it('tracks the confirmed RETURNING ID and deletes only that fixture', async () => {
    const preexistingId = 'e1fdd3c5-5e86-4a85-9b17-87659031ecab';
    const existingIds = new Set([preexistingId]);
    const calls: string[] = [];
    const query: Cycle01FixtureQuery = async (sql, parameters = []) => {
      calls.push(sql);
      if (sql.startsWith('INSERT INTO public.users')) {
        existingIds.add(collisionUserId);
        return [{ id: collisionUserId }];
      }
      if (sql.startsWith('DELETE FROM public.users')) {
        for (const id of parameters[0] as string[]) existingIds.delete(id);
        return [];
      }
      if (sql.startsWith('SELECT (SELECT count(*)')) {
        const tracked = parameters[0] as string[];
        return [{
          users: tracked.filter((id) => existingIds.has(id)).length,
          profiles: 0,
          sessions: 0,
          user_roles: 0,
        }];
      }
      throw new Error('Unexpected fixture query.');
    };
    const insertedUserIds: string[] = [];

    await insertTrackedSyntheticUser(query, insertedUserIds, syntheticUser);
    expect(insertedUserIds).toEqual([collisionUserId]);
    await cleanupTrackedSyntheticUsers(query, insertedUserIds);

    expect(existingIds.has(collisionUserId)).toBe(false);
    expect(existingIds.has(preexistingId)).toBe(true);
    expect(calls.filter((sql) => sql.startsWith('DELETE FROM public.users'))).toHaveLength(1);
  });
});
