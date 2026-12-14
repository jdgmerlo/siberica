# Stack Tecnológico Oficial — SIBERICA SaaS

Este documento detalla todas las tecnologías, frameworks, librerías, motores de base de datos, integraciones externas, herramientas de compilación y contenedores que componen **SIBERICA**, junto con sus **versiones declaradas e instaladas** en el proyecto.

---

## 1. Resumen de Arquitectura

SIBERICA utiliza una arquitectura **monolito modular full-stack en TypeScript** sobre **Node.js**, sirviendo en un mismo proceso (`server.ts`, puerto `3000`):
- **Frontend SPA + PWA** compilado con **Vite** y **React**.
- **API REST** con **Express**.
- **Sincronización en tiempo real** con **WebSockets (`ws`)**.
- **Persistencia relacional multi-tenant** con **PostgreSQL 18 + Drizzle ORM + Row-Level Security (RLS)**.
- **Caché distribuida L1/L2 y rate-limiting** con **Redis 7**.
- **Motor de IA híbrido** con **Google Gemini (`@google/genai`)** o inferencia local compatible con **Ollama / OpenAI-compatible**.

---

## 2. Lenguaje, Runtime y Tipado

| Tecnología | Versión Declarada (`package.json`) | Versión Instalada / Imagen | Uso en SIBERICA |
|---|---|---|---|
| **Node.js** | `22` (Docker & CI) | `v22.23.5` (`node:22-bookworm-slim`) | Runtime principal del servidor backend, API, WebSockets, scheduler y compilación. |
| **TypeScript** | `^7.0.2` | `7.0.2` | Tipado estático de extremo a extremo (`tsc --noEmit`, target `ES2022`, `moduleResolution: bundler`). |
| **tsx** | `^4.21.0` | `4.23.15` | Ejecución directa de `server.ts` y suite de pruebas `tests/restia.test.ts` en TypeScript (`ESM`). |
| **dotenv** | `^17.4.2` | `17.4.2` | Carga de variables de entorno (`.env`) en backend y configuración de Drizzle. |
| **ECMAScript Modules (ESM)** | `"type": "module"` | Nativo Node 22 | Sistema de módulos estándar en frontend, backend y scripts. |

---

## 3. Frontend, UI, Estilos y PWA

| Tecnología / Librería | Versión Declarada | Versión Instalada | Uso en SIBERICA |
|---|---|---|---|
| **React** | `^19.0.1` | `19.3.1` | Framework de interfaz de usuario basado en componentes funcionales y hooks (`Landing SaaS`, `Carta QR`, `App Mozos`, `Monitor KDS`, `Admin`, `Owner`, `Quiero Comer`, `Delivery`). |
| **React DOM** | `^19.0.1` | `19.3.1` | Renderizado DOM para SPA web y móvil. |
| **Vite** | `^8.3.0` | `8.3.8` | Bundler de producción (`/dist`) y servidor middleware en desarrollo. |
| **@vitejs/plugin-react** | `^6.1.1` | `6.3.0` | Transformación JSX/Fast Refresh para React en Vite. |
| **Tailwind CSS** | `^4.3.3` | `4.3.5` | Framework CSS utility-first v4 integrado directamente en build. |
| **@tailwindcss/vite** | `^4.3.3` | `4.3.5` | Plugin oficial de Tailwind v4 para Vite. |
| **Autoprefixer** | `^10.4.21` | `10.7.0` | Compatibilidad automática de prefijos CSS entre navegadores. |
| **Lucide React** | `^0.546.0` | `0.546.0` | Biblioteca de iconografía vectorial SVG en todas las apps del ecosistema. |
| **Motion** (`motion`) | `^12.43.0` | `12.43.0` | Animaciones fluidas y transiciones declarativas de UI. |
| **qrcode.react** | `^4.2.0` | `4.2.0` | Generación en vivo de códigos QR únicos por mesa y descarga imprimible. |
| **Leaflet (`leaflet`)** | `^1.9.4` | `1.9.4` | Mapas interactivos gratuitos con **OpenStreetMap** (pines en *Quiero Comer!* y selector manual de coordenadas en Admin). |
| **vite-plugin-pwa** | `^2.0.0` | `2.0.0` | Generación de Web App Manifest y Service Worker (Workbox) para instalar SIBERICA como app en celulares, tablets y PCs, además de caché offline de cartas. |

