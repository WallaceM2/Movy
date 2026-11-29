import { randomUUID } from 'node:crypto';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../src/audit/audit.service.js';
import { createDataSourceOptions } from '../src/database/data-source.js';
import { AuditEventEntity, ProfileKind, UserStatus } from '../src/database/entities.js';
import {
  assertPassengerTestDataSourceConfiguration,
  assertPassengerTestDatabaseReady,
} from '../src/database/migrations/migration-safety.js';
import { DriverVehiclesService } from '../src/drivers/vehicles/driver-vehicles.service.js';
import type { CreateDriverVehicleInput } from '../src/drivers/vehicles/driver-vehicle.types.js';

const databaseUrl = process.env.MOVY_TEST_DATABASE_URL;

function vehicleInput(category: 'car' | 'motorcycle'): CreateDriverVehicleInput {
  return {
    category,
    make: 'Synthetic Make',
    model: 'Synthetic Model',
    version: 'Synthetic Version',
    manufactureYear: 2020,
    modelYear: 2021,
    color: 'Blue',
    plate: `SYN${randomUUID().replaceAll('-', '').slice(0, 7)}`,
    ...(category === 'car'
      ? { carSpecs: { doorCount: 4, seatCount: 5, airConditioning: true } }
      : { motorcycleSpecs: { displacementCc: 160 } }),
  };
}

