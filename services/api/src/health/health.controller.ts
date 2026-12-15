import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PublicRoute } from '../auth/route-access-policy.decorator.js';
import { HealthService } from './health.service.js';

@ApiTags('health')
@Controller({ path: 'health', version: '1' })
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get('live')
  @PublicRoute()
  @ApiOperation({ summary: 'Process liveness probe' })
  live(): { status: 'ok' } {
    return this.healthService.live();
  }

  @Get('ready')
  @PublicRoute()
  @ApiOperation({ summary: 'Dependency readiness probe' })
  ready(): ReturnType<HealthService['ready']> {
    return this.healthService.ready();
  }
}
