import { isIP } from 'node:net';
import type { DataSource, DataSourceOptions } from 'typeorm';

export const CYCLE01_DATABASE_TARGET = Object.freeze({
  host: '127.0.0.1',
  port: 55433,
  database: 'movy_test',
  username: 'movy_test',
});

export const CYCLE01_CLONE_MARKER_TABLE = 'public.movy_cycle01_clone_identity';
export const CYCLE01_CLONE_MARKER_ENV = 'MOVY_CYCLE01_CLONE_ID';
export const CYCLE01_CONNECTION_TIMEOUT_MS = 5_000;
// Provisioning contract: after copying the source DB, create the marker table and insert one fresh UUID row on the clone only.

export interface Cycle01MigrationRecord {
  name: string;
  timestamp: string;
}

// The selected copy is the documented homologated movy_test after VehicleDocuments.
// Provisioning must write a fresh clone marker after copying; this checker never creates it.
export const CYCLE01_ALLOWED_MIGRATION_HISTORIES: readonly (readonly Cycle01MigrationRecord[])[] = [
  [
    { name: 'InitialPlatformFoundation1795564800000', timestamp: '1795564800000' },
    { name: 'OutboxQueueReconciliation1795651200000', timestamp: '1795651200000' },
    { name: 'PassengerProfileUpdatedAt1795737600000', timestamp: '1795737600000' },
    { name: 'DriverVehicles1795824000000', timestamp: '1795824000000' },
    { name: 'VehicleDocuments1795910400000', timestamp: '1795910400000' },
  ],
];

const SHARED_OR_AMBIENT_DATABASE_ENVIRONMENT = [
  'DATABASE_URL',
  'MOVY_TEST_DATABASE_URL',
  'MOVY_TEST_REDIS_URL',
  'REDIS_URL',
  'REDIS_HOST',
  'REDIS_PORT',
  'REDIS_DB',
  'PGHOST',
  'PGHOSTADDR',
  'PGPORT',
  'PGAPPNAME',
  'PGCONNECT_TIMEOUT',
  'PGDATABASE',
  'PGUSER',
  'PGPASSWORD',
  'PGPASSFILE',
  'PGSSLMODE',
  'PGSSLCERT',
  'PGSSLKEY',
  'PGSSLROOTCERT',
  'PGSSLCRL',
  'PGCHANNELBINDING',
  'PGTARGETSESSIONATTRS',
  'PGSERVICE',
  'PGSERVICEFILE',
  'PGOPTIONS',
  'NODE_OPTIONS',
  'DOTENV_CONFIG_PATH',
  'DOTENV_CONFIG_OVERRIDE',
] as const;

const REQUIRED_COLUMNS = [
  ['users', 'id', 'uuid', 'NO'],
  ['users', 'email', 'character varying', 'NO'],
  ['users', 'password_hash', 'character varying', 'NO'],
  ['users', 'status', 'USER-DEFINED', 'NO', 'user_status'],
  ['user_profiles', 'id', 'uuid', 'NO'],
  ['user_profiles', 'user_id', 'uuid', 'NO'],
  ['user_profiles', 'profile_kind', 'USER-DEFINED', 'NO', 'profile_kind'],
  ['roles', 'id', 'uuid', 'NO'],
  ['roles', 'code', 'character varying', 'NO'],
  ['roles', 'active', 'boolean', 'NO'],
  ['permissions', 'id', 'uuid', 'NO'],
  ['permissions', 'code', 'character varying', 'NO'],
  ['user_roles', 'user_id', 'uuid', 'NO'],
  ['user_roles', 'role_id', 'uuid', 'NO'],
  ['role_permissions', 'role_id', 'uuid', 'NO'],
  ['role_permissions', 'permission_id', 'uuid', 'NO'],
  ['auth_sessions', 'id', 'uuid', 'NO'],
  ['auth_sessions', 'user_id', 'uuid', 'NO'],
  ['auth_sessions', 'family_id', 'uuid', 'NO'],
  ['auth_sessions', 'expires_at', 'timestamp with time zone', 'NO'],
  ['auth_sessions', 'revoked_at', 'timestamp with time zone', 'YES'],
  ['migrations', 'name', 'character varying', 'NO'],
  ['migrations', 'timestamp', 'bigint', 'NO'],
] as const;

