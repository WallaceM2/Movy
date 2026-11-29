import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { DriverAccessGuard } from '../driver-access.guard.js';
import { RequireDriverProfilePermissions } from '../driver-profile-access.decorator.js';
import { DriverVehicleListQueryDto } from './dto/driver-vehicle-list-query.dto.js';
import { DriverVehicleResponseDto, DriverVehicleListResponseDto } from './dto/driver-vehicle-response.dto.js';
import { DriverVehicleUpdateDto } from './dto/driver-vehicle-update.dto.js';
import { DriverVehicleWriteDto } from './dto/driver-vehicle-write.dto.js';
import { DriverVehicleResourceAccessGuard } from './driver-vehicle-resource-access.guard.js';
import { RequireDriverVehicleResourceAccess } from './driver-vehicle-resource-access.decorator.js';
import { DriverVehiclesService } from './driver-vehicles.service.js';

@ApiTags('driver-vehicles')
@ApiBearerAuth()
@UseGuards(DriverAccessGuard)
@Controller({ path: 'drivers', version: '1' })
export class DriverVehiclesController {
  constructor(private readonly vehicles: DriverVehiclesService) {}

  @Get('me/vehicles')
  @RequireDriverProfilePermissions('driver:vehicles:read:self')
  @ApiOperation({ summary: 'List vehicles owned by the authenticated Driver' })
  @ApiOkResponse({ type: DriverVehicleListResponseDto })
  @ApiUnauthorizedResponse({ description: 'Authentication is required' })
  @ApiForbiddenResponse({ description: 'An active Driver account and permission are required' })
  listOwnVehicles(@Query() query: DriverVehicleListQueryDto, @Req() request: Request) {
    return this.vehicles.listOwnVehicles(request.user?.userId, query);
  }

  @Post('me/vehicles')
  @RequireDriverProfilePermissions('driver:vehicles:create:self')
  @ApiOperation({ summary: 'Register a vehicle for the authenticated Driver' })
  @ApiHeader({ name: 'Idempotency-Key', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiCreatedResponse({ type: DriverVehicleResponseDto })
  @ApiBadRequestResponse({ description: 'Vehicle data or Idempotency-Key is invalid' })
  @ApiConflictResponse({ description: 'The category limit was reached or the key was reused with different data' })
  @ApiUnauthorizedResponse({ description: 'Authentication is required' })
  @ApiForbiddenResponse({ description: 'An active Driver account and permission are required' })
  async createOwnVehicle(
    @Body() body: DriverVehicleWriteDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: Request,
  ) {
    const result = await this.vehicles.createOwnVehicle(
      request.user?.userId,
      body,
      idempotencyKey,
      request.requestId,
    );
    return result.vehicle;
  }

  @Get('me/vehicles/:vehicleId')
  @RequireDriverVehicleResourceAccess('driver:vehicles:read:self')
  @UseGuards(DriverVehicleResourceAccessGuard)
  @ApiOperation({ summary: 'Read a vehicle owned by the authenticated Driver' })
  @ApiOkResponse({ type: DriverVehicleResponseDto })
  @ApiNotFoundResponse({ description: 'Vehicle not found' })
  @ApiUnauthorizedResponse({ description: 'Authentication is required' })
  @ApiForbiddenResponse({ description: 'An active Driver account and permission are required' })
  getOwnVehicle(@Param('vehicleId') vehicleId: string, @Req() request: Request) {
    return this.vehicles.getOwnVehicle(request.user?.userId, vehicleId);
  }

  @Patch('me/vehicles/:vehicleId')
  @RequireDriverVehicleResourceAccess('driver:vehicles:update:self')
  @UseGuards(DriverVehicleResourceAccessGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update a vehicle owned by the authenticated Driver' })
  @ApiOkResponse({ type: DriverVehicleResponseDto })
  @ApiBadRequestResponse({ description: 'Vehicle data is invalid or contains unsupported fields' })
  @ApiConflictResponse({ description: 'A removed vehicle cannot be updated' })
  @ApiNotFoundResponse({ description: 'Vehicle not found' })
  @ApiUnauthorizedResponse({ description: 'Authentication is required' })
  @ApiForbiddenResponse({ description: 'An active Driver account and permission are required' })
  updateOwnVehicle(
    @Param('vehicleId') vehicleId: string,
    @Body() body: DriverVehicleUpdateDto,
    @Req() request: Request,
  ) {
    return this.vehicles.updateOwnVehicle(request.user?.userId, vehicleId, body, request.requestId);
  }

  @Delete('me/vehicles/:vehicleId')
  @RequireDriverVehicleResourceAccess('driver:vehicles:remove:self')
  @UseGuards(DriverVehicleResourceAccessGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Logically remove a vehicle and release its category slot' })
  @ApiOkResponse({ type: DriverVehicleResponseDto })
  @ApiNotFoundResponse({ description: 'Vehicle not found' })
  @ApiUnauthorizedResponse({ description: 'Authentication is required' })
  @ApiForbiddenResponse({ description: 'An active Driver account and permission are required' })
  removeOwnVehicle(@Param('vehicleId') vehicleId: string, @Req() request: Request) {
    return this.vehicles.removeOwnVehicle(request.user?.userId, vehicleId, request.requestId);
  }
}
