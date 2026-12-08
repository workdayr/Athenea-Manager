/**
 * Interruptores operativos del backend.
 *
 * El panel `/ops` aun no esta implementado: de momento se controlan por
 * variables de entorno y permanecen habilitados por defecto. Sirven para
 * degradar el servicio sin desplegar codigo nuevo (p. ej. apagar el correo
 * saliente o bloquear subidas si el antivirus no esta disponible).
 */
export interface OpsFlags {
  /** Permite guardar archivos en el documents-service. */
  storage: boolean;
  /** Exige el analisis antivirus antes de guardar (fail closed). */
  antivirus: boolean;
  /** Permite enviar los correos encolados en la outbox. */
  email: boolean;
}

const DISABLED_VALUES = new Set(['0', 'false', 'off', 'no', 'disabled']);

function readFlag(name: string, fallback = true): boolean {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') {
    return fallback;
  }
  return !DISABLED_VALUES.has(value.trim().toLowerCase());
}

export function opsFlags(): OpsFlags {
  return {
    storage: readFlag('OPS_STORAGE_ENABLED'),
    antivirus: readFlag('OPS_ANTIVIRUS_ENABLED'),
    email: readFlag('OPS_EMAIL_ENABLED'),
  };
}
