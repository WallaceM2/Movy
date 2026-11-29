import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { DriverVehicleSpecsMatchCategoryValidator } from '../driver-vehicle.dto-validators.js';
import type { DriverVehicleCategory } from '../driver-vehicle.types.js';

class CarVehicleSpecsDto {
  @ApiPropertyOptional({ minimum: 1 })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  doorCount?: number | null;

  @ApiPropertyOptional({ minimum: 1 })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  seatCount?: number | null;

  @ApiPropertyOptional()
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsBoolean()
  airConditioning?: boolean | null;
}

class MotorcycleVehicleSpecsDto {
  @ApiPropertyOptional({ minimum: 1 })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  displacementCc?: number | null;
}

export class DriverVehicleWriteDto {
  @ApiProperty({ enum: ['car', 'motorcycle'] })
  @IsIn(['car', 'motorcycle'])
  @Validate(DriverVehicleSpecsMatchCategoryValidator)
  category!: DriverVehicleCategory;

  @ApiProperty()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MaxLength(100)
  make!: string;

  @ApiProperty()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MaxLength(120)
  model!: string;

  @ApiProperty()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MaxLength(120)
  version!: string;

  @ApiProperty({ minimum: 1, maximum: 9999 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(9999)
  manufactureYear!: number;

  @ApiProperty({ minimum: 1, maximum: 9999 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(9999)
  modelYear!: number;

  @ApiProperty()
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MaxLength(80)
  color!: string;

  @ApiProperty({ maxLength: 20 })
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toUpperCase() : value)
  @IsString()
  @MaxLength(20)
  plate!: string;

  @ApiPropertyOptional({ type: CarVehicleSpecsDto })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @ValidateNested()
  @Type(() => CarVehicleSpecsDto)
  carSpecs?: CarVehicleSpecsDto | null;

  @ApiPropertyOptional({ type: MotorcycleVehicleSpecsDto })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @ValidateNested()
  @Type(() => MotorcycleVehicleSpecsDto)
  motorcycleSpecs?: MotorcycleVehicleSpecsDto | null;
}
