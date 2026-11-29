import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource, QueryFailedError, type EntityManager } from 'typeorm';
import { AuditService } from '../../audit/audit.service.js';
import { ProfileKind } from '../../database/entities.js';
import type {
  CreateDriverVehicleInput,
  DriverVehicleCreationResult,
  DriverVehicleView,
  UpdateDriverVehicleInput,
} from './driver-vehicle.types.js';

interface DriverProfileRow {
  id: string;
}

interface IdempotentVehicleRow extends DriverVehicleRow {
  creation_request_hash: string;
}

interface DriverVehicleRow {
  id: string;
  category: 'car' | 'motorcycle';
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
  created_at: Date | string;
  updated_at: Date | string;
  removed_at: Date | string | null;
}

interface SqlDriverError {
  code?: unknown;
  constraint?: unknown;
}

interface PatchAssignment {
  column: string;
  value: string | number | boolean | null;
  field: string;
}

const VEHICLE_COLUMNS = `id, category, make, model, version, manufacture_year, model_year,
  color, plate, car_door_count, car_seat_count, car_air_conditioning,
  motorcycle_displacement_cc, workflow_status, created_at, updated_at, removed_at`;
const QUALIFIED_VEHICLE_COLUMNS = `v.id, v.category, v.make, v.model, v.version,
  v.manufacture_year, v.model_year, v.color, v.plate, v.car_door_count,
  v.car_seat_count, v.car_air_conditioning, v.motorcycle_displacement_cc,
  v.workflow_status, v.created_at, v.updated_at, v.removed_at`;

