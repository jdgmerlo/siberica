# Despliegue en Ambiente de Producción — SIBERICA SaaS

Esta guía detalla el despliegue seguro de **SIBERICA** en Producción, incluyendo **URLs**, **puertos**, **variables de entorno críticas**, **proxy inverso Nginx con HTTPS y WebSockets**, **alternativa Cloud Run**, **OpenStreetMap / ARCA / Mercado Pago** y **respaldos**.

---

## 1. URLs que tenés que configurar en Producción

Suponiendo tu dominio principal `siberica.tudominio.com` (o `app.siberica.com.ar`):

| Propósito | URL Exacta | Dónde se configura |
|---|---|---|
| **URL Principal del SaaS** | `https://app.siberica.tudominio.com` | Variable `APP_URL` en `.env` / Secrets |
| **Landing Comercial & Alta** | `https://app.siberica.tudominio.com/saas` | Enlace público para campañas/flyers/QR |
| **Portal Discovery Gastronómico** | `https://app.siberica.tudominio.com/quiero-comer` | Enlace público geolocalizado |
| **Panel Admin Restaurante** | `https://app.siberica.tudominio.com/admin` | Entregado al dueño del restaurante |
| **App Móvil de Mozos (PWA)** | `https://app.siberica.tudominio.com/waiter` | Celulares del salón |
| **Monitor de Cocina KDS (PWA)** | `https://app.siberica.tudominio.com/kitchen` | Tablet / TV en cocina y barra |
| **Consola Global Owner SaaS** | `https://app.siberica.tudominio.com/owner` | Solo para vos (administrador del SaaS) |
| **Cartas QR / Delivery / Reservas** | `/qr/<token>`, `/pedir/<slug>`, `/reservar/<slug>` | Generadas automáticamente desde `APP_URL` |
| **WebSocket Tiempo Real** | `wss://app.siberica.tudominio.com/ws` | Automático desde el navegador vía TLS `443` |
| **Healthcheck** | `https://app.siberica.tudominio.com/api/health` | UptimeRobot / Cloud Run / Load Balancer |
| **Webhook MP Suscripciones SaaS** | `https://app.siberica.tudominio.com/api/webhooks/saas/mercadopago` | Panel Desarrolladores Mercado Pago (tu cuenta SaaS) |
| **Webhook MP Checkout QR / Delivery** | `https://app.siberica.tudominio.com/api/webhooks/mercadopago/<tenantId>` | Enviado automáticamente en `notification_url` por cada tenant |

> **Regla crítica de CORS y WebSockets:** En producción (`NODE_ENV=production`), `server.ts` bloquea orígenes desconocidos y **solo permite** peticiones cuyo `Origin` coincida con el `Host` reenviado (`X-Forwarded-Host`), `APP_URL` o la lista explícita de `ALLOWED_ORIGINS`. Por eso `APP_URL` debe coincidir exactamente con el dominio HTTPS público (sin barra final `/`).

---

## 2. Puertos y Conexión Frontend ↔ Backend ↔ Base de Datos

- **Frontend ↔ Backend:**
  - En producción **no hay dos puertos distintos**: `npm run build` compila el frontend React en `/dist` y `server.ts` sirve tanto los archivos estáticos de `/dist`, las rutas SPA (`/admin`, `/qr/...`, `/pedir/...`), las rutas `/api/*` y el WebSocket `/ws` en el **puerto interno `3000`**.
  - Tu proxy inverso (Nginx / Caddy / Cloud Run) atiende en el **puerto público `443` (HTTPS)** y **`80` (HTTP -> redirección 301 a HTTPS)**, y reenvía el tráfico a `http://127.0.0.1:3000` (o `http://siberica-app:3000`).
- **Backend ↔ PostgreSQL:**
  - Puerto **`5432`** en red privada (`SQL_HOST=postgres` dentro de Docker Compose, o IP privada/socket de Cloud SQL).
  - **Nunca** publiques el puerto `5432` hacia Internet (`0.0.0.0:5432`).