describe('Driver vehicles PostgreSQL integration', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = new DataSource({ ...createDataSourceOptions(databaseUrl), logging: false });
    assertPassengerTestDataSourceConfiguration(dataSource.options);
    await dataSource.initialize();
    await assertPassengerTestDatabaseReady(dataSource);

    const identity = await dataSource.query(`
      SELECT current_database() AS database,
             current_user AS username,
             current_schema() AS schema,
             to_regclass('public.driver_vehicles') IS NOT NULL AS table_exists
    `) as Array<{ database: string; username: string; schema: string; table_exists: boolean }>;
    expect(identity[0]).toEqual({
      database: 'movy_test',
      username: 'movy_test',
      schema: 'public',
      table_exists: true,
    });
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('installs the reviewed slot, idempotency, profile FK, category, and no-approval constraints', async () => {
    const indexes = await dataSource.query(`
      SELECT indexname, indexdef FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'driver_vehicles'
    `) as Array<{ indexname: string; indexdef: string }>;
    const activeSlotIndex = indexes.find(({ indexname }) => indexname === 'uq_driver_vehicles_active_slot');
    expect(activeSlotIndex?.indexdef).toContain('UNIQUE INDEX');
    expect(activeSlotIndex?.indexdef).toContain('driver_profile_id, category, slot_number');
    expect(activeSlotIndex?.indexdef).toContain('WHERE (removed_at IS NULL)');

    const constraints = await dataSource.query(`
      SELECT conname, contype, pg_get_constraintdef(oid) AS definition
      FROM pg_constraint
      WHERE conrelid = 'public.driver_vehicles'::regclass
    `) as Array<{ conname: string; contype: string; definition: string }>;
    expect(constraints.some(({ conname, contype }) =>
      conname === 'driver_vehicles_driver_profile_id_fkey' && contype === 'f')).toBe(true);
    expect(constraints.some(({ conname, definition }) =>
      conname === 'uq_driver_vehicles_profile_idempotency' && definition.includes('creation_idempotency_key'))).toBe(true);
    expect(constraints.some(({ conname, definition }) =>
      conname === 'ck_driver_vehicles_draft_only' && definition.includes('draft'))).toBe(true);

    const triggers = await dataSource.query(`
      SELECT tgname FROM pg_trigger
      WHERE tgrelid = 'public.driver_vehicles'::regclass AND NOT tgisinternal
    `) as Array<{ tgname: string }>;
    expect(triggers.map(({ tgname }) => tgname)).toContain('trg_driver_vehicles_guard');
  });

  it('enforces independent 3+3 active slots, idempotent creation, logical removal, ownership, and transactional audit', async () => {
    const queryRunner = dataSource.createQueryRunner();
    const userId = randomUUID();
    const email = `movy-vehicle-${randomUUID()}@example.invalid`;
    const requestId = randomUUID();
    const creationKeys: string[] = [];

    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      await queryRunner.query(
        `INSERT INTO users (id, email, password_hash, status)
         VALUES ($1, $2, 'synthetic-vehicle-integration-hash', $3)`,
        [userId, email, UserStatus.Active],
      );
      const roleRows = await queryRunner.query(
        `SELECT id FROM roles WHERE code = 'driver' AND active = true`,
      ) as Array<{ id: string }>;
      const roleId = roleRows[0]?.id;
      if (!roleId) throw new Error('The active Driver role is missing.');
      await queryRunner.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`, [userId, roleId]);
      const profiles = await queryRunner.query(
        `INSERT INTO user_profiles (user_id, profile_kind, display_name)
         VALUES ($1, $2, 'Synthetic Vehicle Driver') RETURNING id`,
        [userId, ProfileKind.Driver],
      ) as Array<{ id: string }>;
      const profileId = profiles[0]?.id;
      if (!profileId) throw new Error('PostgreSQL did not return the synthetic Driver profile.');

      const scopedDataSource = {
        query: (query: string, parameters?: unknown[]) => queryRunner.query(query, parameters),
        transaction: async <T>(operation: (manager: EntityManager) => Promise<T>) => operation(queryRunner.manager),
      } as unknown as DataSource;
      const audit = new AuditService(dataSource.getRepository(AuditEventEntity));
      const vehicles = new DriverVehiclesService(scopedDataSource, audit);

      const cars = [];
      const motorcycles = [];
      const carInputs: CreateDriverVehicleInput[] = [];
      for (let index = 0; index < 3; index += 1) {
        const carKey = randomUUID();
        const motorcycleKey = randomUUID();
        const carInput = vehicleInput('car');
        creationKeys.push(carKey, motorcycleKey);
        carInputs.push(carInput);
        cars.push(await vehicles.createOwnVehicle(userId, carInput, carKey, requestId));
        motorcycles.push(await vehicles.createOwnVehicle(userId, vehicleInput('motorcycle'), motorcycleKey, requestId));
      }
      await expect(vehicles.createOwnVehicle(userId, vehicleInput('car'), randomUUID(), requestId))
        .rejects.toBeInstanceOf(ConflictException);
      await expect(vehicles.createOwnVehicle(userId, vehicleInput('motorcycle'), randomUUID(), requestId))
        .rejects.toBeInstanceOf(ConflictException);

      const firstCar = cars[0];
      const firstCarInput = carInputs[0];
      if (!firstCar || !firstCarInput) throw new Error('Expected a synthetic car and its original request payload.');
      const replaySameRequest = await vehicles.createOwnVehicle(userId, firstCarInput, creationKeys[0], requestId);
      expect(replaySameRequest.replayed).toBe(true);
      expect(replaySameRequest.vehicle.id).toBe(firstCar.vehicle.id);
      await vehicles.updateOwnVehicle(userId, firstCar.vehicle.id, { color: 'Updated Color' }, requestId);

      const otherOwner = await vehicles.getOwnVehicle(randomUUID(), firstCar.vehicle.id)
        .catch((error: unknown) => error);
      expect(otherOwner).toBeInstanceOf(NotFoundException);

      const removed = await vehicles.removeOwnVehicle(userId, firstCar.vehicle.id, requestId);
      expect(removed.status).toBe('removed');
      expect(removed.removedAt).toBeInstanceOf(Date);
      const replacement = await vehicles.createOwnVehicle(userId, vehicleInput('car'), randomUUID(), requestId);
      expect(replacement.vehicle.status).toBe('draft');

      const stored = await queryRunner.query(
        `SELECT category, slot_number, removed_at, plate FROM driver_vehicles
         WHERE driver_profile_id = $1 ORDER BY category, created_at, id`,
        [profileId],
      ) as Array<{ category: string; slot_number: number; removed_at: Date | null; plate: string }>;
      expect(stored.filter(({ category, removed_at }) => category === 'car' && removed_at === null)).toHaveLength(3);
      expect(stored.filter(({ category, removed_at }) => category === 'motorcycle' && removed_at === null)).toHaveLength(3);
      expect(stored.filter(({ category }) => category === 'car')).toHaveLength(4);
      expect(stored.filter(({ category, removed_at }) => category === 'car' && removed_at !== null)).toHaveLength(1);
      expect(stored.every(({ slot_number }) => slot_number >= 1 && slot_number <= 3)).toBe(true);

      const auditRows = await queryRunner.query(
        `SELECT event_type, resource_id, metadata::text AS metadata
         FROM audit_events WHERE actor_user_id = $1 ORDER BY created_at`,
        [userId],
      ) as Array<{ event_type: string; resource_id: string; metadata: string }>;
      expect(auditRows.map(({ event_type }) => event_type)).toEqual(expect.arrayContaining([
        'driver.vehicle.created.v1',
        'driver.vehicle.updated.v1',
        'driver.vehicle.removed.v1',
      ]));
      expect(JSON.stringify(auditRows)).not.toContain('SYN');

      await queryRunner.query('SAVEPOINT duplicate_active_vehicle_slot');
      await expect(queryRunner.query(`
        INSERT INTO driver_vehicles (
          driver_profile_id, category, slot_number, make, model, version,
          manufacture_year, model_year, color, plate, workflow_status,
          creation_idempotency_key, creation_request_hash
        ) VALUES ($1, 'car', $2, 'M', 'M', 'V', 2020, 2021, 'C', 'OTHER-PLATE', 'draft', $3, $4)
      `, [profileId, stored.find(({ category, removed_at }) => category === 'car' && removed_at === null)?.slot_number, randomUUID(), 'a'.repeat(64)]))
        .rejects.toMatchObject({ driverError: { code: '23505', constraint: 'uq_driver_vehicles_active_slot' } });
      await queryRunner.query('ROLLBACK TO SAVEPOINT duplicate_active_vehicle_slot');

      await queryRunner.query('SAVEPOINT physical_delete_guard');
      await expect(queryRunner.query('DELETE FROM driver_vehicles WHERE id = $1', [firstCar.vehicle.id]))
        .rejects.toMatchObject({ driverError: { code: '55000' } });
      await queryRunner.query('ROLLBACK TO SAVEPOINT physical_delete_guard');

      await queryRunner.rollbackTransaction();
    } catch (error) {
      if (queryRunner.isTransactionActive) await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  });

  it('serializes real concurrent PostgreSQL creates and preserves the 3+3 category limits', async () => {
    const userId = randomUUID();
    const email = `movy-vehicle-concurrency-${randomUUID()}@example.invalid`;
    let vehicles: DriverVehiclesService | undefined;

    try {
      await dataSource.query(
        `INSERT INTO users (id, email, password_hash, status)
         VALUES ($1, $2, 'synthetic-vehicle-concurrency-hash', $3)`,
        [userId, email, UserStatus.Active],
      );
      const roleRows = await dataSource.query(
        `SELECT id FROM roles WHERE code = 'driver' AND active = true`,
      ) as Array<{ id: string }>;
      const roleId = roleRows[0]?.id;
      if (!roleId) throw new Error('The active Driver role is missing.');
      await dataSource.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [userId, roleId]);
      const profileRows = await dataSource.query(
        `INSERT INTO user_profiles (user_id, profile_kind, display_name)
         VALUES ($1, $2, 'Synthetic Concurrent Vehicle Driver') RETURNING id`,
        [userId, ProfileKind.Driver],
      ) as Array<{ id: string }>;
      if (!profileRows[0]?.id) throw new Error('PostgreSQL did not return the synthetic Driver profile.');

      vehicles = new DriverVehiclesService(
        dataSource,
        new AuditService(dataSource.getRepository(AuditEventEntity)),
      );
      const attempts = [
        ...Array.from({ length: 6 }, () => vehicles!.createOwnVehicle(
          userId, vehicleInput('car'), randomUUID(), randomUUID(),
        )),
        ...Array.from({ length: 6 }, () => vehicles!.createOwnVehicle(
          userId, vehicleInput('motorcycle'), randomUUID(), randomUUID(),
        )),
      ];
      const results = await Promise.allSettled(attempts);
      const successful = results.filter((result) => result.status === 'fulfilled');
      const rejected = results.filter((result) => result.status === 'rejected');

      expect(successful).toHaveLength(6);
      expect(rejected).toHaveLength(6);
      expect(rejected.every((result) => result.status === 'rejected'
        && result.reason instanceof ConflictException)).toBe(true);
      const activeRows = await dataSource.query(
        `SELECT category, count(*)::int AS count
         FROM driver_vehicles v
         INNER JOIN user_profiles p ON p.id = v.driver_profile_id
         WHERE p.user_id = $1 AND v.removed_at IS NULL
         GROUP BY category ORDER BY category`,
        [userId],
      ) as Array<{ category: string; count: number }>;
      expect(activeRows).toEqual([
        { category: 'car', count: 3 },
        { category: 'motorcycle', count: 3 },
      ]);
    } finally {
      if (vehicles) {
        const activeRows = await dataSource.query(
          `SELECT v.id FROM driver_vehicles v
           INNER JOIN user_profiles p ON p.id = v.driver_profile_id
           WHERE p.user_id = $1 AND v.removed_at IS NULL`,
          [userId],
        ) as Array<{ id: string }>;
        for (const row of activeRows) {
          await vehicles.removeOwnVehicle(userId, row.id, randomUUID());
        }
      }
    }
  });
});