---

## 4. Backend, API, Tiempo Real y Utilidades de Servidor

| Tecnología / Librería | Versión Declarada | Versión Instalada | Uso en SIBERICA |
|---|---|---|---|
| **Express** | `^4.22.3` | `4.22.3` | Servidor HTTP REST (`/api/*`), middleware de seguridad/CORS, webhooks y entrega del frontend compilado (`/dist`). |
| **ws** | `^8.23.0` | `8.23.0` | Servidor WebSocket nativo en `/ws` con salas aisladas (`tenant:<id>`, `table:<qrSessionId>`, `platform:global`, `public:plans`), heartbeat y control de origen. |
| **JSZip** | `^3.10.2` | `3.10.2` | Generación de paquetes contables ZIP (Libro IVA Ventas CSV + comprobantes/cierres) y archivos comprimidos exportables. |
| **Nodemailer** | `^10.6.1` | `10.6.1` | Envío de correos transaccionales SMTP (verificación de 6 dígitos en onboarding, recupero de clave y notificaciones). |
| **OpenSSL** (sistema operativo) | Paquete Debian `openssl` | Instalado en `Dockerfile` | Firma criptográfica CMS/PKCS#7 para el Ticket de Requerimiento de Acceso (`TRA`) de **ARCA/AFIP (WSAA)**. |
| **Scheduler propio** (`server/scheduler.ts`) | Interno | Nativo Node `timers` | Tareas programadas: ciclo de renovación de suscripciones y limpieza por retención de logs. |

---

## 5. Base de Datos, ORM y Caché

| Tecnología / Motor | Versión Declarada | Versión / Imagen | Uso en SIBERICA |
|---|---|---|---|
| **PostgreSQL** | `postgres:18` (`postgres/Dockerfile`) | PostgreSQL **18** | Base de datos relacional principal multi-tenant con políticas **Row-Level Security (RLS)** por `tenant_id` (`src/db/rls.ts`). |
| **node-postgres (`pg`)** | `^8.23.1` | `8.23.1` | Pool de conexiones PostgreSQL (`SQL_POOL_MAX`, por defecto `40`, timeouts configurados). |
| **Drizzle ORM** | `^0.45.4` | `0.45.4` | Definición de esquema tipado (`src/db/schema.ts`), consultas SQL seguras parametrizadas y transacciones RLS. |
| **Drizzle Kit** | `^0.31.11` | `0.31.11` | Sincronización de esquema hacia PostgreSQL (`npm run db:push` usando `src/db/drizzle.config.ts`). |
| **Redis** | `^6.4.0` (cliente) / `redis:7-alpine` | Cliente `6.4.0` · Server **7-alpine** | Caché L2 distribuida (`server/redisCache.ts`), caché L1 acotado en memoria, buckets de rate-limiting e indexación de embeddings RAG. |

---

## 6. Inteligencia Artificial y Búsqueda Semántica (RAG)

| Componente | Tecnología / Modelo | Versión / SDK | Uso en SIBERICA |
|---|---|---|---|
| **SDK Principal de IA** | `@google/genai` | `^3.6.1` (`3.6.1`) | Cliente oficial de Google Gemini para texto multimodal, JSON estructurado y embeddings. |
| **Modelo Chat / Visión** | `gemini-4-hydrogen` (configurable por restaurante desde Owner) | API Gemini | Mozo IA conversacional en carta QR, Importador de Carta por Foto/PDF/Planilla y Consultor IA sobre KPIs de Admin. |
| **Modelo Embeddings RAG** | `gemini-embedding-2` (con fallback `gemini-embedding-001` y léxico) | API Gemini | Vectorización de platos, ingredientes y alérgenos para búsqueda semántica sin alucinaciones en carta. |
| **Soporte IA Local / Privada** | Ollama / OpenAI-compatible (`/v1/chat/completions`, `/v1/embeddings`, `/api/embeddings`) | Configurable por restaurante (ej. `qwen3.5:9b`) | Modo opcional configurable individualmente por local desde la Consola Owner para operar con modelos locales sin consumir tokens externos. |

