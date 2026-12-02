# web — frontend Next.js de Athenea Manager

Aplicación Next.js que hace de **BFF y UI**. El navegador solo habla con Caddy;
Next reescribe `/api/*` hacia el backend NestJS (`api:3001` en Compose o
`http://localhost:3001` en desarrollo nativo). El backend y los microservicios
no se exponen directamente al navegador.

## Comandos

```bash
pnpm install
pnpm dev      # desarrollo en http://localhost:3000
pnpm build    # build de producción (standalone)
pnpm start    # sirve el build
pnpm lint     # ESLint
```

Con Docker Compose, el build se hace dentro de la imagen y Caddy publica la
aplicación en <http://localhost:8080>.

## Variables de entorno

Copia `frontend/.env.example` a `frontend/.env`:

| Variable | Uso |
| --- | --- |
| `BACKEND_URL` | URL del backend para los `rewrites()` del BFF. Se evalúa en **build time**; en Compose debe ser `http://api:3001`. |
| `ALLOWED_DEV_ORIGINS` | Orígenes extra permitidos por `next dev` para HMR/fuentes (lista separada por comas). |
| `NEXT_PUBLIC_API_URL` | Opcional; si se deja vacío, el cliente usa el mismo origen y los rewrites. |

## Rutas proxeadas

`next.config.ts` reescribe, entre otras:

- `/api/auth/*` → `BACKEND_URL/api/auth/*`
- `/api/graphql` → `BACKEND_URL/graphql`
- `/api/projects/*` → `BACKEND_URL/v1/projects/*`
- `/api/documents/*` → `BACKEND_URL/v1/documents/*`
- `/api/reports/*` → `BACKEND_URL/v1/reports/*`

Así el navegador evita CORS y nunca conoce la URL interna del API.

## Nota sobre `AGENTS.md`

`next dev` regenera `frontend/AGENTS.md`. El archivo está ignorado por
`.gitignore` y no debe versionarse; si aparece como cambio pendiente, revisa
que el patrón siga vigente.

## Documentación

- [README raíz](../README.md)
- [Contratos de API](../docs/api/README.md)
- [Decisiones de arquitectura](../docs/adr/)
