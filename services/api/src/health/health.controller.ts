import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { HealthService } from './health.service.js';

@ApiTags('health')
@Controller({ path: 'health', version: '1' })
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get('live')
  @ApiOperation({ summary: 'Process liveness probe' })
  live(): { status: 'ok' } {
    return this.healthService.live();
  }

  @Get('ready')
  @ApiOperation({ summary: 'Dependency readiness probe' })
  ready(): ReturnType<HealthService['ready']> {
    return this.healthService.ready();
  }
}
