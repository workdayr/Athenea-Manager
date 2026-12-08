'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AuthedShell } from '@/components/dashboard/authed-shell';
import { Icon } from '@/components/dashboard/icons';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/ui/error-state';
import { NoAccess } from '@/components/ui/no-access';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { STATUS_LABELS, formatDate } from '@/lib/dashboard';
import { getApolloClient, graphqlErrorCode } from '@/lib/apollo-client';
import {
  REVIEW_STATUS_LABELS,
  type DocumentReviewStatus,
} from '@/lib/documents';
import {
  ETHICS_REVIEW_QUEUE_QUERY,
  ethicsFlags,
  type EthicsReviewItem,
} from '@/lib/ethics-review';

const ALLOWED_ROLES = ['ETHICS_COMMITTEE', 'ADMINISTRATOR', 'COORDINATOR'];

const STATUS_TONES: Record<DocumentReviewStatus, string> = {
  Pending: 'border-warning-line bg-warning-soft text-warning',
  Approved: 'border-success-line bg-success-soft text-success',
  Rejected: 'border-danger-line bg-danger-soft text-danger',
};

/**
 * F1-11 / BR-006: cola de proyectos con investigacion sensible.
 * El Comite de Etica localiza el expediente y revisa la aprobacion de
 * etica desde la pagina de documentos del proyecto.
 */
export default function EthicsReviewListPage() {
  return (
    <AuthedShell
      activeId="etica"
      searchPlaceholder="Buscar proyectos con revisión de ética…"
    >
      {(user) => (
        <EthicsReviewContent canReview={ALLOWED_ROLES.includes(user.role)} />
      )}
    </AuthedShell>
  );
}

function EthicsReviewContent({ canReview }: { canReview: boolean }) {
  const [items, setItems] = useState<EthicsReviewItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!canReview) {
      return;
    }
    let active = true;
    getApolloClient()
      .query<{ ethicsReviewQueue: EthicsReviewItem[] }>({
        query: ETHICS_REVIEW_QUEUE_QUERY,
        fetchPolicy: 'network-only',
      })
      .then((result) => {
        if (active) {
          setItems(result.data?.ethicsReviewQueue ?? []);
        }
      })
      .catch((queryError: unknown) => {
        if (active) {
          setItems(null);
          setError(
            graphqlErrorCode(queryError) === 'FORBIDDEN'
              ? 'Tu cuenta no tiene permisos para revisar aprobaciones de ética.'
              : 'No pudimos cargar los proyectos con revisión de ética.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, [canReview, reloadKey]);

  if (!canReview) {
    return (
      <NoAccess
        title="Revisión reservada al Comité de Ética"
        description="Solo el Comité de Ética, la Coordinación o la Administración pueden revisar aprobaciones de ética. Si crees que es un error, contacta al administrador del sistema."
      />
    );
  }

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: 'Panel', href: '/dashboard' },
          { label: 'Revisión de ética' },
        ]}
      />

      <PageHeader
        title="Aprobaciones de ética pendientes"
        description="Proyectos con seres humanos, animales o datos sensibles que requieren validación ética."
      />

      {error && (
        <ErrorState
          className="min-h-[280px] justify-center bg-white"
          title="No pudimos cargar la cola de ética"
          description={error}
          onRetry={() => {
            setError(null);
            setItems(null);
            setReloadKey((key) => key + 1);
          }}
        />
      )}

      {!error && items === null && <EthicsSkeleton />}

      {!error && items !== null && items.length === 0 && (
        <EmptyState
          className="bg-white px-6 py-12"
          icon={<Icon name="shield" className="h-5 w-5" />}
          title="No hay aprobaciones de ética pendientes"
          description="Cuando un Investigador Principal adjunte una aprobación de ética en un proyecto con investigación sensible, aparecerá aquí."
        />
      )}

      {!error && items !== null && items.length > 0 && (
        <ul className="space-y-3">
          {items.map((item) => {
            const flags = ethicsFlags(item);
            return (
              <li
                key={item.projectId}
                className="rounded-xl border border-line bg-white p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted">
                      Proyecto #{item.projectId} ·{' '}
                      {STATUS_LABELS[item.status] ?? item.status}
                    </p>
                    <h2 className="mt-1 text-base font-semibold leading-snug text-ink">
                      {item.title}
                    </h2>
                    {item.piName && (
                      <p className="mt-1 text-[12px] text-muted">
                        Investigador Principal: {item.piName}
                      </p>
                    )}
                  </div>

                  {item.ethicsReviewStatus && (
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[10.5px] font-semibold ${STATUS_TONES[item.ethicsReviewStatus]}`}
                    >
                      <Icon name="shield" className="h-3 w-3" />
                      {REVIEW_STATUS_LABELS[item.ethicsReviewStatus]}
                    </span>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {flags.map((flag) => (
                    <span
                      key={flag}
                      className="rounded-full border border-line-strong bg-surface px-2 py-0.5 text-[10.5px] font-medium text-ink"
                    >
                      {flag}
                    </span>
                  ))}
                  {item.ethicsFileName ? (
                    <span className="text-[11.5px] text-muted">
                      · {item.ethicsFileName}
                      {item.ethicsUploadedAt
                        ? ` (${formatDate(item.ethicsUploadedAt)})`
                        : ''}
                    </span>
                  ) : (
                    <span className="text-[11.5px] text-warning">
                      · Aún sin documento de aprobación de ética
                    </span>
                  )}
                </div>

                <Link
                  href={`/projects/${item.projectId}/documents`}
                  className="group mt-4 inline-flex items-center gap-1 rounded text-[13px] font-semibold text-brand-700 transition-colors duration-150 hover:text-brand-800"
                >
                  {item.canReview && item.ethicsDocumentId
                    ? 'Revisar aprobación de ética'
                    : 'Abrir expediente'}
                  <Icon
                    name="chevronRight"
                    className="h-3.5 w-3.5 transition-transform duration-150 ease-snappy group-hover:translate-x-0.5"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function EthicsSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true">
      <span className="sr-only">Cargando proyectos…</span>
      {[0, 1, 2].map((index) => (
        <div
          key={index}
          aria-hidden="true"
          className="rounded-xl border border-line bg-white p-5"
        >
          <Skeleton className="h-2.5 w-40" />
          <Skeleton className="mt-2 h-4 w-3/4" />
          <Skeleton className="mt-4 h-3 w-28" />
        </div>
      ))}
    </div>
  );
}
