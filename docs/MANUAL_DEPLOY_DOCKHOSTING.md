# Manual de Implementación en DockHosting — SIBERICA SaaS

Esta guía explica paso a paso cómo desplegar e implementar **SIBERICA SaaS** en **DockHosting** (`dockhosting.dev`) con arquitectura de **roles duales en PostgreSQL** (`siberica_app` y `siberica_migration`), **migraciones automáticas al iniciar**, **Redis administrado**, **HTTPS + WebSockets** y configuración completa de producción.

---

## 1. Arquitectura en DockHosting

DockHosting despliega contenedores Docker directamente desde el `Dockerfile` del repositorio y provee servicios administrados externos para bases de datos y caché:

| Componente | Servicio en DockHosting | Detalles clave |
|---|---|---|
| **Aplicación SIBERICA (Frontend + API + WS `/ws`)** | **Web Service (Docker)** | Compila React/Vite en `/dist` y ejecuta `server.ts`. Escucha en `0.0.0.0` usando dinámicamente la variable `PORT` inyectada por DockHosting (fallback `3000`). |
| **Base de Datos Multi-Tenant** | **Managed PostgreSQL 18** | **Importante:** DockHosting no permite correr PostgreSQL embebido dentro del contenedor de la app; se debe usar siempre la base administrada. |
| **Caché y Rate Limiting** | **Managed Redis** (opcional recomendado) | Almacena caché L2, rate-limiting distribuido y caché de embeddings RAG. |
| **Dominio y TLS/SSL** | **Proxy inverso DockHosting** | Provee dominio temporal `https://<tu-app>.dockhosting.cloud` o dominio propio con certificado SSL Let's Encrypt automático y soporte nativo para WebSockets (`wss://`). |

---

## 2. Separación de Roles en PostgreSQL (`siberica_app` vs `siberica_migration`)

SIBERICA separa estrictamente las responsabilidades de base de datos en **dos roles dedicados** (sin usar `postgres` / superusuario en la operación diaria):

| Rol PostgreSQL | Cadena de conexión | Responsabilidad exacta | Privilegios |
|---|---|---|---|
| **`siberica_migration`** | `DATABASE_URL_MIGRATION` | Ejecuta automáticamente las migraciones Drizzle al iniciar (`npm run dev` / `npm start`), crea/modifica tablas y aplica las políticas **Row-Level Security (RLS)**. | `LOGIN`, `CREATEROLE`, `CREATE` en base/esquema `public` y propiedad sobre las tablas de SIBERICA. |
| **`siberica_app`** | `DATABASE_URL_APP` | Ejecuta exclusivamente las operaciones normales del sistema: **altas, bajas, modificaciones y consultas** (`INSERT`, `DELETE`, `UPDATE`, `SELECT`) con aislamiento RLS por restaurante (`tenant_id`). | `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOBYPASSRLS`, **sin `CREATE` en esquema `public`** (cualquier DDL es rechazado por PostgreSQL). |

---

## 3. Paso a Paso para Implementar en DockHosting

### Paso 1: Crear Managed PostgreSQL y aprovisionar los dos roles

1. En el panel de **DockHosting**, creá una instancia de **Managed PostgreSQL** (versión 16–18) y una base de datos llamada `siberica` (o anotá el nombre de base asignado por DockHosting).
2. Conectate a la base usando las credenciales administrativas iniciales provistas por DockHosting (desde `psql` o la consola SQL web) y ejecutá el siguiente script reemplazando `<PASS_MIGRATION>` y `<PASS_APP>` por contraseñas aleatorias seguras de al menos 24 caracteres:

```sql
-- 1. Crear rol exclusivo para migraciones, DDL y políticas RLS
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siberica_migration') THEN
    CREATE ROLE siberica_migration WITH LOGIN CREATEROLE PASSWORD '<PASS_MIGRATION>';
  END IF;
END $$;

GRANT CONNECT, CREATE ON DATABASE siberica TO siberica_migration;
GRANT USAGE, CREATE ON SCHEMA public TO siberica_migration;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO siberica_migration;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO siberica_migration;

-- 2. Crear rol operativo exclusivamente para consultas, altas, bajas y modificaciones
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siberica_app') THEN
    CREATE ROLE siberica_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '<PASS_APP>';
  END IF;
END $$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM siberica_app;
GRANT CONNECT ON DATABASE siberica TO siberica_app;
GRANT USAGE ON SCHEMA public TO siberica_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO siberica_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO siberica_app;

-- 3. Privilegios por defecto para toda tabla o secuencia creada por siberica_migration
ALTER DEFAULT PRIVILEGES FOR ROLE siberica_migration IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO siberica_app;

ALTER DEFAULT PRIVILEGES FOR ROLE siberica_migration IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO siberica_app;
```