- **Backend ↔ Redis:**
  - Puerto **`6379`** en red privada (`REDIS_URL=redis://redis:6379` en Docker Compose).
  - Necesario en producción si tenés más de una réplica/worker o alto tráfico de cartas QR para compartir rate-limits y caché.

---

## 3. Variables de Entorno de Producción

Configurá `.env` (o Secret Manager) con valores reales y únicos:

```env
NODE_ENV=production
PORT=3000
APP_URL=https://app.siberica.tudominio.com
ALLOWED_ORIGINS=https://app.siberica.tudominio.com

# PostgreSQL con separación estricta de roles (mínimo 24+ caracteres aleatorios por rol)
# Opción A: Cadenas de conexión directas (ideal para DockHosting / Cloud / VPS remoto):
DATABASE_URL_APP=postgresql://siberica_app:GENERAR_PASSWORD_APP_32_CHARS@postgres:5432/siberica?sslmode=disable
DATABASE_URL_MIGRATION=postgresql://siberica_migration:GENERAR_PASSWORD_MIGRATION_32_CHARS@postgres:5432/siberica?sslmode=disable

# Opción B: Variables discretas equivalentes (usadas en docker-compose.yml):
SQL_LOCATION_MODE=local
SQL_HOST=postgres
SQL_PORT=5432
SQL_DB_NAME=siberica
SQL_SSL_MODE=disable
SQL_USER=siberica_app
SQL_PASSWORD=GENERAR_PASSWORD_APP_32_CHARS
SQL_MIGRATION_USER=siberica_migration
SQL_MIGRATION_PASSWORD=GENERAR_PASSWORD_MIGRATION_32_CHARS
SQL_POOL_MAX=40

# Redis
REDIS_URL=redis://redis:6379

# Firma de cookies HttpOnly de sesión (OBLIGATORIO >= 32 chars en producción)
SESSION_SECRET=GENERAR_CON_openssl_rand_hex_32

# Cuenta Global Owner SaaS (cambiar la primera vez y mantener segura)
OWNER_EMAIL=admin@tudominio.com
OWNER_PASSWORD=PASSWORD_OWNER_ROBUSTO

# Gemini AI (para Mozo IA, Importador de Carta y Copiloto)
GEMINI_API_KEY=AIza...

# Mapas: OpenStreetMap (Leaflet + Nominatim) 100% gratis — no requiere claves de Google Maps

# Cobro de abonos SaaS con Mercado Pago (Producción)
SAAS_MP_ACCESS_TOKEN=APP_USR-...
SAAS_MP_WEBHOOK_SECRET=tu_firma_secreta_webhook_mp

# Email transaccional SMTP (recomendado Brevo, Resend SMTP, SES o Postmark)
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=usuario_smtp
SMTP_PASS=clave_smtp
SMTP_FROM="SIBERICA <no-responder@tudominio.com>"
SMTP_REPLY_TO=soporte@tudominio.com
```

> **Nota sobre mapas en Producción:** *Quiero Comer!* (`/quiero-comer`) y el selector de coordenadas de sucursales funcionan con **OpenStreetMap (Leaflet + Nominatim)** a costo **$0 garantizado** y sin tarjeta de crédito, manteniendo los enlaces gratuitos `"Cómo llegar"` hacia Google Maps.

---

## 4. Despliegue Paso a Paso en VPS Linux (Docker Compose + Nginx + SSL)

### Requisitos del servidor recomendado
- VPS Ubuntu 24.04 LTS (ARM64 o x86_64 según imagen; el workflow actual construye `linux/arm64` — ideal para Oracle Cloud ARM, Hetzner CAX o AWS Graviton; si usás x86_64, compilá en el server o agregá `linux/amd64` en CI).
- Mínimo 2 vCPU, 4 GB RAM, 40 GB SSD.
- Firewall (`ufw`): abrir **solo** `22/tcp` (SSH), `80/tcp` y `443/tcp`. Cerrar `3000`, `5432` y `6379` al exterior.