const REQUIRED_CONSTRAINTS = [
  ['users', 'primary key (id)'],
  ['user_profiles', 'primary key (id)'],
  ['user_profiles', 'unique (user_id)'],
  ['user_profiles', 'foreign key (user_id) references users(id) on delete cascade'],
  ['roles', 'primary key (id)'],
  ['roles', 'unique (code)'],
  ['permissions', 'primary key (id)'],
  ['permissions', 'unique (code)'],
  ['user_roles', 'primary key (user_id, role_id)'],
  ['user_roles', 'foreign key (user_id) references users(id) on delete cascade'],
  ['user_roles', 'foreign key (role_id) references roles(id) on delete restrict'],
  ['role_permissions', 'primary key (role_id, permission_id)'],
  ['role_permissions', 'foreign key (role_id) references roles(id) on delete cascade'],
  ['role_permissions', 'foreign key (permission_id) references permissions(id) on delete restrict'],
  ['auth_sessions', 'primary key (id)'],
  ['auth_sessions', 'foreign key (user_id) references users(id) on delete cascade'],
] as const;

const REQUIRED_PRIVILEGES = [
  'users_select',
  'users_insert',
  'users_delete',
  'user_profiles_select',
  'user_profiles_insert',
  'user_profiles_delete',
  'roles_select',
  'permissions_select',
  'user_roles_select',
  'user_roles_insert',
  'user_roles_delete',
  'role_permissions_select',
  'auth_sessions_select',
  'auth_sessions_insert',
  'auth_sessions_delete',
  'migrations_select',
] as const;

export class Cycle01AuthorizationSafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Cycle01AuthorizationSafetyError';
  }
}

export interface Cycle01DatabaseIdentity {
  database: string;
  user: string;
  schema: string;
  cloneId: string;
  serverAddress: string;
  serverPort: number;
  sslEnabled: false;
  migrations: Cycle01MigrationRecord[];
}

interface IdentityRow {
  current_user: string;
  current_database: string;
  current_schema: string | null;
  server_address: string | null;
  server_port: number | null;
  ssl_enabled: boolean | null;
  migrations_table_exists: boolean;
}

interface CloneMarkerRow {
  clone_id: string;
}

interface ColumnRow {
  table_name: string;
  column_name: string;
  data_type: string;
  udt_name: string;
  is_nullable: string;
}

interface ConstraintRow {
  table_name: string;
  definition: string;
  validated: boolean;
}

function reject(message: string): never {
  throw new Cycle01AuthorizationSafetyError(message);
}

export function parseCycle01CloneId(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    return reject('MOVY_CYCLE01_CLONE_ID must be the process-only UUID assigned to this temporary clone.');
  }
  return value.toLowerCase();
}

async function assertCycle01CloneMarker(
  dataSource: Pick<DataSource, 'query'>,
  expectedCloneId: string,
): Promise<void> {
  let rows: CloneMarkerRow[];
  try {
    rows = await dataSource.query(
      'SELECT clone_id::text AS clone_id FROM ' + CYCLE01_CLONE_MARKER_TABLE,
    ) as CloneMarkerRow[];
  } catch {
    reject('The dedicated Cycle 01 clone marker is missing or unreadable.');
  }

  if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.clone_id?.toLowerCase() !== expectedCloneId) {
    reject('PostgreSQL does not contain the unique marker assigned to this temporary Cycle 01 clone.');
  }
}

