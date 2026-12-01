import { Module } from '@nestjs/common';
import { AiClientService } from './ai-client.service.js';
import { AiIndexService } from './ai-index.service.js';
import { AiIndexWorker } from './ai-index.worker.js';
import { InternalAiContentController } from './internal-ai-content.controller.js';

/**
 * F2-08 / SOA: integración con el `ai-service`.
 *
 * - `AiClientService`: contrato HTTP común (token, timeout, errores).
 * - `AiIndexWorker`: outbox transaccional de indexación.
 * - `InternalAiContentController`: entrega de PDFs al `ai-service`.
 */
@Module({
  controllers: [InternalAiContentController],
  providers: [AiClientService, AiIndexService, AiIndexWorker],
  exports: [AiClientService],
})
export class AiModule {}