> **Tip:** Si tu base administrada en DockHosting ya tiene un nombre distinto a `siberica` (por ejemplo `app_db`), reemplazá `ON DATABASE siberica` por el nombre exacto de tu base en el script y en las URLs de conexión.

---

### Paso 2: Crear Managed Redis (Recomendado para Producción)

1. En DockHosting, creá un servicio **Managed Redis**.
2. Copiá la cadena de conexión interna o externa que te entrega el panel (formato `redis://default:<PASSWORD>@<HOST>:<PORT>` o `rediss://...`).

---

### Paso 3: Configurar las Variables de Entorno en DockHosting

En la configuración de tu Web Service en DockHosting (**Environment Variables / Secrets**), cargá las siguientes variables:

```env
NODE_ENV=production

# URL pública final (primero podés usar el subdominio de DockHosting y luego tu dominio propio)
APP_URL=https://tu-app.dockhosting.cloud
ALLOWED_ORIGINS=https://tu-app.dockhosting.cloud

# Cadenas de conexión duales hacia Managed PostgreSQL de DockHosting
DATABASE_URL_APP=postgresql://siberica_app:<PASS_APP>@<PG_HOST>:<PG_PORT>/siberica?sslmode=require
DATABASE_URL_MIGRATION=postgresql://siberica_migration:<PASS_MIGRATION>@<PG_HOST>:<PG_PORT>/siberica?sslmode=require
SQL_SSL_MODE=require
SQL_POOL_MAX=40

# Managed Redis
REDIS_URL=redis://default:<REDIS_PASS>@<REDIS_HOST>:<REDIS_PORT>

# Seguridad y consola Owner Global (obligatorio >= 32 caracteres en SESSION_SECRET)
SESSION_SECRET=<GENERAR_CLAVE_ALEATORIA_64_CHARS>
OWNER_EMAIL=admin@tudominio.com
OWNER_PASSWORD=<PASSWORD_FUERTE_OWNER>

# Inteligencia Artificial (Gemini API)
GEMINI_API_KEY=<TU_GEMINI_API_KEY>

# Mapas gratuitos: OpenStreetMap (Leaflet + Nominatim) — no requiere API keys pagas de Google Maps

# Email Transaccional SMTP (recomendado Brevo / Resend / Postmark)
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=<SMTP_USER>
SMTP_PASS=<SMTP_PASS>
SMTP_FROM="SIBERICA <no-responder@tudominio.com>"
SMTP_REPLY_TO=soporte@tudominio.com

# Cobro de abonos SaaS con Mercado Pago (opcional hasta activar cobros reales)
SAAS_MP_ACCESS_TOKEN=
SAAS_MP_WEBHOOK_SECRET=
```

#### Notas importantes sobre variables en DockHosting:
1. **No fijes un puerto incompatible en `PORT`:** DockHosting inyecta `PORT` automáticamente según su enrutador. `server.ts` lee `Number(process.env.PORT) || 3000` y enlaza en `0.0.0.0`, adaptándose sin tocar código.
2. **SSL en PostgreSQL (`?sslmode=require`):** Usá `?sslmode=require` cuando la base Managed PostgreSQL está en la red de DockHosting con TLS habilitado. Si tu instancia privada dentro de la misma VPC no utiliza TLS, cambiá a `?sslmode=disable` y `SQL_SSL_MODE=disable`.
3. **Mapas sin costo ($0):** `/quiero-comer` y el selector de ubicación en Admin utilizan **OpenStreetMap (Leaflet + Nominatim)** sin claves externas ni facturación en Google Cloud, conservando enlaces directos gratuitos `"Cómo llegar"`.

---

### Paso 4: Desplegar el Código (GitHub o `dock` CLI)

#### Opción A — Deploy automático desde GitHub (Recomendado)
1. Conectá tu cuenta de GitHub en el dashboard de DockHosting y seleccioná el repositorio de SIBERICA (`main` para producción o `develop` para testing).
2. Verificá que el tipo de build detectado sea **`Dockerfile`** (el archivo `/Dockerfile` de la raíz ya incluye OpenSSL para ARCA/AFIP, `npm run build` y el arranque `npx tsx server.ts`).
3. Presioná **Deploy**.

#### Opción B — Deploy desde línea de comandos con `dock` CLI
```bash
# 1. Instalar CLI oficial de DockHosting
npm install -g @dockhosting/cli

# 2. Iniciar sesión
dock login

# 3. En la raíz del proyecto SIBERICA, inicializar y desplegar
dock deploy
```

---

### Paso 5: Migraciones Automáticas al Iniciar (Sin `npm run db:push` manual)

No necesitás ejecutar comandos manuales por consola después de cada despliegue:

