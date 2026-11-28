import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource, QueryFailedError } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { ProfileKind } from '../database/entities.js';

interface DriverProfileRow {
  id: string;
  display_name: string | null;
  created_at: Date | string;
}

interface UpdatedAtColumnRow {
  exists: boolean;
}

export interface DriverProfileView {
  id: string;
  displayName: string | null;
  createdAt: Date;
}

@Injectable()
export class DriverService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async getOwnProfile(authenticatedUserId: string | undefined): Promise<DriverProfileView> {
    const userId = this.requireUserId(authenticatedUserId);
    const rows = await this.dataSource.query(
      `SELECT id, display_name, created_at
       FROM user_profiles
       WHERE user_id = $1 AND profile_kind = $2`,
      [userId, ProfileKind.Driver],
    ) as DriverProfileRow[];
    if (!rows[0]) throw new NotFoundException('Driver profile not found');
    return this.toView(rows[0]);
  }

  async initializeOwnProfile(
    authenticatedUserId: string | undefined,
    displayName: string,
    requestId: string,
  ): Promise<DriverProfileView> {
    const userId = this.requireUserId(authenticatedUserId);
    const normalizedDisplayName = this.normalizeDisplayName(displayName);

    try {
      return await this.dataSource.transaction(async (manager) => {
        const existing = await manager.query(
          'SELECT id FROM user_profiles WHERE user_id = $1 LIMIT 1',
          [userId],
        ) as Array<{ id: string }>;
        if (existing.length > 0) throw new ConflictException('A profile already exists for this account');

        const createdRows = await manager.query(
          `INSERT INTO user_profiles (user_id, profile_kind, display_name)
           VALUES ($1, $2, $3)
           RETURNING id, display_name, created_at`,
          [userId, ProfileKind.Driver, normalizedDisplayName],
        ) as DriverProfileRow[];
        const profile = createdRows[0];
        if (!profile) throw new Error('PostgreSQL did not return the created Driver profile.');

        await this.audit.record({
          actorUserId: userId,
          eventType: 'driver.profile.created.v1',
          resourceType: 'driver_profile',
          resourceId: profile.id,
          requestId,
          source: 'api',
          metadata: { operation: 'created' },
        }, manager);

        return this.toView(profile);
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException('A profile already exists for this account');
      }
      throw error;
    }
  }

  async updateOwnProfile(
    authenticatedUserId: string | undefined,
    displayName: string,
    requestId: string,
  ): Promise<DriverProfileView> {
    const userId = this.requireUserId(authenticatedUserId);
    const normalizedDisplayName = this.normalizeDisplayName(displayName);

    return this.dataSource.transaction(async (manager) => {
      const timestampColumn = await manager.query(`
        SELECT EXISTS (
          SELECT 1 FROM pg_attribute
          WHERE attrelid = to_regclass('public.user_profiles')
            AND attname = 'updated_at' AND NOT attisdropped
        ) AS exists
      `) as UpdatedAtColumnRow[];
      const updateTimestamp = timestampColumn[0]?.exists === true ? ', updated_at = now()' : '';
      const updatedRows = await manager.query(
        `UPDATE user_profiles
         SET display_name = $3${updateTimestamp}
         WHERE user_id = $1 AND profile_kind = $2
         RETURNING id, display_name, created_at`,
        [userId, ProfileKind.Driver, normalizedDisplayName],
      ) as DriverProfileRow[];
      const updated = updatedRows[0];
      if (!updated) throw new NotFoundException('Driver profile not found');

      await this.audit.record({
        actorUserId: userId,
        eventType: 'driver.profile.updated.v1',
        resourceType: 'driver_profile',
        resourceId: updated.id,
        requestId,
        source: 'api',
        metadata: { operation: 'updated', field: 'displayName' },
      }, manager);

      return this.toView(updated);
    });
  }

  private requireUserId(userId: string | undefined): string {
    if (!userId || userId.trim().length === 0) {
      throw new UnauthorizedException('A valid authenticated context is required');
    }
    return userId;
  }

  private normalizeDisplayName(value: string): string {
    const displayName = typeof value === 'string' ? value.trim() : '';
    if (displayName.length === 0 || displayName.length > 120 || /[\u0000-\u001F\u007F]/u.test(displayName)) {
      throw new BadRequestException('Invalid Driver profile data');
    }
    return displayName;
  }

  private isUniqueViolation(error: unknown): boolean {
    if (!(error instanceof QueryFailedError)) return false;
    const driverError = error.driverError as { code?: unknown };
    return driverError.code === '23505';
  }

  private toView(profile: DriverProfileRow): DriverProfileView {
    return {
      id: profile.id,
      displayName: profile.display_name,
      createdAt: profile.created_at instanceof Date ? profile.created_at : new Date(profile.created_at),
    };
  }
}
