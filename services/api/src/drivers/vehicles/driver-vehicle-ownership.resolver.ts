import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

export interface DriverVehicleResourceSnapshot {
  resourceType: 'driver_vehicle';
  resourceId: string;
  ownerUserId: string;
}

interface DriverVehicleOwnerRow {
  id: string;
  user_id: string;
}

@Injectable()
export class DriverVehicleOwnershipResolver {
  readonly resourceType = 'driver_vehicle' as const;

  constructor(private readonly dataSource: DataSource) {}

  async resolve(resourceId: string): Promise<DriverVehicleResourceSnapshot | null> {
    const rows = await this.dataSource.query(
      `SELECT v.id, p.user_id
       FROM driver_vehicles v
       INNER JOIN user_profiles p ON p.id = v.driver_profile_id AND p.profile_kind = 'driver'
       WHERE v.id = $1`,
      [resourceId],
    ) as DriverVehicleOwnerRow[];
    const row = rows[0];
    if (!row) return null;
    return { resourceType: this.resourceType, resourceId: row.id, ownerUserId: row.user_id };
  }
}
