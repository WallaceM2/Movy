import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { DriverVehicleCategory, DriverVehicleStatus } from '../driver-vehicle.types.js';

export class DriverVehicleResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: ['car', 'motorcycle'] })
  category!: DriverVehicleCategory;

  @ApiProperty()
  make!: string;

  @ApiProperty()
  model!: string;

  @ApiProperty()
  version!: string;

  @ApiProperty()
  manufactureYear!: number;

  @ApiProperty()
  modelYear!: number;

  @ApiProperty()
  color!: string;

  @ApiProperty()
  plate!: string;

  @ApiPropertyOptional({ nullable: true })
  carSpecs!: { doorCount: number | null; seatCount: number | null; airConditioning: boolean | null } | null;

  @ApiPropertyOptional({ nullable: true })
  motorcycleSpecs!: { displacementCc: number | null } | null;

  @ApiProperty({ enum: ['draft', 'removed'] })
  status!: DriverVehicleStatus;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  @ApiPropertyOptional({ nullable: true })
  removedAt!: Date | null;
}

export class DriverVehicleListResponseDto {
  @ApiProperty({ type: [DriverVehicleResponseDto] })
  items!: DriverVehicleResponseDto[];

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  offset!: number;

  @ApiProperty()
  hasMore!: boolean;
}
