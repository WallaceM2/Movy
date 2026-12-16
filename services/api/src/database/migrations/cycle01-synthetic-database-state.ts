import { isIP } from 'node:net';
import { CYCLE01_DATABASE_TARGET, isCycle01CloneUuidV4 } from './cycle01-database-target.js';

export const CYCLE01_MARKER_TABLE = 'public.movy_cycle01_clone_identity';
export const CYCLE01_DATABASE_PREFLIGHT_SQL = [
  'SELECT current_user::text AS current_user,',
  '       current_database()::text AS current_database,',
  '       current_schema()::text AS current_schema,',
  '       inet_server_addr()::text AS server_address,',
  '       inet_server_port() AS server_port,',
  '       (SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid = pg_backend_pid()) AS ssl_enabled,',
  '       (SELECT rolsuper FROM pg_catalog.pg_roles WHERE rolname = current_user) AS is_superuser,',
  "       to_regclass('public.migrations') IS NOT NULL AS migrations_table_exists,",
  "       to_regclass('public.movy_cycle01_clone_identity') IS NOT NULL AS marker_table_exists,",
  '       has_database_privilege(current_user, current_database(), \'CREATE\') AS can_create_in_database,',
  "       has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_in_public,",
  '       (SELECT count(*)::int FROM pg_catalog.pg_class c',
  '        INNER JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace',
  "        WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')",
  "          AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'",
  "          AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f', 'i', 'I')",
  "          AND NOT (n.nspname = 'public' AND c.relname = 'movy_cycle01_clone_identity')",
  "          AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_index marker_index INNER JOIN pg_catalog.pg_class marker_table ON marker_table.oid = marker_index.indrelid INNER JOIN pg_catalog.pg_namespace marker_namespace ON marker_namespace.oid = marker_table.relnamespace WHERE marker_namespace.nspname = 'public' AND marker_table.relname = 'movy_cycle01_clone_identity' AND marker_index.indexrelid = c.oid)",
  '          AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d',
  "                          WHERE d.classid = 'pg_catalog.pg_class'::regclass",
  '                            AND d.objid = c.oid AND d.deptype = \'e\')) AS non_extension_relation_count,',
  '       (SELECT count(*)::int FROM pg_catalog.pg_namespace n',
  "        WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'public')",
  "          AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp_%'",
  '          AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d',
  "                          WHERE d.classid = 'pg_catalog.pg_namespace'::regclass",
  '                            AND d.objid = n.oid AND d.deptype = \'e\')) AS non_extension_schema_count,',
  "       (SELECT count(*)::int FROM pg_catalog.pg_proc p INNER JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.classid = 'pg_catalog.pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')) AS non_extension_function_count,",
  "       (SELECT count(*)::int FROM pg_catalog.pg_type t INNER JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class marker_table INNER JOIN pg_catalog.pg_namespace marker_namespace ON marker_namespace.oid = marker_table.relnamespace WHERE marker_namespace.nspname = 'public' AND marker_table.relname = 'movy_cycle01_clone_identity' AND (t.oid = marker_table.reltype OR t.oid = (SELECT marker_type.typarray FROM pg_catalog.pg_type marker_type WHERE marker_type.oid = marker_table.reltype))) AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.classid = 'pg_catalog.pg_type'::regclass AND d.objid = t.oid AND d.deptype = 'e')) AS non_extension_type_count,",
  "       (SELECT COALESCE(array_agg(extname::text ORDER BY extname), ARRAY[]::text[]) FROM pg_catalog.pg_extension WHERE extname <> 'plpgsql') AS extensions,",
  "       (SELECT default_version::text FROM pg_catalog.pg_available_extensions WHERE name = 'postgis') AS postgis_available_version,",
  "       (SELECT extversion::text FROM pg_catalog.pg_extension WHERE extname = 'postgis') AS postgis_installed_version,",
  '       (SELECT count(*)::int FROM pg_catalog.pg_largeobject_metadata) AS large_object_count',
].join('\n');