@Injectable()
export class DriverVehiclesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async listOwnVehicles(
    authenticatedUserId: string | undefined,
    options: { limit: number; offset: number; includeRemoved: boolean },
  ): Promise<{ items: DriverVehicleView[]; limit: number; offset: number; hasMore: boolean }> {
    const userId = this.requireUserId(authenticatedUserId);
    const profileId = await this.findDriverProfileId(userId);
    if (!profileId) throw new NotFoundException('Driver profile not found');

    const rows = await this.dataSource.query(
      `SELECT ${VEHICLE_COLUMNS}
       FROM driver_vehicles
       WHERE driver_profile_id = $1 ${options.includeRemoved ? '' : 'AND removed_at IS NULL'}
       ORDER BY created_at DESC, id DESC
       LIMIT $2 OFFSET $3`,
      [profileId, options.limit + 1, options.offset],
    ) as DriverVehicleRow[];
    const page = rows.slice(0, options.limit);
    return {
      items: page.map((row) => this.toView(row)),
      limit: options.limit,
      offset: options.offset,
      hasMore: rows.length > options.limit,
    };
  }

  async getOwnVehicle(
    authenticatedUserId: string | undefined,
    vehicleId: string,
  ): Promise<DriverVehicleView> {
    const userId = this.requireUserId(authenticatedUserId);
    const rows = await this.dataSource.query(
      `SELECT ${QUALIFIED_VEHICLE_COLUMNS}
       FROM driver_vehicles v
       INNER JOIN user_profiles p ON p.id = v.driver_profile_id AND p.profile_kind = $3
       WHERE v.id = $1 AND p.user_id = $2`,
      [vehicleId, userId, ProfileKind.Driver],
    ) as DriverVehicleRow[];
    if (!rows[0]) throw new NotFoundException('Vehicle not found');
    return this.toView(rows[0]);
  }

  async createOwnVehicle(
    authenticatedUserId: string | undefined,
    input: CreateDriverVehicleInput,
    idempotencyKey: string | undefined,
    requestId: string,
  ): Promise<DriverVehicleCreationResult> {
    const userId = this.requireUserId(authenticatedUserId);
    const key = this.requireIdempotencyKey(idempotencyKey);
    const vehicle = this.normalizeCreate(input);
    const requestHash = createHash('sha256').update(JSON.stringify(vehicle)).digest('hex');

    try {
      return await this.dataSource.transaction(async (manager) => {
        const profile = await this.lockDriverProfile(manager, userId);
        const existing = await manager.query(
          `SELECT ${VEHICLE_COLUMNS}, creation_request_hash
           FROM driver_vehicles
           WHERE driver_profile_id = $1 AND creation_idempotency_key = $2`,
          [profile.id, key],
        ) as IdempotentVehicleRow[];
        if (existing[0]) {
          if (existing[0].creation_request_hash !== requestHash) {
            throw new ConflictException('Idempotency-Key was already used with a different vehicle payload.');
          }
          return { vehicle: this.toView(existing[0]), replayed: true };
        }

        const freeSlots = await manager.query(`
          SELECT candidate.slot_number
          FROM generate_series(1, 3) AS candidate(slot_number)
          WHERE NOT EXISTS (
            SELECT 1 FROM driver_vehicles v
            WHERE v.driver_profile_id = $1
              AND v.category = $2
              AND v.slot_number = candidate.slot_number
              AND v.removed_at IS NULL
          )
          ORDER BY candidate.slot_number
          LIMIT 1
        `, [profile.id, vehicle.category]) as Array<{ slot_number: number }>;
        const slot = freeSlots[0]?.slot_number;
        if (slot === undefined) {
          throw new ConflictException(`The Driver already has three non-removed ${vehicle.category} vehicles.`);
        }

        const inserted = await manager.query(`
          INSERT INTO driver_vehicles (
            driver_profile_id, category, slot_number, make, model, version,
            manufacture_year, model_year, color, plate, car_door_count,
            car_seat_count, car_air_conditioning, motorcycle_displacement_cc,
            workflow_status, creation_idempotency_key, creation_request_hash
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'draft', $15, $16)
          RETURNING ${VEHICLE_COLUMNS}
        `, [
          profile.id,
          vehicle.category,
          slot,
          vehicle.make,
          vehicle.model,
          vehicle.version,
          vehicle.manufactureYear,
          vehicle.modelYear,
          vehicle.color,
          vehicle.plate,
          vehicle.carDoorCount,
          vehicle.carSeatCount,
          vehicle.carAirConditioning,
          vehicle.motorcycleDisplacementCc,
          key,
          requestHash,
        ]) as DriverVehicleRow[];
        const created = inserted[0];
        if (!created) throw new Error('PostgreSQL did not return the created vehicle.');

        await this.audit.record({
          actorUserId: userId,
          eventType: 'driver.vehicle.created.v1',
          resourceType: 'driver_vehicle',
          resourceId: created.id,
          requestId,
          source: 'api',
          metadata: { operation: 'created', category: vehicle.category },
        }, manager);

        return { vehicle: this.toView(created), replayed: false };
      });
    } catch (error) {
      if (this.isConstraintViolation(error, 'uq_driver_vehicles_active_slot')) {
        throw new ConflictException(`The Driver already has three non-removed ${vehicle.category} vehicles.`);
      }
      if (this.isConstraintViolation(error, 'uq_driver_vehicles_profile_idempotency')) {
        throw new ConflictException('Idempotency-Key was already used.');
      }
      throw error;
    }
  }

  async updateOwnVehicle(
    authenticatedUserId: string | undefined,
    vehicleId: string,
    input: UpdateDriverVehicleInput,
    requestId: string,
  ): Promise<DriverVehicleView> {
    const userId = this.requireUserId(authenticatedUserId);

    return this.dataSource.transaction(async (manager) => {
      const profile = await this.lockDriverProfile(manager, userId);
      const currentRows = await manager.query(
        `SELECT id, category, removed_at
         FROM driver_vehicles
         WHERE id = $1 AND driver_profile_id = $2
         FOR UPDATE`,
        [vehicleId, profile.id],
      ) as Array<{ id: string; category: 'car' | 'motorcycle'; removed_at: Date | string | null }>;
      const current = currentRows[0];
      if (!current) throw new NotFoundException('Vehicle not found');
      if (current.removed_at !== null) throw new ConflictException('A removed vehicle cannot be updated.');

      const assignments = this.normalizePatch(input, current.category);
      const parameters: unknown[] = [vehicleId, profile.id];
      const setClauses = assignments.map(({ column, value }) => {
        parameters.push(value);
        return `${column} = $${parameters.length}`;
      });
      setClauses.push('updated_at = now()');

      const updatedRows = await manager.query(
        `UPDATE driver_vehicles
         SET ${setClauses.join(', ')}
         WHERE id = $1 AND driver_profile_id = $2 AND removed_at IS NULL
         RETURNING ${VEHICLE_COLUMNS}`,
        parameters,
      ) as DriverVehicleRow[];
      const updated = updatedRows[0];
      if (!updated) throw new NotFoundException('Vehicle not found');

      await this.audit.record({
        actorUserId: userId,
        eventType: 'driver.vehicle.updated.v1',
        resourceType: 'driver_vehicle',
        resourceId: updated.id,
        requestId,
        source: 'api',
        metadata: {
          operation: 'updated',
          fields: assignments.map(({ field }) => field).join(','),
        },
      }, manager);

      return this.toView(updated);
    });
  }

  async removeOwnVehicle(
    authenticatedUserId: string | undefined,
    vehicleId: string,
    requestId: string,
  ): Promise<DriverVehicleView> {
    const userId = this.requireUserId(authenticatedUserId);

    return this.dataSource.transaction(async (manager) => {
      const profile = await this.lockDriverProfile(manager, userId);
      const currentRows = await manager.query(
        `SELECT ${VEHICLE_COLUMNS}
         FROM driver_vehicles
         WHERE id = $1 AND driver_profile_id = $2
         FOR UPDATE`,
        [vehicleId, profile.id],
      ) as DriverVehicleRow[];
      const current = currentRows[0];
      if (!current) throw new NotFoundException('Vehicle not found');
      if (current.removed_at !== null) return this.toView(current);

      const removedRows = await manager.query(
        `UPDATE driver_vehicles
         SET removed_at = now(), removed_by_user_id = $3, updated_at = now()
         WHERE id = $1 AND driver_profile_id = $2 AND removed_at IS NULL
         RETURNING ${VEHICLE_COLUMNS}`,
        [vehicleId, profile.id, userId],
      ) as DriverVehicleRow[];
      const removed = removedRows[0];
      if (!removed) throw new NotFoundException('Vehicle not found');

      await this.audit.record({
        actorUserId: userId,
        eventType: 'driver.vehicle.removed.v1',
        resourceType: 'driver_vehicle',
        resourceId: removed.id,
        requestId,
        source: 'api',
        metadata: { operation: 'removed', category: removed.category },
      }, manager);

      return this.toView(removed);
    });
  }

  private async findDriverProfileId(userId: string): Promise<string | undefined> {
    const rows = await this.dataSource.query(
      'SELECT id FROM user_profiles WHERE user_id = $1 AND profile_kind = $2',
      [userId, ProfileKind.Driver],
    ) as DriverProfileRow[];
    return rows[0]?.id;
  }

  private async lockDriverProfile(manager: EntityManager, userId: string): Promise<DriverProfileRow> {
    const rows = await manager.query(
      `SELECT id FROM user_profiles
       WHERE user_id = $1 AND profile_kind = $2
       FOR UPDATE`,
      [userId, ProfileKind.Driver],
    ) as DriverProfileRow[];
    if (!rows[0]) throw new NotFoundException('Driver profile not found');
    return rows[0];
  }

  private normalizeCreate(input: CreateDriverVehicleInput) {
    if (input.category !== 'car' && input.category !== 'motorcycle') {
      throw new BadRequestException('Invalid vehicle category.');
    }
    if (input.category === 'car' && input.motorcycleSpecs != null) {
      throw new BadRequestException('Motorcycle fields are not valid for a car.');
    }
    if (input.category === 'motorcycle' && input.carSpecs != null) {
      throw new BadRequestException('Car fields are not valid for a motorcycle.');
    }

    const carSpecs = input.category === 'car' ? input.carSpecs : undefined;
    const motorcycleSpecs = input.category === 'motorcycle' ? input.motorcycleSpecs : undefined;
    return {
      category: input.category,
      make: this.normalizeText(input.make, 100, 'make'),
      model: this.normalizeText(input.model, 120, 'model'),
      version: this.normalizeText(input.version, 120, 'version'),
      manufactureYear: this.validateYear(input.manufactureYear, 'manufactureYear'),
      modelYear: this.validateYear(input.modelYear, 'modelYear'),
      color: this.normalizeText(input.color, 80, 'color'),
      plate: this.normalizePlate(input.plate),
      carDoorCount: this.positiveIntegerOrNull(carSpecs?.doorCount, 'doorCount'),
      carSeatCount: this.positiveIntegerOrNull(carSpecs?.seatCount, 'seatCount'),
      carAirConditioning: this.booleanOrNull(carSpecs?.airConditioning, 'airConditioning'),
      motorcycleDisplacementCc: this.positiveIntegerOrNull(motorcycleSpecs?.displacementCc, 'displacementCc'),
    };
  }

  private normalizePatch(input: UpdateDriverVehicleInput, category: 'car' | 'motorcycle'): PatchAssignment[] {
    if (category === 'car' && input.motorcycleSpecs !== undefined) {
      throw new BadRequestException('Motorcycle fields are not valid for a car.');
    }
    if (category === 'motorcycle' && input.carSpecs !== undefined) {
      throw new BadRequestException('Car fields are not valid for a motorcycle.');
    }

    const assignments: PatchAssignment[] = [];
    const addText = (field: 'make' | 'model' | 'version' | 'color' | 'plate', column: string, max: number) => {
      const value = input[field];
      if (value === undefined) return;
      assignments.push({
        column,
        value: field === 'plate' ? this.normalizePlate(value) : this.normalizeText(value, max, field),
        field,
      });
    };
    addText('make', 'make', 100);
    addText('model', 'model', 120);
    addText('version', 'version', 120);
    addText('color', 'color', 80);
    addText('plate', 'plate', 20);

    if (input.manufactureYear !== undefined) {
      assignments.push({
        column: 'manufacture_year',
        value: this.validateYear(input.manufactureYear, 'manufactureYear'),
        field: 'manufactureYear',
      });
    }
    if (input.modelYear !== undefined) {
      assignments.push({
        column: 'model_year',
        value: this.validateYear(input.modelYear, 'modelYear'),
        field: 'modelYear',
      });
    }

    if (category === 'car' && input.carSpecs !== undefined) {
      if (input.carSpecs === null) {
        assignments.push(
          { column: 'car_door_count', value: null, field: 'carSpecs.doorCount' },
          { column: 'car_seat_count', value: null, field: 'carSpecs.seatCount' },
          { column: 'car_air_conditioning', value: null, field: 'carSpecs.airConditioning' },
        );
      } else {
        this.addOptionalSpec(assignments, input.carSpecs.doorCount, 'car_door_count', 'carSpecs.doorCount', 'positive');
        this.addOptionalSpec(assignments, input.carSpecs.seatCount, 'car_seat_count', 'carSpecs.seatCount', 'positive');
        this.addOptionalSpec(assignments, input.carSpecs.airConditioning, 'car_air_conditioning', 'carSpecs.airConditioning', 'boolean');
      }
    }
    if (category === 'motorcycle' && input.motorcycleSpecs !== undefined) {
      if (input.motorcycleSpecs === null) {
        assignments.push({
          column: 'motorcycle_displacement_cc',
          value: null,
          field: 'motorcycleSpecs.displacementCc',
        });
      } else {
        this.addOptionalSpec(
          assignments,
          input.motorcycleSpecs.displacementCc,
          'motorcycle_displacement_cc',
          'motorcycleSpecs.displacementCc',
          'positive',
        );
      }
    }

    if (assignments.length === 0) throw new BadRequestException('At least one vehicle field must be supplied.');
    return assignments;
  }

  private addOptionalSpec(
    assignments: PatchAssignment[],
    value: number | boolean | null | undefined,
    column: string,
    field: string,
    kind: 'positive' | 'boolean',
  ): void {
    if (value === undefined) return;
    const normalized = kind === 'positive'
      ? this.positiveIntegerOrNull(value as number | null, field)
      : this.booleanOrNull(value as boolean | null, field);
    assignments.push({ column, value: normalized, field });
  }

  private normalizeText(value: string, maxLength: number, field: string): string {
    const normalized = typeof value === 'string' ? value.trim() : '';
    if (normalized.length === 0 || normalized.length > maxLength || /[\u0000-\u001F\u007F]/u.test(normalized)) {
      throw new BadRequestException(`Invalid vehicle field: ${field}.`);
    }
    return normalized;
  }

  private normalizePlate(value: string): string {
    const normalized = typeof value === 'string' ? value.trim().toUpperCase() : '';
    if (normalized.length === 0 || normalized.length > 20 || /[\u0000-\u001F\u007F]/u.test(normalized)) {
      throw new BadRequestException('Invalid vehicle field: plate.');
    }
    return normalized;
  }

  private validateYear(value: number, field: string): number {
    if (!Number.isInteger(value) || value < 1 || value > 9999) {
      throw new BadRequestException(`Invalid vehicle field: ${field}.`);
    }
    return value;
  }

  private positiveIntegerOrNull(value: number | null | undefined, field: string): number | null {
    if (value === undefined || value === null) return null;
    if (!Number.isInteger(value) || value <= 0) throw new BadRequestException(`Invalid vehicle field: ${field}.`);
    return value;
  }

  private booleanOrNull(value: boolean | null | undefined, field: string): boolean | null {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'boolean') throw new BadRequestException(`Invalid vehicle field: ${field}.`);
    return value;
  }

  private requireIdempotencyKey(value: string | undefined): string {
    if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value)) {
      throw new BadRequestException('A UUID v4 Idempotency-Key header is required.');
    }
    return value.toLowerCase();
  }

  private requireUserId(userId: string | undefined): string {
    if (!userId || userId.trim().length === 0) {
      throw new UnauthorizedException('A valid authenticated context is required');
    }
    return userId;
  }

  private isConstraintViolation(error: unknown, constraint: string): boolean {
    if (!(error instanceof QueryFailedError)) return false;
    const driverError = error.driverError as SqlDriverError;
    return driverError.code === '23505' && driverError.constraint === constraint;
  }

  private toView(row: DriverVehicleRow): DriverVehicleView {
    const removedAt = row.removed_at === null ? null : this.toDate(row.removed_at);
    return {
      id: row.id,
      category: row.category,
      make: row.make,
      model: row.model,
      version: row.version,
      manufactureYear: row.manufacture_year,
      modelYear: row.model_year,
      color: row.color,
      plate: row.plate,
      carSpecs: row.category === 'car' ? {
        doorCount: row.car_door_count,
        seatCount: row.car_seat_count,
        airConditioning: row.car_air_conditioning,
      } : null,
      motorcycleSpecs: row.category === 'motorcycle'
        ? { displacementCc: row.motorcycle_displacement_cc }
        : null,
      status: removedAt ? 'removed' : row.workflow_status,
      createdAt: this.toDate(row.created_at),
      updatedAt: this.toDate(row.updated_at),
      removedAt,
    };
  }

  private toDate(value: Date | string): Date {
    return value instanceof Date ? value : new Date(value);
  }
}