export function parseCycle01DatabaseUrl(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value !== value.trim()) {
    return reject('MOVY_CYCLE01_DATABASE_URL is required and must be a valid isolated PostgreSQL URL.');
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
    if (parsed.password.length === 0 || decodeURIComponent(parsed.password).length === 0) {
      return reject('MOVY_CYCLE01_DATABASE_URL must contain a temporary credential.');
    }
  } catch {
    return reject('MOVY_CYCLE01_DATABASE_URL is invalid or lacks a credential.');
  }

  if (
    (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:')
    || parsed.hostname !== CYCLE01_DATABASE_TARGET.host
    || parsed.port !== String(CYCLE01_DATABASE_TARGET.port)
    || parsed.username !== CYCLE01_DATABASE_TARGET.username
    || parsed.pathname !== '/' + CYCLE01_DATABASE_TARGET.database
    || value.includes('?')
    || value.includes('#')
    || parsed.search.length > 0
    || parsed.hash.length > 0
  ) {
    return reject('MOVY_CYCLE01_DATABASE_URL must target only 127.0.0.1:55433/movy_test as movy_test, without URL overrides.');
  }

  return value;
}

function assertNoSharedOrAmbientDatabaseEnvironment(environment: Record<string, string | undefined>): void {
  if (SHARED_OR_AMBIENT_DATABASE_ENVIRONMENT.some((key) => (environment[key] ?? '').length > 0)) {
    reject('Shared database, Redis, dotenv, or libpq environment overrides are not allowed in the Cycle 01 process.');
  }
}

export function assertCycle01DataSourceConfiguration(
  optionsValue: unknown,
  environment: Record<string, string | undefined> = process.env,
): void {
  assertNoSharedOrAmbientDatabaseEnvironment(environment);
  parseCycle01CloneId(environment[CYCLE01_CLONE_MARKER_ENV]);

  if (typeof optionsValue !== 'object' || optionsValue === null || Array.isArray(optionsValue)) {
    reject('Cycle 01 DataSource options are invalid.');
  }

  const options = optionsValue as Record<string, unknown>;
  const allowedKeys = new Set(['type', 'url', 'ssl', 'synchronize', 'migrationsRun', 'migrations', 'entities', 'extra']);
  if (Object.keys(options).some((key) => !allowedKeys.has(key))) {
    reject('Cycle 01 DataSource contains unsupported connection or schema options.');
  }
  if (options.type !== 'postgres') reject('Cycle 01 requires PostgreSQL.');
  const expectedUrl = parseCycle01DatabaseUrl(environment.MOVY_CYCLE01_DATABASE_URL);
  if (options.url !== expectedUrl) {
    reject('Cycle 01 DataSource URL must exactly match MOVY_CYCLE01_DATABASE_URL.');
  }
  if (options.ssl !== false) reject('Cycle 01 requires explicit PostgreSQL SSL disablement for the isolated local target.');
  if (options.synchronize !== false || options.migrationsRun !== false) {
    reject('Cycle 01 DataSource must disable synchronize and automatic migrations.');
  }
  if (!Array.isArray(options.migrations) || options.migrations.length !== 0) {
    reject('Cycle 01 DataSource must have an empty migration registry.');
  }
  if (!Array.isArray(options.entities) || options.entities.length !== 0) {
    reject('Cycle 01 DataSource must not register ORM entities.');
  }

  const extra = options.extra;
  if (
    typeof extra !== 'object'
    || extra === null
    || Array.isArray(extra)
    || Object.keys(extra).some((key) => key !== 'max' && key !== 'connectionTimeoutMillis')
    || (extra as Record<string, unknown>).max !== 1
    || (extra as Record<string, unknown>).connectionTimeoutMillis !== CYCLE01_CONNECTION_TIMEOUT_MS
  ) {
    reject('Cycle 01 DataSource pool options must use max: 1 and the reviewed connection timeout.');
  }
}

export function createCycle01DataSourceOptions(
  environment: Record<string, string | undefined> = process.env,
): DataSourceOptions {
  const options: DataSourceOptions = {
    type: 'postgres',
    url: parseCycle01DatabaseUrl(environment.MOVY_CYCLE01_DATABASE_URL),
    ssl: false,
    synchronize: false,
    migrationsRun: false,
    migrations: [],
    entities: [],
    extra: { max: 1, connectionTimeoutMillis: CYCLE01_CONNECTION_TIMEOUT_MS },
  };
  assertCycle01DataSourceConfiguration(options, environment);
  return options;
}

