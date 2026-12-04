'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast-provider';
import { STATUS_LABELS } from '@/lib/dashboard';
import {
  fetchAvailableTransitions,
  transitionErrorMessage,
  transitionProjectStatus,
  type AvailableTransition,
} from '@/lib/projects';

/**
 * F1-02 / RF-003: acciones para avanzar el ciclo de vida del proyecto.
 *
 * El backend calcula que transiciones puede ejecutar el visor segun la matriz
 * de roles y el estado actual; esta UI solo las muestra. Las transiciones que
 * exigen justificacion abren un modal antes de enviar la mutacion.
 */
const TRANSITION_LABELS: Record<string, string> = {
  'Draft->Proposed': 'Enviar a revisión',
  'Proposed->Under_Review': 'Enviar a revisión',
  'Proposed->Approved': 'Aprobar',
  'Proposed->Rejected': 'Rechazar',
  'Under_Review->Approved': 'Aprobar',
  'Under_Review->Rejected': 'Rechazar',
  'Under_Review->Under_Review': 'Mantener en revisión',
  'Approved->Active': 'Activar',
  'Active->Completed': 'Marcar completado',
  'Active->Suspended': 'Suspender',
  'Suspended->Active': 'Reactivar',
  'Suspended->Closed': 'Cerrar',
  'Completed->Closed': 'Cerrar',
  'Rejected->Closed': 'Cerrar',
};

function transitionLabel(from: string, to: string): string {
  return (
    TRANSITION_LABELS[`${from}->${to}`] ??
    `Cambiar a ${STATUS_LABELS[to] ?? to}`
  );
}

export function LifecycleActions({
  projectId,
  status,
  readOnly = false,
  onChanged,
}: {
  projectId: number;
  status: string;
  readOnly?: boolean;
  onChanged?: () => void;
}) {
  const toast = useToast();
  const [transitions, setTransitions] = useState<AvailableTransition[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<AvailableTransition | null>(null);
  const [justification, setJustification] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await fetchAvailableTransitions(projectId);
      setTransitions(rows);
    } catch {
      // Un fallo al consultar no debe romper el resto del panel; el error
      // real se muestra si el usuario intenta ejecutar una transicion.
      setTransitions([]);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (readOnly) {
      return;
    }
    // Se difiere el arranque para no encadenar renders en el efecto.
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load, readOnly]);

  async function runTransition(target: AvailableTransition, reason: string) {
    setBusy(target.toStatus);
    try {
      const result = await transitionProjectStatus({
        projectId,
        toStatus: target.toStatus,
        justification: reason,
      });
      toast.success(
        `El proyecto pasó a ${STATUS_LABELS[result.newStatus] ?? result.newStatus}.`,
        'Ciclo de vida actualizado',
      );
      setPending(null);
      setJustification('');
      await load();
      onChanged?.();
    } catch (error: unknown) {
      toast.error(
        transitionErrorMessage(error),
        'No se pudo cambiar el estado',
      );
    } finally {
      setBusy(null);
    }
  }

  function handleClick(target: AvailableTransition) {
    if (target.requiresJustification) {
      setJustification('');
      setPending(target);
      return;
    }
    void runTransition(target, '');
  }

  if (readOnly || loading || transitions.length === 0) {
    return null;
  }

  const modalBusy = busy !== null && pending !== null && busy === pending.toStatus;

  return (
    <>
      {transitions.map((target) => (
        <Button
          key={target.toStatus}
          size="sm"
          variant={target.toStatus === 'Rejected' ? 'danger' : 'secondary'}
          loading={busy === target.toStatus}
          disabled={busy !== null}
          onClick={() => handleClick(target)}
        >
          {transitionLabel(status, target.toStatus)}
        </Button>
      ))}

      <Modal
        open={pending !== null}
        onClose={() => {
          if (busy === null) {
            setPending(null);
            setJustification('');
          }
        }}
        title="Justificación obligatoria"
        description={
          pending
            ? `Para ${transitionLabel(status, pending.toStatus).toLowerCase()} se requiere una justificación (RF-019).`
            : undefined
        }
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={modalBusy}
              onClick={() => {
                setPending(null);
                setJustification('');
              }}
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              loading={modalBusy}
              disabled={!justification.trim()}
              onClick={() => {
                if (pending) {
                  void runTransition(pending, justification);
                }
              }}
            >
              Confirmar
            </Button>
          </>
        }
      >
        <label className="block text-xs font-medium text-ink">
          Justificación
          <textarea
            value={justification}
            maxLength={4000}
            rows={4}
            onChange={(event) => setJustification(event.target.value)}
            className="mt-1 w-full rounded-md border border-line px-3 py-2 text-sm text-ink focus:border-brand-400 focus:outline-none"
            placeholder="Describe el motivo de la transición"
          />
        </label>
      </Modal>
    </>
  );
}
