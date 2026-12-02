# ADR 0004 — Persistencia propia por servicio

- **Estado:** aceptado
- **Fecha:** 2026-12-01
- **Rama:** `fix/soa`
- **Contexto:** F1, F3 y F5 del plan SOA

## Contexto

El monolito y el `ai-service` compartían la misma base de datos. El
`ai-service` leía `"Document"` y `"ProjectDocument"` directamente, y el
backend era el único dueño real del esquema. Eso impedía hablar de servicios
independientes y acoplaba los despliegues.

## Decisión

Cada servicio tiene una base lógica y un rol propios:

| Servicio | Base | Rol |
| --- | --- | --- |
| `api` | `athenea_core` | rol del backend |
| `ai-service` | `athenea_ai` | `ai_user` |
| `documents-service` | `athenea_docs` | `docs_user` |

Ningún servicio lee tablas de otro. En desarrollo, las tres bases pueden vivir
en el mismo servidor Postgres de Compose (solo `athenea_ai` y `athenea_docs`;
`athenea_core` apunta a Neon o a un Postgres externo). En producción pueden
separarse en proyectos o instancias distintas sin cambiar el código, porque
cada servicio recibe su propia `*_DATABASE_URL`.

El aislamiento es **lógico**, no físico: en desarrollo se comparte el servidor
Postgres, pero no las bases, los roles ni las credenciales.

## Consecuencias

- Cada servicio aplica sus propias migraciones y respaldos.
- Un error de consulta cruzada se detecta en revisión y en la verificación
  estática (`scripts/verify-soa.sh`).
- El coste operativo sube (tres bases y tres roles), pero el despliegue y la
  seguridad ganan independencia.
- Los detalles de `documents-service` están en el ADR 0002 y los de ingesta en
  el ADR 0005.
