import { Controller, Get, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { HealthService, type HealthCheckResult } from './health.service.js';

/**
 * F1-08: endpoints de salud. Responden 503 cuando la dependencia critica
 * (PostgreSQL) no esta disponible, para que el orquestador retire la
 * instancia del balanceo.
 */
@ApiTags('Salud')
@Controller()
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get('health')
  @ApiOperation({ summary: 'Estado del backend (sin versión, para el orquestador)' })
  async health(@Res({ passthrough: true }) res: Response) {
    return this.respond(res);
  }

  @Get('health/ready')
  @ApiOperation({ summary: 'Readiness del backend' })
  async ready(@Res({ passthrough: true }) res: Response) {
    return this.respond(res);
  }

  private async respond(res: Response): Promise<HealthCheckResult> {
    const result = await this.healthService.check();
    if (result.status !== 'ok') {
      res.status(503);
    }
    return result;
  }
}
