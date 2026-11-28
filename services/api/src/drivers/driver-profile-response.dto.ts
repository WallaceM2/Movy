import { ApiProperty } from '@nestjs/swagger';

export class DriverProfileResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, nullable: true, maxLength: 120 })
  displayName!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}
