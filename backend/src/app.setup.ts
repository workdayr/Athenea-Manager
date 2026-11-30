import type { INestApplication } from '@nestjs/common';
import type { OpenAPIObject } from '@nestjs/swagger';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ApiExceptionFilter } from './common/errors/api-exception.filter.js';
import { requestIdMiddleware } from './common/errors/request-id.middleware.js';

/**
 * F4 / SOA: version del contrato HTTP publico del backend. Todo lo que
 * consume el BFF vive bajo `/v1`; `health` y `graphql` quedan fuera porque
 * el orquestador y Apollo los publican en rutas fijas.
 */
export const API_PREFIX = 'v1';

/** Configuracion comun a `main.ts` y al exportador de contratos. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix(API_PREFIX, {
    exclude: ['health', 'health/ready', 'graphql'],
  });
  app.use(requestIdMiddleware);
  app.useGlobalFilters(new ApiExceptionFilter());
}

/** Documento OpenAPI que se publica en `/v1/openapi.json`. */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Athenea Manager API')
    .setDescription(
      'API de dominio del backend NestJS. GraphQL se publica en /graphql; ' +
        'este contrato cubre los endpoints REST (multipart, descargas y ' +
        'exportaciones).',
    )
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();

  return SwaggerModule.createDocument(app, config, {
    ignoreGlobalPrefix: false,
  });
}

/**
 * Publica el JSON del contrato siempre y la UI solo fuera de produccion.
 * El prefijo global se aplica automaticamente al path (`/v1/openapi.json`).
 */
export function setupOpenApi(app: INestApplication): void {
  const document = buildOpenApiDocument(app);
  SwaggerModule.setup('docs', app, document, {
    ui: process.env['NODE_ENV'] !== 'production',
    raw: ['json'],
    jsonDocumentUrl: 'openapi.json',
    useGlobalPrefix: true,
  });
}