// The server endpoint may be an RFC1918 container address behind localhost port forwarding.
function isLocalServerAddress(address: string): boolean {
  const ipVersion = isIP(address);
  if (ipVersion === 4) {
    const octets = address.split('.').map(Number);
    const first = octets[0];
    const second = octets[1];
    if (first === undefined || second === undefined) return false;
    return first === 10
      || first === 127
      || (first === 172 && second >= 16 && second <= 31)
      || (first === 192 && second === 168)
      || (first === 169 && second === 254);
  }
  if (ipVersion !== 6) return false;

  const normalized = address.toLowerCase();
  if (normalized.startsWith('::ffff:')) return isLocalServerAddress(normalized.slice('::ffff:'.length));
  return normalized === '::1'
    || normalized.startsWith('fc')
    || normalized.startsWith('fd')
    || /^fe[89ab]/.test(normalized);
}

function assertCycle01MigrationHistory(actual: readonly Cycle01MigrationRecord[]): void {
  const compatible = CYCLE01_ALLOWED_MIGRATION_HISTORIES.some((expected) =>
    actual.length === expected.length
    && actual.every((migration, index) => {
      const expectedMigration = expected[index];
      return migration.name === expectedMigration?.name && migration.timestamp === expectedMigration.timestamp;
    }),
  );
  if (!compatible) reject('Cycle 01 database migration history is not one of the explicitly reviewed compatible sequences.');
}

function normalizeConstraint(definition: string): string {
  return definition.replace(/\s+/g, ' ').trim().toLowerCase();
}

async function readAndValidateSchema(dataSource: Pick<DataSource, 'query'>): Promise<void> {
  const columns = await dataSource.query(
    [
      'SELECT table_name, column_name, data_type, udt_name, is_nullable',
      'FROM information_schema.columns',
      'WHERE table_schema = $2 AND table_name = ANY($1::text[])',
    ].join('\n'),
    [['users', 'user_profiles', 'roles', 'permissions', 'user_roles', 'role_permissions', 'auth_sessions', 'migrations'], 'public'],
  ) as ColumnRow[];
  const columnMap = new Map(columns.map((column) => [
    column.table_name + '.' + column.column_name,
    column,
  ]));

  for (const [table, column, dataType, nullable, udtName] of REQUIRED_COLUMNS) {
    const found = columnMap.get(table + '.' + column);
    if (
      !found
      || found.data_type !== dataType
      || found.is_nullable !== nullable
      || (udtName !== undefined && found.udt_name !== udtName)
    ) {
      reject('Cycle 01 database schema is missing or incompatible at public.' + table + '.' + column + '.');
    }
  }

  const constraints = await dataSource.query(
    [
      'SELECT relation.relname AS table_name,',
      '       pg_catalog.pg_get_constraintdef(constraint_row.oid) AS definition,',
      '       constraint_row.convalidated AS validated',
      'FROM pg_catalog.pg_constraint AS constraint_row',
      'INNER JOIN pg_catalog.pg_class AS relation ON relation.oid = constraint_row.conrelid',
      'INNER JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = relation.relnamespace',
      'WHERE namespace.nspname = $2 AND relation.relname = ANY($1::text[])',
      "  AND constraint_row.contype IN ('p', 'f', 'u')",
    ].join('\n'),
    [['users', 'user_profiles', 'roles', 'permissions', 'user_roles', 'role_permissions', 'auth_sessions'], 'public'],
  ) as ConstraintRow[];
  const normalizedConstraints = constraints
    .filter((constraint) => constraint.validated)
    .map((constraint) => [constraint.table_name, normalizeConstraint(constraint.definition)] as const);

  for (const [table, requiredDefinition] of REQUIRED_CONSTRAINTS) {
    if (!normalizedConstraints.some(([name, definition]) => name === table && definition === requiredDefinition)) {
      reject('Cycle 01 database schema is missing a required constraint on public.' + table + '.');
    }
  }

  const privileges = await dataSource.query(
    [
      "SELECT has_table_privilege(current_user, 'public.users', 'SELECT') AS users_select,",
      "       has_table_privilege(current_user, 'public.users', 'INSERT') AS users_insert,",
      "       has_table_privilege(current_user, 'public.users', 'DELETE') AS users_delete,",
      "       has_table_privilege(current_user, 'public.user_profiles', 'SELECT') AS user_profiles_select,",
      "       has_table_privilege(current_user, 'public.user_profiles', 'INSERT') AS user_profiles_insert,",
      "       has_table_privilege(current_user, 'public.user_profiles', 'DELETE') AS user_profiles_delete,",
      "       has_table_privilege(current_user, 'public.roles', 'SELECT') AS roles_select,",
      "       has_table_privilege(current_user, 'public.permissions', 'SELECT') AS permissions_select,",
      "       has_table_privilege(current_user, 'public.user_roles', 'SELECT') AS user_roles_select,",
      "       has_table_privilege(current_user, 'public.user_roles', 'INSERT') AS user_roles_insert,",
      "       has_table_privilege(current_user, 'public.user_roles', 'DELETE') AS user_roles_delete,",
      "       has_table_privilege(current_user, 'public.role_permissions', 'SELECT') AS role_permissions_select,",
      "       has_table_privilege(current_user, 'public.auth_sessions', 'SELECT') AS auth_sessions_select,",
      "       has_table_privilege(current_user, 'public.auth_sessions', 'INSERT') AS auth_sessions_insert,",
      "       has_table_privilege(current_user, 'public.auth_sessions', 'DELETE') AS auth_sessions_delete,",
      "       has_table_privilege(current_user, 'public.migrations', 'SELECT') AS migrations_select",
    ].join('\n'),
  ) as Array<Record<string, boolean>>;
  const privilegeRow = privileges[0];
  if (!privilegeRow || REQUIRED_PRIVILEGES.some((privilege) => privilegeRow[privilege] !== true)) {
    reject('Cycle 01 database role lacks required read and synthetic-fixture cleanup privileges.');
  }
}

