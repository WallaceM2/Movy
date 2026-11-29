import { Transform, Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import type { DriverVehicleCarSpecsInput, DriverVehicleMotorcycleSpecsInput } from '../driver-vehicle.types.js';

class CarVehicleSpecsPatchDto implements DriverVehicleCarSpecsInput {
  @ApiPropertyOptional({ minimum: 1, nullable: true })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  doorCount?: number | null;

  @ApiPropertyOptional({ minimum: 1, nullable: true })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  seatCount?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @IsBoolean()
  airConditioning?: boolean | null;
}

class MotorcycleVehicleSpecsPatchDto implements DriverVehicleMotorcycleSpecsInput {
  @ApiPropertyOptional({ minimum: 1, nullable: true })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  displacementCc?: number | null;
}

export class DriverVehicleUpdateDto {
  @ApiPropertyOptional()
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MaxLength(100)
  make?: string;

  @ApiPropertyOptional()
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MaxLength(120)
  model?: string;

  @ApiPropertyOptional()
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MaxLength(120)
  version?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 9999 })
  @ValidateIf((_object, value) => value !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(9999)
  manufactureYear?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 9999 })
  @ValidateIf((_object, value) => value !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(9999)
  modelYear?: number;

  @ApiPropertyOptional()
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MaxLength(80)
  color?: string;

  @ApiPropertyOptional({ maxLength: 20 })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toUpperCase() : value)
  @IsString()
  @MaxLength(20)
  plate?: string;

  @ApiPropertyOptional({ type: CarVehicleSpecsPatchDto, nullable: true })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @ValidateNested()
  @Type(() => CarVehicleSpecsPatchDto)
  carSpecs?: CarVehicleSpecsPatchDto | null;

  @ApiPropertyOptional({ type: MotorcycleVehicleSpecsPatchDto, nullable: true })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @ValidateNested()
  @Type(() => MotorcycleVehicleSpecsPatchDto)
  motorcycleSpecs?: MotorcycleVehicleSpecsPatchDto | null;
}
