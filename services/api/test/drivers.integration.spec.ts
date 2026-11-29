import { randomUUID } from 'node:crypto';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../src/audit/audit.service.js';
import { createDataSourceOptions } from '../src/database/data-source.js';
import { AuditEventEntity, ProfileKind, UserProfileEntity, UserStatus } from '../src/database/entities.js';
import {
  assertPassengerTestDataSourceConfiguration,
  assertExpectedMigrationRegistry,
  assertPassengerTestMigrationHistory,
  describeMigrations,
  type MigrationRecord,
} from '../src/database/migrations/migration-safety.js';
import { DriverRoleGuard } from '../src/drivers/driver-role.guard.js';
import { DriverService } from '../src/drivers/driver.service.js';

const databaseUrl = process.env.MOVY_TEST_DATABASE_URL;

describe('Driver profile PostgreSQL integration', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = new DataSource({
      ...createDataSourceOptions(databaseUrl),
      logging: false,
    });
    assertPassengerTestDataSourceConfiguration(dataSource.options);
    await dataSource.initialize();

    const identity = await dataSource.query(`
      SELECT current_database() AS database,
             current_user AS username,
             current_schema() AS schema,
             to_regclass('public.migrations') IS NOT NULL AS migrations_table,
             to_regclass('public.user_profiles') IS NOT NULL AS profiles_table,
             to_regclass('public.driver_vehicles') IS NOT NULL AS driver_vehicles_table,
             EXISTS (
               SELECT 1 FROM pg_attribute
               WHERE attrelid = to_regclass('public.user_profiles')
                 AND attname = 'updated_at' AND NOT attisdropped
             ) AS updated_at_column,
             EXISTS (
               SELECT 1 FROM pg_type t
               INNER JOIN pg_enum e ON e.enumtypid = t.oid
               WHERE t.typname = 'profile_kind' AND e.enumlabel = 'driver'
             ) AS driver_profile_kind
    `) as Array<{
      database: string;
      username: string;
      schema: string;
      migrations_table: boolean;
      profiles_table: boolean;
      driver_vehicles_table: boolean;
      updated_at_column: boolean;
      driver_profile_kind: boolean;
    }>;
    expect(identity[0]).toMatchObject({
      database: 'movy_test',
      username: 'movy_test',
      schema: 'public',
      migrations_table: true,
      profiles_table: true,
      driver_vehicles_table: true,
      driver_profile_kind: true,
    });

    const registered = describeMigrations(dataSource.migrations);
    assertExpectedMigrationRegistry(registered);
    const applied = await dataSource.query(
      'SELECT name, "timestamp"::text AS timestamp FROM public.migrations ORDER BY "timestamp", name',
    ) as MigrationRecord[];
    assertPassengerTestMigrationHistory(registered, applied);
    const passengerMigrationApplied = applied.some(({ name }) => name === 'PassengerProfileUpdatedAt1795737600000');
    expect(identity[0]?.updated_at_column).toBe(passengerMigrationApplied);

    const driverGrants = await dataSource.query(`
      SELECT p.code
      FROM roles r
      INNER JOIN role_permissions rp ON rp.role_id = r.id
      INNER JOIN permissions p ON p.id = rp.permission_id
      WHERE r.code = 'driver' AND r.active = true
        AND p.code = ANY($1::varchar[])
      ORDER BY p.code
    `, [[
      'profile:read:self',
      'profile:update:self',
      'driver:vehicles:read:self',
      'driver:vehicles:create:self',
      'driver:vehicles:update:self',
      'driver:vehicles:remove:self',
    ]]) as Array<{ code: string }>;
    expect(driverGrants.map(({ code }) => code)).toEqual([
      'driver:vehicles:create:self',
      'driver:vehicles:read:self',
      'driver:vehicles:remove:self',
      'driver:vehicles:update:self',
      'profile:read:self',
      'profile:update:self',
    ]);
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('enforces Driver role and atomically creates, reads, updates, and audits an owned profile', async () => {
    const queryRunner = dataSource.createQueryRunner();
    const userId = randomUUID();
    const email = `movy-driver-${randomUUID()}@example.invalid`;

    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      await queryRunner.query(
        `INSERT INTO users (id, email, password_hash, status)
         VALUES ($1, $2, 'synthetic-integration-hash', $3)`,
        [userId, email, UserStatus.Active],
      );
      const roleRows = await queryRunner.query(
        `SELECT id FROM roles WHERE code = 'driver' AND active = true`,
      ) as Array<{ id: string }>;
      if (!roleRows[0]) throw new Error('The active Driver role is missing from the test database.');
      await queryRunner.query(
        `INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`,
        [userId, roleRows[0].id],
      );

      const transactionManager: EntityManager = queryRunner.manager;
      const scopedDataSource = {
        query: (query: string, parameters?: unknown[]) => queryRunner.query(query, parameters),
        getRepository: (entity: typeof UserProfileEntity | typeof AuditEventEntity) => transactionManager.getRepository(entity),
        transaction: async <T>(operation: (manager: EntityManager) => Promise<T>) => operation(transactionManager),
      } as unknown as DataSource;
      const roleGuard = new DriverRoleGuard(scopedDataSource);
      const roleContext = {
        getType: () => 'http',
        switchToHttp: () => ({ getRequest: () => ({ user: { userId, sessionId: randomUUID() } }) }),
      } as never;
      await expect(roleGuard.canActivate(roleContext)).resolves.toBe(true);

      const audit = new AuditService(dataSource.getRepository(AuditEventEntity));
      const profiles = new DriverService(scopedDataSource, audit);
      const requestId = randomUUID();
      const created = await profiles.initializeOwnProfile(userId, 'Synthetic Driver', requestId);
      await expect(profiles.getOwnProfile(userId)).resolves.toMatchObject({
        id: created.id,
        displayName: 'Synthetic Driver',
      });
      await profiles.updateOwnProfile(userId, 'Updated Synthetic Driver', requestId);

      const persisted = await queryRunner.query(
        `SELECT profile_kind, display_name FROM user_profiles WHERE id = $1`,
        [created.id],
      ) as Array<{ profile_kind: ProfileKind; display_name: string }>;
      expect(persisted).toEqual([{ profile_kind: ProfileKind.Driver, display_name: 'Updated Synthetic Driver' }]);

      const auditEvents = await queryRunner.query(
        `SELECT event_type, resource_type, actor_user_id, request_id, metadata
         FROM audit_events WHERE actor_user_id = $1 ORDER BY created_at`,
        [userId],
      ) as Array<{ event_type: string; resource_type: string; actor_user_id: string; request_id: string; metadata: Record<string, unknown> }>;
      expect(auditEvents).toHaveLength(2);
      expect(auditEvents.map(({ event_type }) => event_type).sort()).toEqual([
        'driver.profile.created.v1',
        'driver.profile.updated.v1',
      ].sort());
      expect(auditEvents.every((event) => event.resource_type === 'driver_profile'
        && event.actor_user_id === userId
        && event.request_id === requestId)).toBe(true);
      expect(JSON.stringify(auditEvents)).not.toContain('Synthetic Driver');
    } finally {
      if (queryRunner.isTransactionActive) await queryRunner.rollbackTransaction();
      await queryRunner.release();
    }
  });
});
