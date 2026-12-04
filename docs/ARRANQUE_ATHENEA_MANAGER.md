# Athenea Manager: guía de arranque desde cero

Documento de despliegue y demostración del proyecto. El servidor corre en un
equipo local (Windows + Docker Desktop), por lo que la demostración se
respalda con esta guía paso a paso y con las verificaciones de cada etapa.

- **Entorno de referencia:** PC personal con Windows, PowerShell y Docker Desktop.
- **Nombre del proyecto Compose (rama `develop`):** `Athenea`.
- **Fecha de la guía:** 4 de diciembre de 2026.

---

## 1. Arquitectura

El navegador solo habla con **Caddy**, el gateway único. Los demás servicios
viven en la red interna de Docker y no publican puertos.

```
Navegador -> Caddy :8080 -> web (Next.js) -> api (NestJS) -> { documents, ai, ollama }
```

| Servicio | Función | Puerto publicado |
|---|---|---|
| `caddy` | Gateway único (HTTP :80 interno) y UI de Mailpit | `8080` y `8025` (solo localhost) |
| `web` | Frontend Next.js (BFF) | no |
| `api` | Backend NestJS (REST `/v1` y GraphQL `/graphql`) | no |
| `ai` | Microservicio RAG (BD propia `athenea_ai`) | no |
| `documents` | Archivos con BD propia `athenea_docs` y volumen propio | no |
| `ollama` | Modelos de lenguaje locales | no |
| `ollama-init` | Descarga los modelos la primera vez y termina | no |
| `postgres` | PostgreSQL con pgvector, para `ai` y `documents` | no |
| `clamav` | Antivirus de archivos subidos (fail closed) | no |
| `mailpit` | SMTP local de captura de correos | no (UI vía Caddy) |

> La base de datos del **backend** no está en el `postgres` de este Compose.
> Se define en `backend/.env` con `DATABASE_URL` (Neon o un Postgres propio).

---

## 2. Requisitos previos

1. **Windows 10/11** con **Docker Desktop** instalado y en ejecución (backend WSL 2).
2. **Git**.
3. Espacio en disco: los modelos de Ollama pesan varios GB (`qwen3:8b` y `qwen3-embedding:0.6b`), más las imágenes de Docker.
4. Conexión a internet en el primer arranque (imágenes, modelos, firmas de ClamAV y acceso a la base de datos del backend).
5. Puertos libres en el equipo: `8080` y `8025`.

Verificación:

```powershell
docker --version
docker compose version
git --version
```

---

## 3. Obtener el código

```powershell
git clone https://github.com/workdayr/Athenea-Manager.git
cd Athenea-Manager
git checkout develop
```

Todos los comandos siguientes se ejecutan en la carpeta raíz del proyecto,
la que contiene `docker-compose.yml`.

---

## 4. Configurar variables de entorno

Los archivos `.env` **no están en git**. Cada servicio tiene un `.env.example`
que se copia y se completa:

```powershell
Copy-Item .env.example .env
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
Copy-Item ai-service\.env.example ai-service\.env
Copy-Item documents-service\.env.example documents-service\.env
```

Valores a revisar:

- `backend/.env`: **`DATABASE_URL`** (Neon o Postgres propio) y los secretos de autenticación.
- `.env` de la raíz (opcional): `CADDY_HTTP_PORT` (por defecto `8080`) y `CADDY_MAILPIT_PORT` (por defecto `8025`).
- Los demás tienen valores por defecto funcionales para desarrollo.

Si falta alguno, Compose falla con un mensaje como
`env file ...\ai-service\.env not found`. Se soluciona copiando el `.env.example` correspondiente.

---

## 5. Primer arranque

```powershell
docker compose -p Athenea up -d --build
```

- `-p Athenea` fija el nombre del proyecto. Todos los volúmenes se crean con ese prefijo (`Athenea_pgdata`, `Athenea_ollama`, etc.).
- `--build` reconstruye las imágenes con el código actual.

### Qué ocurre en el primer arranque

1. Se construyen `api`, `web`, `ai` y `documents`.
2. `postgres` inicializa las bases `athenea_ai` y `athenea_docs` con los scripts de `docker/postgres/init`.
3. `clamav` descarga firmas de virus (puede tardar hasta 3 minutos).
4. `ollama-init` descarga `qwen3:8b` y `qwen3-embedding:0.6b`. **Es la etapa más lenta**: depende de la conexión y descarga varios GB. Solo ocurre la primera vez.
5. `ai` queda saludable cuando Ollama y su esquema están listos.
6. `api` y `web` pasan su healthcheck, y por último `caddy` queda disponible.

### Seguir el progreso

```powershell
docker compose -p Athenea ps
docker compose -p Athenea logs -f ollama-init
```

El arranque terminó cuando los servicios muestran estado `healthy`
(`ollama-init` aparece como `Exited (0)`, y es lo esperado).

---

## 6. Verificación

| Comprobación | Resultado esperado |
|---|---|
| `http://localhost:8080` | Pantalla de la aplicación |
| `http://localhost:8025` | Interfaz de Mailpit con los correos capturados |
| `docker compose -p Athenea ps` | Servicios en `healthy` / `running` |
| `docker compose -p Athenea exec ollama ollama list` | Aparecen `qwen3:8b` y `qwen3-embedding:0.6b` |
| `docker compose -p Athenea logs api --tail 50` | `Nest application successfully started` |

En los logs de `api` también se ven activos los procesos programados: outbox
RAG, SLA de revisión, retención de datos, dictámenes PDF, archivado
automático y outbox de correo.

---

## 7. Operación diaria

```powershell
# Levantar (sin reconstruir)
docker compose -p Athenea up -d

# Ver estado y logs
docker compose -p Athenea ps
docker compose -p Athenea logs api --tail 100

# Apagar conservando datos
docker compose -p Athenea down
```

> **Nunca usar `down -v` en el proyecto principal.** Esa opción borra los
> volúmenes (base de datos de `ai` y `documents`, archivos subidos, modelos de Ollama).

---

## 8. Actualizar después de un Pull Request

Tras fusionar cambios en `develop`:

```powershell
git checkout develop
git pull origin develop
docker compose -p Athenea up -d --build
```

Sin `--build`, Compose reutiliza las imágenes antiguas y se seguiría
ejecutando el código anterior. Además:

- Comparar cada `.env.example` con su `.env`: los `.env` no se actualizan solos.
- Si el PR cambió `prisma/schema.prisma` o agregó migraciones y no se aplican en el arranque:
  ```powershell
  docker compose -p Athenea exec api npx prisma migrate deploy
  ```

---
