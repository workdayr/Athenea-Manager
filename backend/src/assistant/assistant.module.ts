import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { AssistantResolver } from './assistant.resolver.js';
import { AssistantService } from './assistant.service.js';

/**
 * F2-08 / RF-018: modulo del Asistente Virtual RAG.
 * Usa el cliente HTTP compartido de `AiModule`.
 */
@Module({
  imports: [AiModule],
  providers: [AssistantResolver, AssistantService],
})
export class AssistantModule {}
