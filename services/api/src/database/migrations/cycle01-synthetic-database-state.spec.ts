import { describe, expect, it } from '@jest/globals';
import {
  assertCycle01MarkerTableAndValue,
  assertCycle01SyntheticDatabaseState,
  CYCLE01_DATABASE_PREFLIGHT_SQL,
  type Cycle01DatabasePreflightRow,
} from './cycle01-synthetic-database-state.js';

const cloneId = '8e2d54fb-a14d-4ad4-b984-25ed541e7810';
function state(overrides: Partial<Cycle01DatabasePreflightRow> = {}): Cycle01DatabasePreflightRow {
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
function markerQuery(overrides: {
  columns?: Array<Record<string, unknown>>;
  constraints?: Array<Record<string, unknown>>;
  rows?: Array<Record<string, unknown>>;
  controls?: Array<Record<string, unknown>>;
} = {}) {
  return async (sql: string): Promise<unknown> => {
    if (sql.includes('information_schema.columns')) return overrides.columns ?? [
      { column_name: 'singleton', data_type: 'boolean', udt_name: 'bool', is_nullable: 'NO' },
      { column_name: 'clone_id', data_type: 'uuid', udt_name: 'uuid', is_nullable: 'NO' },
    ];
    if (sql.includes('pg_get_constraintdef')) return overrides.constraints ?? [
      { contype: 'c', definition: 'CHECK (singleton)', validated: true },
      { contype: 'p', definition: 'PRIMARY KEY (singleton)', validated: true },
      { contype: 'u', definition: 'UNIQUE (clone_id)', validated: true },
    ];
    if (sql.includes('SELECT singleton')) return overrides.rows ?? [{ singleton: true, clone_id: cloneId }];
    if (sql.includes('pg_get_userbyid')) return overrides.controls ?? [{ owner_matches: true, user_trigger_count: 0, index_count: 2, rule_count: 0, row_security_enabled: false, force_row_security: false }];
    throw new Error('Unexpected catalog query.');
  };
}

describe('Cycle 01 fresh database and identity marker schema contract', () => {
  it('accepts the expected empty state before marker creation and the same state with its marker', () => {
    expect(() => assertCycle01SyntheticDatabaseState([state()], 'absent')).not.toThrow();
    expect(() => assertCycle01SyntheticDatabaseState([state({ marker_table_exists: true })], 'present')).not.toThrow();
  });

  it('excludes only the marker table composite and array types from fresh-schema type counting', () => {
    expect(CYCLE01_DATABASE_PREFLIGHT_SQL).toContain('t.oid = marker_table.reltype');
    expect(CYCLE01_DATABASE_PREFLIGHT_SQL).toContain('marker_type.typarray');
  });

  it.each([
    ['existing marker when absent is required', state({ marker_table_exists: true }), 'absent'],
    ['missing marker when present is required', state(), 'present'],
    ['existing migrations history', state({ migrations_table_exists: true }), 'absent'],
    ['existing table beyond marker', state({ marker_table_exists: true, non_extension_relation_count: 1 }), 'present'],
    ['wrong database', state({ current_database: 'movy_dev' }), 'absent'],
    ['wrong role', state({ current_user: 'postgres' }), 'absent'],
    ['remote server', state({ server_address: '203.0.113.2' }), 'absent'],
    ['SSL enabled', state({ ssl_enabled: true }), 'absent'],
  ] as const)('rejects %s', (_label, row, markerMode) => {
    expect(() => assertCycle01SyntheticDatabaseState([row], markerMode)).toThrow();
  });

  it('accepts exactly one structurally valid owned marker row with no triggers', async () => {
    await expect(assertCycle01MarkerTableAndValue(markerQuery(), cloneId)).resolves.toBeUndefined();
  });

  it.each([
    ['wrong column type', { columns: [
      { column_name: 'singleton', data_type: 'boolean', udt_name: 'bool', is_nullable: 'NO' },
      { column_name: 'clone_id', data_type: 'text', udt_name: 'text', is_nullable: 'NO' },
    ] }],
    ['unexpected column', { columns: [
      { column_name: 'singleton', data_type: 'boolean', udt_name: 'bool', is_nullable: 'NO' },
      { column_name: 'clone_id', data_type: 'uuid', udt_name: 'uuid', is_nullable: 'NO' },
      { column_name: 'extra', data_type: 'text', udt_name: 'text', is_nullable: 'YES' },
    ] }],
    ['missing uniqueness constraint', { constraints: [
      { contype: 'c', definition: 'CHECK (singleton)', validated: true },
      { contype: 'p', definition: 'PRIMARY KEY (singleton)', validated: true },
    ] }],
    ['unvalidated constraint', { constraints: [
      { contype: 'c', definition: 'CHECK (singleton)', validated: true },
      { contype: 'p', definition: 'PRIMARY KEY (singleton)', validated: true },
      { contype: 'u', definition: 'UNIQUE (clone_id)', validated: false },
    ] }],
    ['wrong UUID', { rows: [{ singleton: true, clone_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }] }],
    ['duplicate marker rows', { rows: [{ singleton: true, clone_id: cloneId }, { singleton: true, clone_id: cloneId }] }],
    ['non-singleton row', { rows: [{ singleton: false, clone_id: cloneId }] }],
    ['additional user trigger', { controls: [{ owner_matches: true, user_trigger_count: 1, index_count: 2, rule_count: 0, row_security_enabled: false, force_row_security: false }] }],
    ['wrong owner', { controls: [{ owner_matches: false, user_trigger_count: 0, index_count: 2, rule_count: 0, row_security_enabled: false, force_row_security: false }] }],
    ['additional index', { controls: [{ owner_matches: true, user_trigger_count: 0, index_count: 3, rule_count: 0, row_security_enabled: false, force_row_security: false }] }],
  ])('rejects marker with %s', async (_label, overrides) => {
    await expect(assertCycle01MarkerTableAndValue(markerQuery(overrides), cloneId)).rejects.toThrow();
  });

  it('rejects a non-v4 UUID at the marker validator boundary', async () => {
    await expect(assertCycle01MarkerTableAndValue(markerQuery(), '8e2d54fb-a14d-1ad4-b984-25ed541e7810')).rejects.toThrow();
  });
});
