import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthService } from './auth.service.js';
import { AuthenticatedRoute, PublicRoute } from './route-access-policy.decorator.js';
import { LoginDto } from './dto/login.dto.js';
import { RefreshDto } from './dto/refresh.dto.js';

@ApiTags('authentication')
@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  @PublicRoute()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Authenticate an active account and issue a token pair' })
  login(@Body() body: LoginDto, @Req() request: Request) {
    return this.auth.login(body.email, body.password, {
      ipAddress: request.ip,
      requestId: request.requestId,
    });
  }

  @Post('refresh')
  @PublicRoute()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate a one-time refresh token' })
  refresh(@Body() body: RefreshDto, @Req() request: Request) {
    return this.auth.refresh(body.refreshToken, request.requestId);
  }

  @Post('logout')
  @AuthenticatedRoute()
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Revoke the active session and its refresh tokens' })
  async logout(@Req() request: Request) {
    await this.auth.logout(request.user!.userId, request.user!.sessionId, request.requestId);
    return { status: 'ok' as const };
  }

  @Get('me')
  @AuthenticatedRoute()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Return the authenticated account and effective permissions' })
  me(@Req() request: Request) {
    return this.auth.currentUser(request.user!.userId);
  }
}
