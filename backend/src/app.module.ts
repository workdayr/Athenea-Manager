import { Module } from '@nestjs/common';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { GraphQLModule } from '@nestjs/graphql';
import { AdminModule } from './admin/admin.module.js';
import { AiModule } from './ai/ai.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ArchiveModule } from './archive/archive.module.js';
import { AssistantModule } from './assistant/assistant.module.js';
import { AuditModule } from './audit/audit.module.js';
import { CallsModule } from './calls/calls.module.js';
import { DocumentUploadModule } from './document_upload/document-upload.module.js';
import { DocumentsModule } from './documents/documents.module.js';
import { HealthModule } from './health/health.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { ProductsModule } from './products/products.module.js';
import { ProposalEvaluationModule } from './proposal_evaluation/proposal-evaluation.module.js';
import { ProposalVersionsModule } from './proposal_versions/proposal-versions.module.js';
import { ProjectsModule } from './projects/projects.module.js';
import { MilestonesModule } from './milestones/milestones.module.js';
import { ReportingModule } from './reporting/reporting.module.js';
import { SearchModule } from './search/search.module.js';
import { TeamsModule } from './teams/teams.module.js';
@Module({
  imports: [
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      // Esquema en memoria (sin archivo generado en el repo).
      autoSchemaFile: true,
      path: '/graphql',
      introspection: process.env['NODE_ENV'] !== 'production',
      context: ({ req }: { req: unknown }) => ({ req }),
      // RNF-010: nunca exponer stacktraces ni detalles internos.
      formatError: (error) => ({
        message: error.message,
        extensions: {
          code: (error.extensions?.['code'] as string) ?? 'INTERNAL_ERROR',
          field: (error.extensions?.['field'] as string | null) ?? null,
        },
      }),
    }),
    ProjectsModule,
    CallsModule,
    ProposalEvaluationModule,
    DocumentUploadModule,
    DocumentsModule,
    MilestonesModule,
    ReportingModule,
    ArchiveModule,
    NotificationsModule,
    HealthModule,
    AuditModule,
    AdminModule,
    ProductsModule,
    ProposalVersionsModule,
    SearchModule,
    TeamsModule,
    AssistantModule,
    AiModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
