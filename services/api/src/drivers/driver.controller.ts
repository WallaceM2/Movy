import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post, Req, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { DriverProfileWriteDto } from './dto/driver-profile-write.dto.js';
import { DriverProfileResponseDto } from './driver-profile-response.dto.js';
import { DriverAccessGuard } from './driver-access.guard.js';
import { RequireDriverProfilePermissions } from './driver-profile-access.decorator.js';
import { DriverService } from './driver.service.js';

@ApiTags('drivers')
@ApiBearerAuth()
@UseGuards(DriverAccessGuard)
@Controller({ path: 'drivers', version: '1' })
export class DriverController {
  constructor(private readonly drivers: DriverService) {}

  @Get('me')
  @RequireDriverProfilePermissions('profile:read:self')
  @ApiOperation({ summary: 'Return the authenticated Driver profile' })
  @ApiOkResponse({ type: DriverProfileResponseDto })
  @ApiUnauthorizedResponse({ description: 'Authentication is required' })
  @ApiForbiddenResponse({ description: 'An active Driver account and required permission are required' })
  @ApiNotFoundResponse({ description: 'Driver profile not found' })
  getOwnProfile(@Req() request: Request) {
    return this.drivers.getOwnProfile(request.user?.userId);
  }

  @Post('me')
  @RequireDriverProfilePermissions('profile:update:self')
  @ApiOperation({ summary: 'Initialize the authenticated Driver profile' })
  @ApiCreatedResponse({ type: DriverProfileResponseDto })
  @ApiBadRequestResponse({ description: 'Profile data is invalid or contains unsupported fields' })
  @ApiUnauthorizedResponse({ description: 'Authentication is required' })
  @ApiForbiddenResponse({ description: 'An active Driver account and required permission are required' })
  @ApiConflictResponse({ description: 'A profile already exists for this account' })
  initializeOwnProfile(@Body() body: DriverProfileWriteDto, @Req() request: Request) {
    return this.drivers.initializeOwnProfile(request.user?.userId, body.displayName, request.requestId);
  }

  @Patch('me')
  @RequireDriverProfilePermissions('profile:update:self')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update the authenticated Driver profile' })
  @ApiOkResponse({ type: DriverProfileResponseDto })
  @ApiBadRequestResponse({ description: 'Profile data is invalid or contains unsupported fields' })
  @ApiUnauthorizedResponse({ description: 'Authentication is required' })
  @ApiForbiddenResponse({ description: 'An active Driver account and required permission are required' })
  @ApiNotFoundResponse({ description: 'Driver profile not found' })
  updateOwnProfile(@Body() body: DriverProfileWriteDto, @Req() request: Request) {
    return this.drivers.updateOwnProfile(request.user?.userId, body.displayName, request.requestId);
  }
}
