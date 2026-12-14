# CI/CD con GitHub Actions — SIBERICA

El repositorio incluye workflows automatizados en `.github/workflows/` para validar calidad, ejecutar la suite completa contra PostgreSQL + Redis reales, construir la imagen Docker y desplegar automáticamente a **Testing** y **Producción**.

---

## 1. Workflows Configurados en el Repositorio

| Archivo | Disparador | Qué hace |
|---|---|---|
| `.github/workflows/ci-cd-deploy.yml` | Push a `develop` / `main`, PRs o ejecución manual (`workflow_dispatch`) | **1)** Ejecuta `tsc --noEmit`, `vite build` y los 31 tests (`npm test`) con PostgreSQL 18 y Redis 7 reales.<br>**2)** Despliega en **Testing/Staging** cuando se actualiza `develop`.<br>**3)** Despliega en **Producción** cuando se actualiza `main` (requiere que CI pase en verde). |
| `.github/workflows/docker-publish.yml` | Push a `main` o manual | Construye y publica la imagen Docker de SIBERICA en GHCR (`ghcr.io/jdgmerlo/siberica:latest` y `sha-<commit>`). |
| `.github/workflows/postgres-publish.yml` | Cambios en `postgres/**` en `main` | Publica la imagen personalizada de PostgreSQL 18 (con roles `siberica_migration` y `siberica_app`) en GHCR (`ghcr.io/jdgmerlo/siberica/postgres:latest`). |

---

## 2. Cómo Configurar los Entornos y Secrets en GitHub

Andá a tu repositorio en GitHub -> **Settings → Environments** y creá dos entornos:
1. **`testing`** (se dispara automáticamente al hacer push/merge a la rama `develop`)
2. **`production`** (recomendado activar *Required reviewers* para aprobar manualmente antes de desplegar a producción al hacer merge en `main`)

### Secrets a cargar dentro de cada Environment (`testing` y `production`)

| Secret | Ejemplo / Descripción |
|---|---|
| `DEPLOY_HOST` | IP o dominio SSH de tu servidor (ej. `190.xxx.xxx.xxx` o `vps.tudominio.com`) |
| `DEPLOY_USER` | Usuario SSH con permisos Docker (ej. `ubuntu` o `deploy`) |
| `DEPLOY_SSH_KEY` | Clave privada SSH (`-----BEGIN OPENSSH PRIVATE KEY-----...`) |
| `DEPLOY_PORT` | Puerto SSH (opcional, por defecto `22`) |
| `DEPLOY_PATH` | Ruta en el servidor donde está `docker-compose.yml` y `.env` (ej. `/opt/siberica-testing` o `/opt/siberica`) |
| `HEALTHCHECK_URL` | URL pública de verificación (ej. `https://testing.siberica.tudominio.com/api/health` o `https://app.siberica.tudominio.com/api/health`) |
| `GHCR_TOKEN` | Personal Access Token (`read:packages`) si el paquete en GHCR es privado (si es público, no hace falta) |

> **Comportamiento seguro:** Si todavía no cargaste `DEPLOY_HOST` / `DEPLOY_SSH_KEY` en GitHub, el job de **CI (lint + build + 31 tests)** igual se ejecuta en cada PR/push y los pasos SSH se omiten limpiamente sin romper tu pipeline hasta que conectes el VPS.

---

## 3. Flujo Recomendado de Ramas (GitFlow Simple)

1. Trabajás en una rama feature (`feat/nueva-funcion`) y abrís Pull Request hacia `develop`.
   - GitHub Actions corre **CI (TypeScript + Vite Build + PostgreSQL + Redis + 31 tests)**.
2. Al hacer merge a `develop`:
   - Corre **CI** y despliega automáticamente al servidor de **Testing (`testing.siberica.tudominio.com`)**.
3. Cuando QA valida Testing, abrís Pull Request de `develop` -> `main`:
   - Al hacer merge a `main`, corre **CI**, `docker-publish.yml` publica la nueva imagen `:latest` + `:sha-...` en GHCR, y `ci-cd-deploy.yml` actualiza **Producción (`app.siberica.tudominio.com`)** y verifica `/api/health`.

---

## 4. Comandos que Ejecuta el Deploy Remoto (vía SSH)

En cada despliegue, el workflow se conecta al VPS en `DEPLOY_PATH` y ejecuta:

```bash
cd "$DEPLOY_PATH"
docker compose pull app
docker compose up -d app
```

Al iniciar el nuevo contenedor, `server.ts` ejecuta automáticamente las migraciones con `siberica_migration` y levanta la operación normal con `siberica_app` (sin requerir `npm run db:push` manual). Luego el workflow verifica desde fuera que la app responda `HTTP 200` en `$HEALTHCHECK_URL` (`/api/health`).