export async function assertCycle01DatabaseReady(
  dataSource: Pick<DataSource, 'options' | 'query'>,
  environment: Record<string, string | undefined> = process.env,
): Promise<Cycle01DatabaseIdentity> {
  assertCycle01DataSourceConfiguration(dataSource.options, environment);

  const identityRows = await dataSource.query(
    [
      'SELECT current_user::text AS current_user,',
      '       current_database()::text AS current_database,',
      '       current_schema()::text AS current_schema,',
      '       inet_server_addr()::text AS server_address,',
      '       inet_server_port() AS server_port,',
      '       (SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid = pg_backend_pid()) AS ssl_enabled,',
      "       to_regclass('public.migrations') IS NOT NULL AS migrations_table_exists",
    ].join('\n'),
  ) as IdentityRow[];
  const identity = identityRows[0];
  if (
    !identity
    || identity.current_user !== CYCLE01_DATABASE_TARGET.username
    || identity.current_database !== CYCLE01_DATABASE_TARGET.database
    || identity.current_schema !== 'public'
    || typeof identity.server_address !== 'string'
    || !isLocalServerAddress(identity.server_address)
    || !Number.isInteger(identity.server_port)
    || identity.server_port === null
    || identity.server_port < 1
    || identity.server_port > 65535
    || identity.ssl_enabled !== false
    || identity.migrations_table_exists !== true
  ) {
    reject('Connected PostgreSQL identity or server endpoint is not the isolated Cycle 01 target.');
  }

  const cloneId = parseCycle01CloneId(environment[CYCLE01_CLONE_MARKER_ENV]);
  await assertCycle01CloneMarker(dataSource, cloneId);

  await readAndValidateSchema(dataSource);
  const appliedRows = await dataSource.query(
    'SELECT name, "timestamp"::text AS timestamp FROM public.migrations ORDER BY "timestamp", name',
  ) as Cycle01MigrationRecord[];
  const migrations = appliedRows.map(({ name, timestamp }) => ({ name, timestamp: String(timestamp) }));
  assertCycle01MigrationHistory(migrations);

  return {
    database: identity.current_database,
    user: identity.current_user,
    schema: identity.current_schema,
    cloneId,
    serverAddress: identity.server_address,
    serverPort: identity.server_port,
    sslEnabled: false,
    migrations,
  };
}