1. Al iniciar el contenedor (`npx tsx server.ts`), `server.ts` ejecuta automáticamente `runAutoDatabaseMigrations()` **antes de abrir el puerto HTTP**:
   - Abre un pool temporal con el rol **`siberica_migration`**.
   - Toma un bloqueo consultivo PostgreSQL (`pg_advisory_lock`) para evitar colisiones si escalás más de una réplica.
   - Compara `src/db/schema.ts` contra la base real mediante `drizzle-kit/api` (`pushSchema`) y aplica automáticamente tablas, columnas e índices nuevos.
   - Reaplica/verifica las políticas **RLS** en las 35 tablas multi-tenant y garantiza los permisos DML-only de **`siberica_app`**.
   - Cierra el pool de migración inmediatamente.
2. A continuación abre el servidor Express + WebSocket usando **exclusivamente** el pool operativo del rol **`siberica_app`**, sembrando los planes (`Starter`, `Pro`, `Enterprise`) si la base estaba vacía.

En los logs de DockHosting vas a ver:
```text
[SIBERICA DB Migration] ... cambio(s) de esquema aplicados automáticamente con rol "siberica_migration".
[SIBERICA RLS] Row-Level Security activo en 35 tablas multi-tenant (rol runtime: siberica_rls_runtime).
[SIBERICA DB App] Consultas y altas/bajas/modificaciones configuradas con rol "siberica_app".
[SIBERICA Server] Running on http://0.0.0.0:<PORT>
```

---

### Paso 6: Configurar Dominio Propio, SSL y WebSockets

1. En tu panel de **DockHosting → Domains**, agregá tu dominio (ej. `app.siberica.com.ar`).
2. Creá el registro DNS (`CNAME` o `A`) que te indique DockHosting en tu proveedor DNS.
3. Esperá la emisión automática del certificado TLS/SSL y actualizá las variables de entorno:
   ```env
   APP_URL=https://app.siberica.com.ar
   ALLOWED_ORIGINS=https://app.siberica.com.ar
   ```
4. Redesplegá o reiniciá el servicio para que CORS y los enlaces QR/webhooks tomen el dominio definitivo.
5. Los WebSockets (`/ws`) funcionan automáticamente sobre `wss://app.siberica.com.ar/ws` sin configuración extra de Nginx.

---

### Paso 7: Verificación Post-Deploy y Webhooks

1. Verificá el endpoint de salud:
   ```bash
   curl -fsS https://app.siberica.com.ar/api/health
   # Esperado: {"status":"ok","service":"SIBERICA"}
   ```
2. Ingresá a `https://app.siberica.com.ar/owner` con `OWNER_EMAIL` y `OWNER_PASSWORD` y verificá los planes y configuración inicial.
3. Configurá los webhooks externos apuntando a tu URL en DockHosting:
   - **Mercado Pago Suscripciones SaaS:** `https://app.siberica.com.ar/api/webhooks/saas/mercadopago`
   - **Mercado Pago Pagos QR / Delivery (automático por local):** `https://app.siberica.com.ar/api/webhooks/mercadopago/<tenantId>`
   - **Agregadores Delivery:** `https://app.siberica.com.ar/api/webhooks/aggregators/<tenantId>/<provider>`

---

## 4. Solución de Problemas Frecuentes (Troubleshooting)

| Síntoma en logs / navegador | Causa probable | Solución |
|---|---|---|
| `permission denied for schema public` al arrancar | `DATABASE_URL_MIGRATION` apunta a `siberica_app` en vez de `siberica_migration`. | Verificá que `DATABASE_URL_MIGRATION` use `siberica_migration` y que tenga `GRANT USAGE, CREATE ON SCHEMA public`. |
| `permission denied for table ...` durante uso normal | Faltan permisos DML o `ALTER DEFAULT PRIVILEGES` para `siberica_app`. | Reejecutá los `GRANT SELECT, INSERT, UPDATE, DELETE` y `ALTER DEFAULT PRIVILEGES` del Paso 1 o reiniciá el servicio para que `siberica_migration` reaplique los grants. |
| `no pg_hba.conf entry for host ... SSL off` | La base Managed PostgreSQL exige SSL. | Agregá `?sslmode=require` al final de `DATABASE_URL_APP` y `DATABASE_URL_MIGRATION` y configurá `SQL_SSL_MODE=require`. |
| Error `403` CORS o WebSocket desconectado en dominio propio | `APP_URL` / `ALLOWED_ORIGINS` todavía tiene la URL `.dockhosting.cloud` vieja. | Actualizá `APP_URL` y `ALLOWED_ORIGINS` con `https://tu-dominio.com` (sin `/` al final) y reiniciá el contenedor. |
| Pines del mapa en `/quiero-comer` no muestran un local | La sucursal todavía no tiene latitud/longitud guardadas. | En `/admin` → Sucursales usá **Buscar en mapa (OSM)**, **Usar mi GPS actual** o mové el pin en el mapa interactivo. |
