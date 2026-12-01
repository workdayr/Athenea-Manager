import 'dotenv/config';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { GraphQLSchemaHost } from '@nestjs/graphql';
import { printSchema } from 'graphql';
import { AppModule } from '../app.module.js';
import { buildOpenApiDocument, configureApp } from '../app.setup.js';

/**
 * F4 / SOA: exporta los contratos del backend a `docs/api/`.
 *
 * - `backend.graphql`: SDL de GraphQL (versionado aditivo).
 * - `backend.openapi.json`: REST bajo `/v1`.
 *
 * Uso (desde backend/):
 *   pnpm build && node dist/scripts/export-contracts.js
 *
 * CI compara el resultado con lo versionado para detectar cambios de
 * contrato sin documentar.
 */
async function main(): Promise<void> {
  const outDir = resolve(process.cwd(), '..', 'docs', 'api');
  const app = await NestFactory.create(AppModule, {
    logger: false,
    bodyParser: false,
  });

  configureApp(app);
  await app.init();

  try {
    const { schema } = app.get(GraphQLSchemaHost);
    const openapi = buildOpenApiDocument(app);

    await mkdir(outDir, { recursive: true });
    await writeFile(
      join(outDir, 'backend.graphql'),
      `${printSchema(schema)}\n`,
      'utf8',
    );
    await writeFile(
      join(outDir, 'backend.openapi.json'),
      `${JSON.stringify(openapi, null, 2)}\n`,
      'utf8',
    );
    console.log(`Contratos escritos en ${outDir}`);
  } finally {
    await app.close();
  }
}

await main();
