import { Transform } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class DriverProfileWriteDto {
  @ApiProperty({ example: 'Nome de exibição', minLength: 1, maxLength: 120 })
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  @Matches(/^[^\u0000-\u001F\u007F]+$/u)
  displayName!: string;
}
