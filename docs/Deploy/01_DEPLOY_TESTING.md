# Despliegue en Ambiente de Testing y Staging — SIBERICA

Esta guía cubre tanto el **entorno de Testing local** (para ejecutar los 31 tests automatizados y validar cambios) como el **servidor de Staging/Testing** (para pruebas de QA con URL real HTTPS, webhooks de prueba y WhatsApp/Mercado Pago sandbox).

---

## 1. Puertos y URLs en Testing

### A. Testing Local (máquina del desarrollador)
- **URL Frontend, API y WebSocket:** `http://localhost:3000`
- **WebSocket en tiempo real:** `ws://localhost:3000/ws`
- **Healthcheck API:** `GET http://localhost:3000/api/health`
- **Base de datos PostgreSQL:** `127.0.0.1:5432` (base `siberica` o `siberica_test`)
- **Redis (opcional en local, recomendado en staging):** `127.0.0.1:6379` (`redis://127.0.0.1:6379`)
- **Puerto del servidor unificado:** `3000` (`PORT=3000`)

> En `NODE_ENV=development` (o `!= production`), `server.ts` acepta automáticamente CORS y WebSockets desde `http://localhost:3000`, `http://127.0.0.1:3000` y URLs de preview `https://ais-dev-*.run.app` / `https://ais-pre-*.run.app`.

### B. Testing / Staging en Servidor Remoto (QA)
- **Dominio sugerido:** `https://testing.siberica.tudominio.com` (o `https://staging.tudominio.com` / `https://testing.dockhosting.cloud`)
- **Variable `APP_URL`:** `https://testing.siberica.tudominio.com`
- **WebSocket resultante:** `wss://testing.siberica.tudominio.com/ws`
- **Proxy inverso (Nginx/Caddy/DockHosting):** escucha en `443` (HTTPS) y redirige internamente al contenedor/proceso en el puerto **`3000`** (o `PORT` dinámico).
- **Webhooks de prueba (Mercado Pago Sandbox / Agregadores):**
  - Suscripciones SaaS: `https://testing.siberica.tudominio.com/api/webhooks/saas/mercadopago`
  - Pagos QR / Delivery por local: `https://testing.siberica.tudominio.com/api/webhooks/mercadopago/<tenantId>`
  - Agregadores Delivery: `https://testing.siberica.tudominio.com/api/webhooks/aggregators/<tenantId>/<provider>`

---

## 2. Variables de Entorno para Testing (`.env`)

Creá un archivo `.env` en la raíz (usando `.env.example` como base). SIBERICA separa automáticamente los dos roles de base de datos:
- **`siberica_migration`:** ejecuta migraciones automáticas de esquema y políticas RLS al iniciar `npm run dev` o `npm start`.
- **`siberica_app`:** ejecuta todas las consultas, altas, bajas y modificaciones del SaaS sin privilegios DDL/root.

```env
NODE_ENV=development
PORT=3000
APP_URL=http://localhost:3000
ALLOWED_ORIGINS=http://localhost:3000

# Opción A: Cadenas directas por rol (recomendado)
DATABASE_URL_APP=postgresql://siberica_app:tu_password_app@127.0.0.1:5432/siberica?sslmode=disable
DATABASE_URL_MIGRATION=postgresql://siberica_migration:tu_password_migration@127.0.0.1:5432/siberica?sslmode=disable

# Opción B: Variables discretas (si no definís DATABASE_URL_APP / DATABASE_URL_MIGRATION)
SQL_LOCATION_MODE=local
SQL_HOST=127.0.0.1
SQL_PORT=5432
SQL_DB_NAME=siberica
SQL_SSL_MODE=disable
SQL_USER=siberica_app
SQL_PASSWORD=tu_password_app
SQL_MIGRATION_USER=siberica_migration
SQL_MIGRATION_PASSWORD=tu_password_migration
SQL_POOL_MAX=40

# Cache distribuida (si no se define, usa L1 en memoria)
REDIS_URL=redis://127.0.0.1:6379

# Seguridad y Owner Global
SESSION_SECRET=clave_testing_minimo_32_caracteres_seguros
OWNER_EMAIL=owner-test@tudominio.com
OWNER_PASSWORD=ClaveTestingFuerte123!

# IA (opcional en testing; los mapas usan OpenStreetMap + Nominatim gratis sin API Key)
GEMINI_API_KEY=

# Mercado Pago Sandbox (opcional en testing)
SAAS_MP_ACCESS_TOKEN=TEST-xxxx
SAAS_MP_WEBHOOK_SECRET=whsec_testing_xxx
```

