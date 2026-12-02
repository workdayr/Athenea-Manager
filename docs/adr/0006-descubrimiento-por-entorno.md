# ADR 0006 — Descubrimiento de servicios por entorno

- **Estado:** aceptado
- **Fecha:** 2026-12-01
- **Rama:** `fix/soa`
- **Contexto:** F5 del plan SOA

## Contexto

El criterio SOA de “registro de servicios” puede resolverse con un service
registry dinámico (Consul, etcd, Kubernetes DNS) o con configuración explícita.
El stack tiene cinco piezas principales (`caddy`, `web`, `api`, `documents`,
`ai`) y se despliega en una sola máquina con Docker Compose.

## Decisión

El descubrimiento se hace con **variables de entorno** y nombres de servicio de
Compose:

- `BACKEND_URL` para el BFF de Next.
- `AI_SERVICE_URL`, `AI_CONTENT_BASE_URL` y `AI_CONTENT_ALLOWED_ORIGINS` para
  el RAG y el contenido interno.
- `DOCUMENTS_SERVICE_URL` para el servicio de archivos.
- `DATABASE_URL`, `AI_DATABASE_URL` y `DOCS_DATABASE_URL` para las bases.

Los valores por defecto viven en `.env.example` y en `docker-compose.yml`; no
hay URLs internas hardcodeadas en el código. No se adopta un registry dinámico
porque añadiría otra pieza que operar sin resolver un problema actual.

Se reconsiderará cuando el sistema tenga más de ~5 servicios de dominio,
despliegue multi-host, necesidad de canary/blue-green o réplicas con balanceo
dinámico.

## Consecuencias

- Configuración explícita, inspeccionable y fácil de reproducir en una máquina
  limpia.
- Cambiar un endpoint exige actualizar el entorno y reiniciar el servicio; no
  hay descubrimiento en caliente.
- El riesgo de deriva se mitiga con `.env.example`, `docker compose config` y
  la verificación estática.
