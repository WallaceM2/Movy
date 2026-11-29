import { BadRequestException, ConflictException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { jest } from '@jest/globals';
import type { DataSource, EntityManager } from 'typeorm';
import { AuditService } from '../../audit/audit.service.js';
import { DriverVehiclesService } from './driver-vehicles.service.js';
import type { CreateDriverVehicleInput } from './driver-vehicle.types.js';

interface VehicleRecord extends Record<string, unknown> {
  id: string;
  driver_profile_id: string;
  category: 'car' | 'motorcycle';
  slot_number: number;
  make: string;
  model: string;
  version: string;
  manufacture_year: number;
  model_year: number;
  color: string;
  plate: string;
  car_door_count: number | null;
  car_seat_count: number | null;
  car_air_conditioning: boolean | null;
  motorcycle_displacement_cc: number | null;
  workflow_status: 'draft';
  creation_idempotency_key: string;
  creation_request_hash: string;
  created_at: Date;
  updated_at: Date;
  removed_at: Date | null;
  removed_by_user_id: string | null;
}

function vehicleInput(category: 'car' | 'motorcycle' = 'car'): CreateDriverVehicleInput {
  return {
    category,
    make: '  Fabricante  ',
    model: ' Modelo ',
    version: ' Versão ',
    manufactureYear: 2020,
    modelYear: 2021,
    color: 'Azul',
    plate: 'abc-1234',
    ...(category === 'car'
      ? { carSpecs: { doorCount: 4, seatCount: 5, airConditioning: true } }
      : { motorcycleSpecs: { displacementCc: 160 } }),
  };
}

function createHarness() {
  const vehicles: VehicleRecord[] = [];
  const profile = { id: 'driver-profile-id', userId: 'driver-user-id' };
  let nextVehicleId = 0;
  let transactionTail = Promise.resolve();

  const managerQuery = jest.fn(async (sql: string, parameters: unknown[] = []): Promise<unknown[]> => {
    if (sql.includes('FROM user_profiles') && sql.includes('FOR UPDATE')) return [profile];
    if (sql.includes('FROM user_profiles')) return [profile];

    if (sql.includes('creation_idempotency_key = $2')) {
      return vehicles.filter((vehicle) => vehicle.driver_profile_id === parameters[0]
        && vehicle.creation_idempotency_key === parameters[1]);
    }

    if (sql.includes('FROM generate_series(1, 3)')) {
      const category = parameters[1];
      for (let slotNumber = 1; slotNumber <= 3; slotNumber += 1) {
        if (!vehicles.some((vehicle) => vehicle.driver_profile_id === parameters[0]
          && vehicle.category === category
          && vehicle.slot_number === slotNumber
          && vehicle.removed_at === null)) {
          return [{ slot_number: slotNumber }];
        }
      }
      return [];
    }

    if (sql.includes('INSERT INTO driver_vehicles')) {
      const now = new Date('2026-11-29T12:00:00.000Z');
      const row: VehicleRecord = {
        id: `vehicle-${++nextVehicleId}`,
        driver_profile_id: String(parameters[0]),
        category: parameters[1] as 'car' | 'motorcycle',
        slot_number: Number(parameters[2]),
        make: String(parameters[3]),
        model: String(parameters[4]),
        version: String(parameters[5]),
        manufacture_year: Number(parameters[6]),
        model_year: Number(parameters[7]),
        color: String(parameters[8]),
        plate: String(parameters[9]),
        car_door_count: parameters[10] as number | null,
        car_seat_count: parameters[11] as number | null,
        car_air_conditioning: parameters[12] as boolean | null,
        motorcycle_displacement_cc: parameters[13] as number | null,
        workflow_status: 'draft',
        creation_idempotency_key: String(parameters[14]),
        creation_request_hash: String(parameters[15]),
        created_at: now,
        updated_at: now,
        removed_at: null,
        removed_by_user_id: null,
      };
      vehicles.push(row);
      return [row];
    }

    if (sql.includes('SELECT id, category, removed_at')) {
      const row = vehicles.find((vehicle) => vehicle.id === parameters[0]
        && vehicle.driver_profile_id === parameters[1]);
      return row ? [{ id: row.id, category: row.category, removed_at: row.removed_at }] : [];
    }

    if (sql.includes('SELECT id, category, make, model')) {
      const row = vehicles.find((vehicle) => vehicle.id === parameters[0]
        && vehicle.driver_profile_id === parameters[1]);
      return row ? [row] : [];
    }

    if (sql.includes('UPDATE driver_vehicles')) {
      const row = vehicles.find((vehicle) => vehicle.id === parameters[0]
        && vehicle.driver_profile_id === parameters[1]
        && vehicle.removed_at === null);
      if (!row) return [];
      if (sql.includes('SET removed_at = now()')) {
        row.removed_at = new Date('2026-11-29T12:30:00.000Z');
        row.removed_by_user_id = String(parameters[2]);
        row.updated_at = row.removed_at;
        return [row];
      }
      const setList = sql.slice(sql.indexOf('SET') + 3, sql.indexOf('WHERE'));
      for (const match of setList.matchAll(/([a-z_]+)\s*=\s*\$(\d+)/gu)) {
        const column = match[1];
        const parameterIndex = Number(match[2]) - 1;
        if (column && column !== 'updated_at') row[column] = parameters[parameterIndex];
      }
      row.updated_at = new Date('2026-11-29T12:45:00.000Z');
      return [row];
    }

    if (sql.includes('FROM driver_vehicles')) {
      const found = vehicles.filter((vehicle) => vehicle.driver_profile_id === parameters[0]);
      return found;
    }
    return [];
  });

  const manager = { query: managerQuery };
  const transaction = jest.fn(async (operation: (managerValue: EntityManager) => Promise<unknown>) => {
    const previous = transactionTail;
    let release!: () => void;
    transactionTail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    const snapshot = structuredClone(vehicles);
    try {
      return await operation(manager as unknown as EntityManager);
    } catch (error) {
      vehicles.splice(0, vehicles.length, ...snapshot);
      throw error;
    } finally {
      release();
    }
  });

  const dataSource = {
    query: jest.fn(async (sql: string, parameters: unknown[] = []) => {
      if (sql.includes('FROM driver_vehicles v')) {
        const row = vehicles.find((vehicle) => vehicle.id === parameters[0]
          && profile.userId === parameters[1]);
        return row ? [row] : [];
      }
      return [profile];
    }),
    transaction,
  };
  const audit = { record: jest.fn<(...args: unknown[]) => Promise<void>>(async () => undefined) };
  const service = new DriverVehiclesService(dataSource as unknown as DataSource, audit as unknown as AuditService);
  return { service, dataSource, managerQuery, transaction, audit, vehicles };
}

describe('DriverVehiclesService', () => {
  it('serializes concurrent creates and enforces three independent slots per category', async () => {
    const harness = createHarness();
    const attempts = [
      ...Array.from({ length: 6 }, (_, index) => harness.service.createOwnVehicle(
        'driver-user-id', vehicleInput('car'), `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`, 'request-id',
      )),
      ...Array.from({ length: 6 }, (_, index) => harness.service.createOwnVehicle(
        'driver-user-id', vehicleInput('motorcycle'), `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`, 'request-id',
      )),
    ];
    const results = await Promise.allSettled(attempts);
    const successful = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');

    expect(successful).toHaveLength(6);
    expect(rejected).toHaveLength(6);
    expect(rejected.every((result) => result.status === 'rejected'
      && result.reason instanceof ConflictException)).toBe(true);
    expect(harness.vehicles.filter((vehicle) => vehicle.category === 'car' && vehicle.removed_at === null)).toHaveLength(3);
    expect(harness.vehicles.filter((vehicle) => vehicle.category === 'motorcycle' && vehicle.removed_at === null)).toHaveLength(3);
    expect(harness.managerQuery.mock.calls.some(([sql]) => sql.includes('FOR UPDATE'))).toBe(true);
  });

  it('returns the prior vehicle for a matching idempotency key without duplicating audit', async () => {
    const harness = createHarness();
    const first = await harness.service.createOwnVehicle(
      'driver-user-id', vehicleInput(), '00000000-0000-4000-8000-000000000001', 'request-1',
    );
    const replay = await harness.service.createOwnVehicle(
      'driver-user-id', vehicleInput(), '00000000-0000-4000-8000-000000000001', 'request-2',
    );

    expect(first.replayed).toBe(false);
    expect(replay).toEqual({ vehicle: first.vehicle, replayed: true });
    expect(harness.vehicles).toHaveLength(1);
    expect(harness.audit.record).toHaveBeenCalledTimes(1);
  });

  it('reads a vehicle through the authenticated owner scope with qualified joined columns', async () => {
    const harness = createHarness();
    const created = await harness.service.createOwnVehicle(
      'driver-user-id', vehicleInput(), '00000000-0000-4000-8000-000000000002', 'request-id',
    );

    await expect(harness.service.getOwnVehicle('driver-user-id', created.vehicle.id))
      .resolves.toMatchObject({ id: created.vehicle.id });
    expect(harness.dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining('SELECT v.id, v.category'),
      [created.vehicle.id, 'driver-user-id', 'driver'],
    );
    await expect(harness.service.getOwnVehicle('another-driver', created.vehicle.id))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects key reuse with a different payload and never stores the plate in audit metadata', async () => {
    const harness = createHarness();
    await harness.service.createOwnVehicle(
      'driver-user-id', vehicleInput(), '00000000-0000-4000-8000-000000000001', 'request-id',
    );
    await expect(harness.service.createOwnVehicle(
      'driver-user-id', { ...vehicleInput(), color: 'Vermelho' }, '00000000-0000-4000-8000-000000000001', 'request-id',
    )).rejects.toBeInstanceOf(ConflictException);
    expect(JSON.stringify(harness.audit.record.mock.calls)).not.toContain('ABC-1234');
  });

  it('releases a slot on logical removal while retaining the vehicle and making DELETE idempotent', async () => {
    const harness = createHarness();
    const created = [];
    for (let index = 0; index < 3; index += 1) {
      created.push(await harness.service.createOwnVehicle(
        'driver-user-id', vehicleInput(), `20000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`, 'request-id',
      ));
    }
    const first = created[0];
    if (!first) throw new Error('Expected a created vehicle.');

    const removed = await harness.service.removeOwnVehicle('driver-user-id', first.vehicle.id, 'remove-request');
    const repeatedRemoval = await harness.service.removeOwnVehicle('driver-user-id', first.vehicle.id, 'remove-request-2');
    const replacement = await harness.service.createOwnVehicle(
      'driver-user-id', vehicleInput(), '30000000-0000-4000-8000-000000000001', 'request-id',
    );

    expect(removed.status).toBe('removed');
    expect(repeatedRemoval).toEqual(removed);
    expect(replacement.vehicle.status).toBe('draft');
    expect(harness.vehicles).toHaveLength(4);
    expect(harness.vehicles.filter((vehicle) => vehicle.removed_at === null)).toHaveLength(3);
    expect(harness.audit.record.mock.calls.filter((call) =>
      (call[0] as unknown as { eventType?: string }).eventType === 'driver.vehicle.removed.v1')).toHaveLength(1);
  });

  it('records updates with changed field names only and refuses category-specific fields for the other category', async () => {
    const harness = createHarness();
    const created = await harness.service.createOwnVehicle(
      'driver-user-id', vehicleInput(), '40000000-0000-4000-8000-000000000001', 'request-id',
    );
    const updated = await harness.service.updateOwnVehicle(
      'driver-user-id', created.vehicle.id, { plate: ' new-plate ' }, 'update-request',
    );

    expect(updated.plate).toBe('NEW-PLATE');
    expect(harness.audit.record).toHaveBeenLastCalledWith(expect.objectContaining({
      eventType: 'driver.vehicle.updated.v1',
      metadata: { operation: 'updated', fields: 'plate' },
    }), expect.anything());
    expect(JSON.stringify(harness.audit.record.mock.calls)).not.toContain('NEW-PLATE');
    await expect(harness.service.updateOwnVehicle(
      'driver-user-id', created.vehicle.id, { motorcycleSpecs: { displacementCc: 150 } }, 'request-id',
    )).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rolls back a create when the audit write fails', async () => {
    const harness = createHarness();
    harness.audit.record.mockRejectedValueOnce(new Error('synthetic audit failure'));
    await expect(harness.service.createOwnVehicle(
      'driver-user-id', vehicleInput(), '50000000-0000-4000-8000-000000000001', 'request-id',
    )).rejects.toThrow('synthetic audit failure');
    expect(harness.vehicles).toHaveLength(0);
  });

  it('rejects missing identity, invalid idempotency keys, missing resources, and empty updates', async () => {
    const harness = createHarness();
    await expect(harness.service.listOwnVehicles(undefined, { limit: 50, offset: 0, includeRemoved: true }))
      .rejects.toBeInstanceOf(UnauthorizedException);
    await expect(harness.service.createOwnVehicle('driver-user-id', vehicleInput(), undefined, 'request-id'))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(harness.service.updateOwnVehicle('driver-user-id', 'missing', {}, 'request-id'))
      .rejects.toBeInstanceOf(NotFoundException);
  });
});