### Paso 1: Configurar DNS
Creá un registro `A` (y `AAAA` si tenés IPv6) en tu proveedor DNS:
- `app.siberica.tudominio.com` -> IP pública del VPS.

### Paso 2: Levantar contenedores en el VPS
```bash
mkdir -p /opt/siberica && cd /opt/siberica
# Copiar docker-compose.yml y crear .env con las variables de producción
# Si usás puerto local enlazado solo a loopback, en docker-compose.yml usá:
# ports:
#   - "127.0.0.1:3000:3000"

docker compose pull
docker compose up -d
```

### Paso 3: Migraciones Automáticas y Políticas RLS (Sin acción manual)
Al arrancar el contenedor `app` (`npx tsx server.ts`), SIBERICA ejecuta automáticamente:
1. Sincronización de esquema Drizzle (`src/db/schema.ts`) con el rol dedicado **`siberica_migration`** bajo bloqueo consultivo (`pg_advisory_lock`).
2. Creación/verificación de políticas **Row-Level Security (RLS)** y permisos DML-only para **`siberica_app`**.
3. Siembra inicial de planes `Starter`, `Pro` y `Enterprise` y operación normal exclusivamente con **`siberica_app`**.

*(Si desplegás en **DockHosting** en lugar de un VPS propio, seguí el manual dedicado en [`../MANUAL_DEPLOY_DOCKHOSTING.md`](../MANUAL_DEPLOY_DOCKHOSTING.md).)*

### Paso 4: Configurar Nginx como Proxy Inverso (HTTP/HTTPS + WebSocket `/ws`)
Creá `/etc/nginx/sites-available/siberica`:

```nginx
server {
    listen 80;
    server_name app.siberica.tudominio.com;

    client_max_body_size 15M; # Permite subir imágenes/PDF al Importador de Carta IA

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;

        # Cabeceras obligatorias para WebSockets (/ws)
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";

        # Cabeceras obligatorias para trust proxy, CORS y cookies Secure
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;

        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
    }
}
```

Habilitá el sitio y emití el certificado SSL gratuito con Certbot:
```bash
sudo ln -s /etc/nginx/sites-available/siberica /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d app.siberica.tudominio.com
```

### Paso 5: Verificación Post-Deploy
```bash
curl -fsS https://app.siberica.tudominio.com/api/health
# {"status":"ok","service":"SIBERICA"}
```
Ingresá a `https://app.siberica.tudominio.com/owner` con `OWNER_EMAIL` y `OWNER_PASSWORD`, verificá que el estado del sistema esté operativo, activá SMTP/IA si corresponde y probá un alta en `/saas`.

---

## 5. Alternativa Managed: Google Cloud Run + Cloud SQL + Memorystore

Si preferís infraestructura serverless en Google Cloud:
1. **Puerto en Cloud Run:** configurar container port en **`3000`**.
2. **Base de datos:** Cloud SQL PostgreSQL 18 (conectar vía Cloud SQL Auth Proxy o VPC privada usando `SQL_HOST`).
3. **WebSockets y Sesiones:** activar *Session Affinity* si escalás a múltiples instancias y configurar Redis en Cloud Memorystore (`REDIS_URL`).
4. **Timeout de request:** elevar a `300s+` en Cloud Run para mantener conexiones WebSocket estables.
5. **Variable `APP_URL`:** asignar la URL personalizada mapeada en Cloud Run (`https://app.siberica.tudominio.com`).

---

## 6. Backups Automáticos y Rollback

### Backup diario de PostgreSQL (cron en el VPS)
```bash
0 3 * * * docker exec siberica-postgres pg_dump -U siberica -Fc siberica > /opt/siberica/backups/siberica-$(date +\%F).dump && find /opt/siberica/backups -type f -mtime +14 -delete
```

### Rollback rápido si una versión falla
Cada build de GitHub Actions etiqueta la imagen con `sha-<commit>`. Para volver atrás:
```bash
# Editar docker-compose.yml a ghcr.io/jdgmerlo/siberica:sha-<COMMIT_ANTERIOR>
docker compose pull app && docker compose up -d app
```
