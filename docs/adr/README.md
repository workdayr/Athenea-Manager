# Decisiones de arquitectura (ADR)

Registro de las decisiones que sostienen la arquitectura SOA de Athenea
Manager. Cada ADR sigue el formato: estado, fecha, contexto, decisión y
consecuencias.

| Número | Título | Estado | Fecha |
| --- | --- | --- | --- |
| [0001](0001-objetivo-soa.md) | Objetivo SOA para Athenea Manager | Aceptado | 2026-11-25 |
| [0002](0002-documents-service.md) | `documents-service` como servicio de archivos y antivirus | Aceptado | 2026-12-01 |
| [0003](0003-contratos-y-errores.md) | Contratos versionados y contrato de error común | Aceptado | 2026-12-01 |
| [0004](0004-persistencia-por-servicio.md) | Persistencia propia por servicio | Aceptado | 2026-12-01 |
| [0005](0005-ingesta-por-push-outbox.md) | Ingesta por push con outbox transaccional | Aceptado | 2026-12-01 |
| [0006](0006-descubrimiento-por-entorno.md) | Descubrimiento de servicios por entorno | Aceptado | 2026-12-01 |
| [0007](0007-artefactos-de-ia-fuera-de-la-entrega.md) | Artefactos de herramientas de IA fuera de la entrega | Aceptado | 2026-12-01 |
| [0008](0008-archivos-legacy-y-plan-de-retiro.md) | Archivos legacy y plan de retiro del volumen `uploads` | Aceptado; migración pendiente | 2026-12-01 |

## Cómo añadir un ADR

1. Usa el siguiente número libre y un título corto en kebab-case.
2. Copia la estructura de un ADR existente.
3. Registra la decisión ya tomada, no una propuesta.
4. Añade la fila a la tabla anterior y enlaza el archivo.