export const CYCLE01_PREPARATION_LOCK_SQL =
  "SELECT pg_try_advisory_xact_lock(hashtextextended('movy:schema-migrations', 0)) AS acquired";

export const CYCLE01_LOCK_TIMEOUT_SQL = [
  "SELECT set_config('lock_timeout', $1, true) AS lock_timeout,",
  "       isfinite(current_setting('lock_timeout')::interval) AND current_setting('lock_timeout')::interval > interval '0' AS lock_timeout_enabled",
].join('\n');

export type Cycle01MarkerExpectation = 'absent' | 'present';

export interface Cycle01DatabasePreflightRow {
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

export type Cycle01SqlQuery = (sql: string, parameters?: unknown[]) => Promise<unknown>;

const ALLOWED_POSTGIS_EXTENSIONS = new Set([
  'postgis', 'postgis_raster', 'postgis_topology', 'postgis_tiger_geocoder',
  'fuzzystrmatch', 'address_standardizer', 'address_standardizer_data_us',
]);

function reject(message: string): never {
  throw new Error(message);
}

function isLocalServerAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const octets = address.split('.').map(Number);
    const first = octets[0];
    const second = octets[1];
    if (first === undefined || second === undefined) return false;
    return first === 10 || first === 127 || (first === 172 && second >= 16 && second <= 31)
      || (first === 192 && second === 168) || (first === 169 && second === 254);
  }
  if (version !== 6) return false;
  const normalized = address.toLowerCase();
  if (normalized.startsWith('::ffff:')) return isLocalServerAddress(normalized.slice('::ffff:'.length));
  return normalized === '::1' || normalized.startsWith('fc') || normalized.startsWith('fd') || /^fe[89ab]/.test(normalized);
}

function isZero(value: number | string): boolean {
  return Number.isInteger(Number(value)) && Number(value) === 0;
}

export function isCycle01Postgis37(value: string | null): boolean {
  return typeof value === 'string' && /^3\.7(?:\.|$)/.test(value);
}

export function assertCycle01SyntheticDatabaseState(
  rows: readonly Cycle01DatabasePreflightRow[],
  markerExpectation: Cycle01MarkerExpectation,
): void {
  const row = rows[0];
  const serverPort = Number(row?.server_port);
  const extensions = row?.extensions;
  if (
    rows.length !== 1 || !row
    || row.current_user !== CYCLE01_DATABASE_TARGET.username
    || row.current_database !== CYCLE01_DATABASE_TARGET.database
    || row.current_schema !== 'public'
    || typeof row.server_address !== 'string' || !isLocalServerAddress(row.server_address)
    || !Number.isInteger(serverPort) || serverPort < 1 || serverPort > 65535
    || row.ssl_enabled !== false
    || row.migrations_table_exists !== false
    || row.marker_table_exists !== (markerExpectation === 'present')
    || row.can_create_in_database !== true || row.can_create_in_public !== true
    || (row.postgis_installed_version === null && row.is_superuser !== true)
    || !isZero(row.non_extension_relation_count)
    || !isZero(row.non_extension_schema_count)
    || !isZero(row.non_extension_function_count)
    || !isZero(row.non_extension_type_count)
    || !isZero(row.large_object_count)
    || !Array.isArray(extensions) || extensions.some((extension) => !ALLOWED_POSTGIS_EXTENSIONS.has(extension))
    || !isCycle01Postgis37(row.postgis_available_version)
    || (row.postgis_installed_version !== null && !isCycle01Postgis37(row.postgis_installed_version))
  ) {
    reject('Cycle 01 database does not match the expected isolated empty schema state.');
  }
}

interface MarkerColumn {
  column_name: string;
  data_type: string;
  udt_name: string;
  is_nullable: string;
}
interface MarkerConstraint {
  contype: string;
  definition: string;
  validated: boolean;
}
interface MarkerRow {
  singleton: boolean;
  clone_id: string;
}
interface MarkerTableControlRow {
  owner_matches: boolean;
  user_trigger_count: number | string;
  index_count: number | string;
  rule_count: number | string;
  row_security_enabled: boolean;
  force_row_security: boolean;
}

