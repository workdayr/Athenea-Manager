import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  AI_INDEX_INITIAL_DELAY_MS,
  resolveAiIndexIntervalMs,
} from './ai-index.constants.js';
import { AiIndexService } from './ai-index.service.js';

/**
 * F2-08 / SOA: job que vacía la outbox de indexación RAG.
 *
 * Es independiente del request del usuario: si el `ai-service` está caído,
 * los documentos se indexan cuando vuelva, sin revertir la operación de
 * negocio que los creó.
 */
@Injectable()
export class AiIndexWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AiIndexWorker.name);
  private initialTimer?: NodeJS.Timeout;
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly indexer: AiIndexService) {}

  onModuleInit(): void {
    const intervalMs = resolveAiIndexIntervalMs();

    this.initialTimer = setTimeout(() => {
      void this.run('arranque');
    }, AI_INDEX_INITIAL_DELAY_MS);
    this.initialTimer.unref?.();

    this.timer = setInterval(() => {
      void this.run('programado');
    }, intervalMs);
    this.timer.unref?.();

    this.logger.log(
      `Outbox RAG activa; intervalo: ${intervalMs} ms.`,
    );
  }

  onModuleDestroy(): void {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
    }
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  private async run(trigger: string): Promise<void> {
    if (this.running) {
      this.logger.debug(`Outbox RAG (${trigger}): ejecución anterior en curso.`);
      return;
    }
    this.running = true;
    try {
      const summary = await this.indexer.processPending();
      if (summary.scanned > 0) {
        this.logger.log(
          `Outbox RAG (${trigger}): ${summary.indexed} indexados, ` +
            `${summary.deleted} eliminados, ${summary.retrying} reintentos, ` +
            `${summary.failed} fallidos de ${summary.scanned} revisados.`,
        );
      }
    } catch (error) {
      this.logger.error(
        `Falló el job de outbox RAG (${trigger}).`,
        error as Error,
      );
    } finally {
      this.running = false;
    }
  }
}