---

## 3. Paso a Paso: Testing Local

### Paso 1: Levantar PostgreSQL (con roles `siberica_migration` y `siberica_app`) y Redis
Con Docker Compose (`postgres` ya incluye `postgres/init/01-init-roles.sh` que crea ambos roles automáticamente):
```bash
docker compose up -d postgres redis
```
O manualmente si usás una imagen estándar de PostgreSQL, creá ambos roles ejecutando el SQL documentado en [`../MANUAL_DEPLOY_DOCKHOSTING.md`](../MANUAL_DEPLOY_DOCKHOSTING.md).

### Paso 2: Instalar dependencias y levantar en desarrollo (migraciones automáticas)
**No hace falta ejecutar `npm run db:push` manualmente.** Al correr `npm run dev`, `server.ts` sincroniza automáticamente cualquier cambio de `src/db/schema.ts` usando `siberica_migration`, aplica RLS y luego atiende peticiones con `siberica_app`:
```bash
npm ci
npm run dev
```

### Paso 3: Verificación estática, build y suite completa (31 tests)
```bash
npm run lint      # Verifica tipos TypeScript (tsc --noEmit)
npm run build     # Compila Vite frontend en /dist
npm test          # Ejecuta tests/restia.test.ts (31 tests incluyendo separación siberica_app/siberica_migration)
```

Verificá que el servidor responda:
```bash
curl -s http://localhost:3000/api/health
# Esperado: {"status":"ok","service":"SIBERICA"}
```

---

## 4. Paso a Paso: Deploy en Servidor de Testing / Staging con Docker

1. En tu servidor de staging (ej. VPS Ubuntu 24.04), creá la carpeta `/opt/siberica-testing`. *(Si usás DockHosting para staging, seguí [`../MANUAL_DEPLOY_DOCKHOSTING.md`](../MANUAL_DEPLOY_DOCKHOSTING.md).)*
2. Copiá `docker-compose.yml` y creá `.env` con `APP_URL=https://testing.siberica.tudominio.com`, `NODE_ENV=production` y credenciales **separadas** de producción (`SQL_PASSWORD`, `SQL_MIGRATION_PASSWORD` y credenciales Sandbox de Mercado Pago / ARCA Homologación).
3. Si corrés Staging en la **misma máquina** que Producción, cambiá el mapeo de puerto externo en `docker-compose.yml` para evitar colisión:
   ```yaml
   ports:
     - "127.0.0.1:3001:3000"   # Staging escucha en 3001 del host -> 3000 interno
   ```
   Y apuntá Nginx de `testing.siberica.tudominio.com` a `http://127.0.0.1:3001`.
4. Levantá el stack (al arrancar el contenedor `app`, aplica automáticamente las migraciones con `siberica_migration`):
   ```bash
   docker compose pull
   docker compose up -d
   ```
5. Validá la URL pública y el WebSocket:
   ```bash
   curl -fsS https://testing.siberica.tudominio.com/api/health
   ```
6. **Checklist mínimo antes de promover Testing -> Producción:**
   - [ ] `npm run lint`, `npm run build` y `npm test` (31/31) en verde.
   - [ ] Logs de arranque confirman `[SIBERICA DB Migration]` vía `siberica_migration` y `[SIBERICA DB App]` vía `siberica_app`.
   - [ ] Login y recarga con F5 mantienen sesión en `/admin`, `/waiter`, `/kitchen` y `/owner`.
   - [ ] Carta QR (`/qr/<token>`) carga platos y envía pedidos en tiempo real al Monitor KDS (`/kitchen`).
   - [ ] Webhook de prueba responde `200 OK` con firma HMAC válida y `401/403` ante firma inválida.
   - [ ] Entorno ARCA en locales de prueba configurado en **`homologacion`**.
