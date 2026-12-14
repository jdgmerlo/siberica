# Guía de Arquitectura y Despliegue — SIBERICA SaaS

Esta carpeta documenta el proceso completo para desplegar **SIBERICA** en **Testing / Staging**, **Producción**, la configuración exacta de **puertos**, **URLs**, **CORS/WebSockets**, **variables de entorno** y el flujo de **CI/CD con GitHub Actions**.

Además, dentro de `/docs/Deploy/Oferta/` se encuentra el kit comercial oficial (manual de ventas, carta de presentación, flyers por plan, tarjeta de presentación imprimible e imágenes + textos para redes sociales).

---

## 1. Arquitectura Unificada (Backend + Frontend + WebSockets)

SIBERICA opera con una arquitectura **monolito modular unificado** en Node.js (`server.ts`):

- **Servidor único en el puerto `3000`** (`PORT=3000`, escuchando en `0.0.0.0:3000`):
  - **En Desarrollo / Testing local (`npm run dev`):** Express sirve la API `/api/*`, el WebSocket `/ws` y monta **Vite en modo middleware** para compilar el frontend React al vuelo en el mismo puerto `3000`.
  - **En Producción / Staging Docker (`npm run build` + `npm start`):** Vite genera el bundle estático en `/dist`, y Express sirve ese frontend (`/dist/index.html` y assets) junto con toda la API REST `/api/*` y el servidor WebSocket `/ws` **en el mismo puerto `3000`**.
- **Ventaja clave:** Al compartir el mismo origen (`protocolo + dominio + puerto`), no necesitás configurar un servidor separado para el frontend ni abrir múltiples puertos públicos. Solo exponés el **puerto `443` (HTTPS)** en tu proxy inverso (Nginx / Caddy / Cloud Run) apuntando internamente al puerto `3000`.

---

## 2. Mapa de Puertos del Ecosistema

| Servicio | Puerto Interno | Puerto Público | Uso y Recomendación |
|---|---|---|---|
| **SIBERICA App (Frontend + API + WS `/ws`)** | `3000` | `443` (HTTPS) / `80` (redirigido) | Único puerto HTTP/WS que recibe tráfico detrás de Nginx/Cloud Run. |
| **PostgreSQL 18 (`siberica-postgres`)** | `5432` | **Cerrado** (solo red interna) | Base de datos multi-tenant `siberica` con RLS y separación estricta de roles (`siberica_migration` para DDL/migraciones automáticas al iniciar y `siberica_app` para CRUD operativo). No exponer a Internet. |
| **Redis 7 (`siberica-redis`)** | `6379` | **Cerrado** (solo red interna) | Caché L2, rate-limiting distribuido y caché de embeddings RAG. |
| **SMTP Saliente** | `587` / `465` | Saliente | Envío de códigos de verificación, alertas y comprobantes por email. |
| **Impresoras Térmicas ESC/POS (LAN local)** | `9100` | Red local del local | Solo aplica si conectás impresoras de red desde el local. |
| **Ollama (IA local opcional)** | `11434` | **Cerrado / VPN** | Solo si el Owner elige proveedor Ollama propio en vez de Gemini. |

---

## 3. Índice de Documentación

1. [`STACK.md`](./STACK.md) — Detalle completo del stack tecnológico, frameworks, librerías, integraciones y versiones exactas del SaaS.
2. [`01_DEPLOY_TESTING.md`](./01_DEPLOY_TESTING.md) — Levantamiento local (con migraciones automáticas en `npm run dev`), suite de pruebas automatizadas (`npm test`), ambiente Staging/Testing y URLs de prueba.
3. [`02_DEPLOY_PRODUCCION.md`](./02_DEPLOY_PRODUCCION.md) — Despliegue en Producción (VPS Docker Compose + Nginx + SSL / Cloud Run), roles duales PostgreSQL, URLs públicas, webhooks, variables obligatorias, Google Maps y respaldos.
4. [`../MANUAL_DEPLOY_DOCKHOSTING.md`](../MANUAL_DEPLOY_DOCKHOSTING.md) — Manual paso a paso para implementar SIBERICA en **DockHosting** con Managed PostgreSQL, roles `siberica_app`/`siberica_migration`, Redis y SSL.
5. [`03_CI_CD_GITHUB_ACTIONS.md`](./03_CI_CD_GITHUB_ACTIONS.md) — Pipeline automático de Testing y Producción con `.github/workflows/ci-cd-deploy.yml`, secrets y entornos en GitHub.
6. [`Oferta/`](./Oferta/) — Carpeta con los documentos oficiales para vender SIBERICA a restaurantes.