---

## 7. Integraciones Externas y Protocolos

| Integración | Protocolo / API | Uso en SIBERICA |
|---|---|---|
| **AFIP / ARCA (Argentina)** | SOAP XML (`WSAA` + `WSFEv1`) + OpenSSL CMS | Autenticación con certificado `.crt` / `.key` (validación estricta sin datos simulados), obtención de CAE y emisión de Facturas/Notas de Crédito A, B y C (o Ticket X interno). |
| **Mercado Pago** | REST API + Webhooks HMAC | Checkout QR en mesa (pago total, dividido en partes iguales o por ítem), Delivery online y cobro recurrente de suscripciones SaaS. |
| **OpenStreetMap (Leaflet + Nominatim)** | Tiles OSM + REST Nominatim + URL Maps gratuita | Geocodificación gratuita desde dirección, selector de pin en mapa, vidriera *Quiero Comer!* sin costo y botones `"Cómo llegar"` gratuitos hacia Google Maps. |
| **WhatsApp Web (`wa.me`)** | Enlaces profundos `https://wa.me/...` | Confirmaciones de reservas, pedidos y envío de tickets desde el WhatsApp del restaurante a costo `$0` (sin API paga de Meta). |
| **Impresión Térmica ESC/POS** | TCP/IP puerto `9100` / WebUSB / Comandos raw ESC/POS | Impresión de comandas de cocina/barra (58 mm y 80 mm) y tickets de caja. |

---

## 8. Seguridad y Criptografía

| Mecanismo | Implementación / Estándar | Uso en SIBERICA |
|---|---|---|
| **Hashing de Contraseñas y PINs** | `crypto.scryptSync` (Node.js nativo) + salt aleatorio + `timingSafeEqual` | Almacenamiento seguro de contraseñas de staff/Owner y PINs rápidos de 4 dígitos. |
| **Sesiones Persistentes** | Cookies `HttpOnly`, `SameSite=Lax`, `Secure` (en HTTPS) firmadas con **HMAC-SHA256** (`SESSION_SECRET`) | Sesiones independientes por ámbito (`staff` y `owner`) que sobreviven recargas F5 sin exponerse a `localStorage`. |
| **Aislamiento Multi-Tenant** | PostgreSQL **Row-Level Security (RLS)** + validación de membresía + RBAC | Aislamiento estricto por `tenant_id` entre restaurantes. |
| **Protección HTTP / CORS** | Cabeceras `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `CSP`, `HSTS` (prod) + whitelist CORS/WS | Prevención de XSS, clickjacking, origin spoofing y abuso de endpoints públicos. |

---

## 9. Testing, Tooling, Contenedores y CI/CD

| Herramienta | Versión Declarada / Instalada | Uso en SIBERICA |
|---|---|---|
| **Node Test Runner (`node:test`)** | Nativo Node `v22.23.5` + `tsx` | Ejecución de la suite de 30 pruebas de integración, seguridad, RLS y matriz de planes (`npm test`). |
| **esbuild** | `^0.28.2` (`0.28.2`) | Motor subyacente de bundling rápido utilizado por Vite / tsx. |
| **@types/* (Express, Node, React, React DOM, pg, ws, Nodemailer)** | `Express 4.17.25`, `Node 22.20.5`, `React 19.3.0`, `pg 8.23.1`, `ws 8.23.0`, `Nodemailer 8.0.2` | Definiciones de tipos para validación estática completa en `npm run lint`. |
| **Docker & Docker Compose** | Imagen base `node:22-bookworm-slim` · `postgres:18` · `redis:7-alpine` | Empaquetado reproducible de aplicación, PostgreSQL y Redis (`Dockerfile`, `docker-compose.yml`). |
| **GitHub Actions** | `actions/checkout@v4`, `setup-node@v4`, `docker/build-push-action@v6`, `setup-qemu-action@v3`, `setup-buildx-action@v3` | Pipeline CI/CD (`ci-cd-deploy.yml`, `docker-publish.yml`, `postgres-publish.yml`) con builds multi-arquitectura (`linux/arm64`, `linux/amd64`) publicados en GHCR (`ghcr.io`). |
