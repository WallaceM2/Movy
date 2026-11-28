import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { UserProfileEntity } from '../database/entities.js';
import { DriverAccessGuard } from './driver-access.guard.js';
import { DriverController } from './driver.controller.js';
import { DriverRoleGuard } from './driver-role.guard.js';
import { DriverService } from './driver.service.js';

@Module({
  imports: [AuthModule, AuditModule, TypeOrmModule.forFeature([UserProfileEntity])],
  controllers: [DriverController],
  providers: [DriverAccessGuard, DriverRoleGuard, DriverService],
  exports: [DriverService],
})
export class DriversModule {}
