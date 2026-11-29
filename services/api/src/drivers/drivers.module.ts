import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { UserProfileEntity } from '../database/entities.js';
import { DriverAccessGuard } from './driver-access.guard.js';
import { DriverController } from './driver.controller.js';
import { DriverRoleGuard } from './driver-role.guard.js';
import { DriverService } from './driver.service.js';
import { DriverVehicleResourceAccessGuard } from './vehicles/driver-vehicle-resource-access.guard.js';
import { DriverVehicleOwnershipResolver } from './vehicles/driver-vehicle-ownership.resolver.js';
import { DriverVehicleResourceResolverRegistry } from './vehicles/driver-vehicle-resource-resolver.registry.js';
import { DriverVehiclesController } from './vehicles/driver-vehicles.controller.js';
import { DriverVehiclesService } from './vehicles/driver-vehicles.service.js';

@Module({
  imports: [AuthModule, AuditModule, TypeOrmModule.forFeature([UserProfileEntity])],
  controllers: [DriverController, DriverVehiclesController],
  providers: [
    DriverAccessGuard,
    DriverRoleGuard,
    DriverService,
    DriverVehiclesService,
    DriverVehicleOwnershipResolver,
    DriverVehicleResourceResolverRegistry,
    DriverVehicleResourceAccessGuard,
  ],
  exports: [DriverService, DriverVehiclesService],
})
export class DriversModule {}