export async function assertCycle01MarkerTableAndValue(
  query: Cycle01SqlQuery,
  cloneIdValue: unknown,
): Promise<void> {
  if (!isCycle01CloneUuidV4(cloneIdValue)) reject('Cycle 01 clone identity UUID is invalid.');
  const cloneId = cloneIdValue.toLowerCase();
  let columns: MarkerColumn[];
  let constraints: MarkerConstraint[];
  let rows: MarkerRow[];
  let controls: MarkerTableControlRow[];
  try {
    columns = await query(
      "SELECT column_name, data_type, udt_name, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'movy_cycle01_clone_identity' ORDER BY ordinal_position",
    ) as MarkerColumn[];
    constraints = await query(
      "SELECT contype, pg_catalog.pg_get_constraintdef(oid) AS definition, convalidated AS validated FROM pg_catalog.pg_constraint WHERE conrelid = 'public.movy_cycle01_clone_identity'::regclass ORDER BY contype, oid",
    ) as MarkerConstraint[];
    rows = await query(
      'SELECT singleton, clone_id::text AS clone_id FROM ' + CYCLE01_MARKER_TABLE,
    ) as MarkerRow[];
    controls = await query(
      "SELECT pg_catalog.pg_get_userbyid(relation.relowner) = current_user AS owner_matches, (SELECT count(*)::int FROM pg_catalog.pg_trigger WHERE tgrelid = relation.oid AND NOT tgisinternal) AS user_trigger_count, (SELECT count(*)::int FROM pg_catalog.pg_index WHERE indrelid = relation.oid) AS index_count, (SELECT count(*)::int FROM pg_catalog.pg_rewrite WHERE ev_class = relation.oid) AS rule_count, relation.relrowsecurity AS row_security_enabled, relation.relforcerowsecurity AS force_row_security FROM pg_catalog.pg_class AS relation INNER JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = relation.relnamespace WHERE namespace.nspname = 'public' AND relation.relname = 'movy_cycle01_clone_identity'",
    ) as MarkerTableControlRow[];
  } catch {
    reject('Cycle 01 clone identity marker is missing or unreadable.');
  }
  const expectedColumns = [
    { column_name: 'singleton', data_type: 'boolean', udt_name: 'bool', is_nullable: 'NO' },
    { column_name: 'clone_id', data_type: 'uuid', udt_name: 'uuid', is_nullable: 'NO' },
  ];
  const expectedConstraints = ['c:check (singleton)', 'p:primary key (singleton)', 'u:unique (clone_id)'];
  const actualConstraints = Array.isArray(constraints)
    ? constraints.map((item) => item.contype + ':' + item.definition.replace(/\s+/g, ' ').trim().toLowerCase()).sort()
    : [];
  if (
    !Array.isArray(columns) || columns.length !== expectedColumns.length
    || columns.some((column, index) => {
      const expected = expectedColumns[index];
      return !expected || column.column_name !== expected.column_name || column.data_type !== expected.data_type
        || column.udt_name !== expected.udt_name || column.is_nullable !== expected.is_nullable;
    })
    || !Array.isArray(constraints) || constraints.some((item) => item.validated !== true)
    || JSON.stringify(actualConstraints) !== JSON.stringify([...expectedConstraints].sort())
    || !Array.isArray(rows) || rows.length !== 1
    || rows[0]?.singleton !== true || rows[0]?.clone_id?.toLowerCase() !== cloneId
    || !Array.isArray(controls) || controls.length !== 1
    || controls[0]?.owner_matches !== true || Number(controls[0]?.user_trigger_count) !== 0
    || Number(controls[0]?.index_count) !== 2 || Number(controls[0]?.rule_count) !== 0
    || controls[0]?.row_security_enabled !== false || controls[0]?.force_row_security !== false
  ) {
    reject('Cycle 01 clone identity marker structure or value is not the exact provisioned singleton.');
  }
}
