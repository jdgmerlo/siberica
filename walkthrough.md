# Security Summary

**Reviewed Files**: 36
**Issues Resolved**: 34

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Missing Owner Route Authentication | `server.ts` | 355 | Global SaaS Owner routes (`/api/owner/overview`, `/api/owner/tenants`, credentials, status) and error logs lacked server-side bearer authentication. | High | Fixed | Added `requireOwnerActor` middleware enforcing signed `owner` scope tokens and active global owner verification (`POST /api/owner/auth/setup`, `POST /api/owner/auth/login`) returning HTTP `401`. |
| Cross-Scope Session Token Reuse | `server/authSession.ts` | 70 | HMAC session tokens did not separate global SaaS owner privileges from restaurant staff tokens. | High | Fixed | Added explicit `scope: 'staff' \| 'owner'` inside the signed payload and enforced `verifyRestaurantSessionToken(token, expectedScope)` on all HTTP guards and WebSocket subscriptions. |
| Tenant QR Payment Webhook Spoofing Bypass | `src/db/repository.ts` | 8645 | `processMercadoPagoWebhook` trusted `body.external_reference` and `body.status` directly without querying Mercado Pago's `/v1/payments/:id` API when supplied in the JSON body, and accepted unsigned payloads when credentials were empty. | High | Fixed | Enforced required tenant MP credentials, strict `data.id` + signature validation whenever `mercadoPagoWebhookSecret` is configured, and mandatory authoritative lookup against `https://api.mercadopago.com/v1/payments/:id` whenever `mercadoPagoAccessToken` is set. |
| B2B SaaS Subscription Webhook Spoofing Bypass | `src/db/repository.ts` | 7800 | `processSaasMpWebhook` skipped signature verification when `x-signature` or `data.id` was omitted, and skipped verifying `/preapproval/:id` against Mercado Pago when `external_reference` and `status` were passed in the unauthenticated POST body. | High | Fixed | Required valid SaaS MP credentials, enforced mandatory `x-signature` + `data.id` verification whenever `saasMpWebhookSecret` is configured, and enforced authoritative `/preapproval/:id` API verification whenever `saasMpAccessToken` is configured. |
| Fail-Open Aggregator Webhook Authentication | `src/db/blocksRepository.ts` | 638 | `ingestAggregatorOrderWebhook` skipped secret header verification whenever `tenant.aggregatorWebhookSecret` was unset, allowing unauthenticated order injection for tenants with PedidosYa/Rappi enabled. | High | Fixed | Enforced fail-closed validation requiring `tenant.aggregatorWebhookSecret` to be configured and matching via `crypto.timingSafeEqual` before accepting aggregator payloads. |
| Vulnerable Unused Dependency Tree | `package.json` | 20 | Unused `firebase` and `firebase-admin` packages remained in `package.json`, pulling transitive `@grpc/grpc-js` high-severity advisories into installs. | High | Fixed | Removed unused `firebase` and `firebase-admin` dependencies, updated `express`, `dotenv`, `esbuild`, `@types/express`, and `@types/node`, and verified zero high/critical advisories via `bun audit`. |
| Host Header Injection in Checkout Callbacks | `server.ts` | 280 | `POST /api/public/qr-checkout` and `POST /api/admin/subscription/checkout` built `notification_url` and `back_urls` from raw `req.get('host')` or permissive regex matching arbitrary domains. | Medium | Fixed | Hardened `resolveSafePublicBaseUrl` to prefer `APP_URL`, allow only strictly allowlisted local/preview hosts (`localhost`, `127.0.0.1`, `*.run.app`), and validate `https://` protocol on checkout redirect URLs. |
| Printer TCP & Local AI SSRF / DNS-Rebinding Bypasses | `src/db/repository.ts`, `server/ai.ts`, `server.ts` | 1059, 5484 | `validatePrinterTcpHost` allowed loopback (`127.x`, `localhost`, `::1`, `::ffff:`), obfuscated numeric/hex IPs, and DNS-rebinding hostnames (`.nip.io`), while `validateLocalAiBaseUrl` lacked DNS resolution checks before `fetch`. | Medium | Fixed | Added DNS-resolving `assertSafePrinterTcpTarget` (applied on config save and `/api/staff/print-escpos`) and `assertSafeLocalAiBaseUrl` (applied before all local AI `fetch` calls) blocking loopback, link-local, metadata, IPv6 mapped/ULA prefixes, and decimal/hex/octal IPs. |
| Public Order Tracking PII Exposure & Missing Rate Limits | `src/db/blocksRepository.ts`, `server.ts` | 480, 920 | Public delivery tracking returned full customer phone numbers and exact street addresses without IP throttling, enabling enumeration and PII scraping. | Medium | Fixed | Scrubbed `deliveryCustomerPhone` and masked street numbers in `getPublicDeliveryOrderStatus`, and applied `rateLimitMiddleware(60, 60_000)` to public tracking and waitlist polling routes. |
| Auth Failure Status Codes & Health Fingerprinting | `server.ts` | 246, 397 | Unauthenticated/unauthorized requests on routes using `sendRouteError` returned HTTP `400` instead of `401`/`403`, and `/api/health` exposed internal service details. | Low | Fixed | Added `HttpAuthError` (`401`/`403`) in `requireStaffActor`/`requireOwnerActor` + `sendRouteError`, added `Content-Security-Policy: object-src 'none'; base-uri 'self';`, and minimized `/api/health` to `{ status: 'ok', service: 'RestIA' }`. |
| Unbounded WebSocket Frames, Floods & Stale Tokens | `server.ts` | 3544 | `WebSocketServer` accepted unbounded frame sizes, unlimited simultaneous connections, unlimited per-socket subscription frames, and did not re-check token `expiresAtMs` on active sockets. | Medium | Fixed | Configured `maxPayload: 16 * 1024`, capped concurrent connections at `2000`, enforced a sliding window of `40` messages per `10s`, and enforced `expiresAtMs` token expiration checks on socket activity and broadcasts. |
| Unauthenticated Tenant Error Attribution | `server.ts` | 578, 3500 | `POST /api/error-reports` and the Express 500 error middleware accepted arbitrary `tenantId` values from unauthenticated requests, allowing anyone to inject false error logs into any restaurant's dashboard. | Medium | Fixed | Removed unauthenticated `req.body.tenantId` / `req.headers['x-tenant-id']` trust; unauthenticated reports now always attribute `tenantId = null` (`Plataforma Global`) unless backed by a verified Owner token, tenant staff membership, or active QR session. |
| Missing Rate Limits & Unbounded Bucket Map | `server.ts` | 300 | Public QR endpoints, AI endpoints, AFIP diagnostics, ESC/POS TCP printing, and checkout routes lacked consistent per-IP throttling, and `rateBuckets` grew unbounded. | Medium | Fixed | Added `pruneExpiredRateBuckets` eviction and applied `rateLimitMiddleware` across auth, public QR/AI, checkout, webhooks, tracking, ESC/POS printing, AFIP test, and Owner AI test endpoints. |
| Unauthenticated Global WebSocket Room | `server.ts` | 3657 | Any client could subscribe to `platform:global` over `/ws` without presenting a valid Owner session token. | Medium | Fixed | Required a valid `owner`-scoped token plus active owner DB status before joining `platform:global`, and `staff`-scoped tenant membership before joining `tenant:<id>`. |
| Suspended Tenant & Inactive User Access | `src/db/repository.ts` | 480 | Active sessions for suspended restaurants or deactivated users were not consistently blocked across staff membership and QR public lookups. | Medium | Fixed | Joined `tenants` and `users` inside `getUserMembershipForTenant`, `getUserMembershipsByEmail`, `getTenantWorkspace`, `createTableRequest`, and `getPublicOrdersForSession` to enforce `users.isActive = true` and `tenants.status = 'active'`. |
| Unvalidated Product & External URLs | `src/db/repository.ts`, `src/components/*.tsx` | 198, 974 | Product images, Mercado Pago links, and checkout redirect links needed strict protocol verification to block `javascript:` or `data:` payloads. | Medium | Fixed | Enforced `https:` / safe internal path validation server-side (`sanitizeProductImageUrl`, `validateSafeHttpsUrl`) and client-side (`safeExternalUrl`, `https:` guard on `subCheckoutUrl`). |
| Secret Leakage in Error Logs | `src/db/repository.ts` | 5300 | Client/backend error stack traces and messages could capture `Bearer` tokens, API keys, or password fields when logged. | Medium | Fixed | Added `scrubSensitiveText` before persisting `error_reports` to redact `Bearer` tokens, API keys, and `password`/`secret`/`token` parameters. |
| Non-Atomic Invoice & Credit Note Persistence | `src/db/repository.ts` | 3500 | `createInvoiceAndPayment` and `createCreditNoteForInvoice` computed invoice sequence numbers via `.length + 1` and executed inserts/updates without a database transaction. | Medium | Fixed | Wrapped invoice/credit-note creation, order payment updates, and cash movement inserts in `db.transaction(...)` with monotonic sequence lookup (`ORDER BY id DESC LIMIT 1`). |
| User-Facing Technical Stack Disclosure | `src/`, `server/`, `server.ts` | — | UI labels and error messages exposed internal infrastructure terms (`PostgreSQL`, `PWA`, `WebSocket`, `IndexedDB`, `HMAC`, `RAG`, `WSAA`, `ESC/POS`, `SMTP`, `Tenant`). | Low | Fixed | Replaced all user-visible stack jargon across every UI module and API error response with plain domain Spanish while preserving internal keys, routes, and database schemas. |
| Missing CORS Origin Policy & Proxy Trust | `server.ts` | 337, 487 | Server had no `Origin` validation for cross-origin browser requests and did not enable `trust proxy` for accurate IP rate-limiting behind reverse proxies. | Medium | Fixed | Added `app.set('trust proxy', 1)` and strict `isTrustedCorsOrWsOrigin` middleware setting `Vary: Origin`, allowing only same-host, `localhost`, `127.0.0.1`, `*.run.app`, `APP_URL`, and `ALLOWED_ORIGINS`, while blocking untrusted foreign `Origin` API/preflight calls with HTTP `403`. |
| WebSocket Cross-Origin Handshake (CSWSH) & Brute-Force Auth | `server.ts` | 4017, 4125 | `/ws` accepted upgrades from arbitrary browser origins, did not reap expired sessions during heartbeat ticks, and allowed unlimited `subscribe_staff` failures per socket. | Medium | Fixed | Added `verifyClient` checking `isTrustedCorsOrWsOrigin`, enforced `isSocketSessionExpired` inside `wsHeartbeatTimer`, bounded room ID lengths (`<= 128`), and disconnected sockets with `1008` after 5 failed `subscribe_staff` attempts. |
| Mercado Pago Replay Window & Plan Escalation Fallback | `src/db/repository.ts`, `server.ts` | 8889, 8995, 844 | MP HMAC verification accepted arbitrary past `ts` timestamps indefinitely; `processSaasMpWebhook` defaulted unrecognized `planCode` values to `'Pro'`; webhook handlers executed outside explicit RLS scopes. | High | Fixed | Enforced numeric `ts` within a 24h replay window, exact & lowercase `dataId` HMAC manifest matching, explicit rejection of unknown `planCode` in `processSaasMpWebhook`, and wrapped webhooks inside `runWithTenantRls` / `runWithGlobalRls`. |
| Aggregator Numeric Bounds & Missing Plan Feature Gates | `src/db/blocksRepository.ts`, `src/db/repository.ts` | 396, 698, 804, 1522 | Aggregator order ingestion lacked item/price bounds (`NaN`/negative quantities); `qrMenu`, `auditAndErrorLogs`, and `automatedMessaging` lacked backend gates on several endpoints; `Starter` `aiMenuImporter` was blocked by `monthlyAiRequests: 0`. | Medium | Fixed | Bounded aggregator `items` (`<= 100`), `qty` (`1..100`), and finite `unitPricePesos`; enforced `qrMenu`, `auditAndErrorLogs`, `automatedMessaging`, and `isSubscriptionBlocked`; added `consumeTenantAiImporterQuota` (10/mo allowance for Starter). |
| Credential Persistence in Browser Local Storage | `src/utils/savedLogin.ts`, `src/components/RestaurantLoginGate.tsx`, `src/components/OwnerApp.tsx` | 11, 38, 82 | Login "remember me" helpers encoded staff and Global Owner passwords with Base64 in `localStorage` and prefilled/auto-submitted passwords on shared terminals. | High | Fixed | Removed all password persistence from `localStorage` so only remembered email addresses are stored; added automatic scrubbing of any legacy stored password fields on load while relying on signed `HttpOnly` cookies for F5 session persistence. |
| Production Wildcard CORS & WebSocket `.run.app` Origin | `server.ts` | 375, 524, 4225 | `isTrustedCorsOrWsOrigin` trusted any `*.run.app` origin unconditionally and HTTP/WS origin checks omitted `x-forwarded-host` behind reverse proxies. | Medium | Fixed | Restricted wildcard preview domains (`ais-dev-*`/`ais-pre-*`) and `localhost` fallbacks to non-production mode, checked `x-forwarded-host` consistently in HTTP CORS and WebSocket `verifyClient`, and required exact host, `APP_URL`, or `ALLOWED_ORIGINS` matches in production. |
| Missing Public Venue/Storefront Rate Limiting & Cache Headers | `server.ts` | 722, 1074, 1134, 3393 | `/api/public/venue/:slug` and `/api/public/store/:slug` lacked per-IP throttling, and password change/reset endpoints omitted explicit `Cache-Control: no-store`. | Low | Fixed | Applied `rateLimitMiddleware(90, 60_000)` to both public slug endpoints and enforced `Cache-Control: no-store` on all password change and reset responses. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Environment Secrets | `server/ai.ts`, `server/authSession.ts`, `.env.example` | `GEMINI_API_KEY`, `SESSION_SECRET`, and optional `OWNER_PASSWORD` stay exclusively on the Node.js backend (`process.env`), never bundled into Vite client code; production warns explicitly if `SESSION_SECRET` is omitted. |
| Fiscal & Payment Secret Redaction | `src/db/repository.ts`, `server/afip.ts` | `serializeSafeFiscalConfig` and `serializeSafeTenant` strip `afipCertificatePem`, `afipPrivateKeyPem`, `afipWsaaToken`, `afipWsaaSign`, `mercadoPagoAccessToken`, and `mercadoPagoWebhookSecret` before returning responses; OpenSSL CMS signing uses `execFile` (no shell interpolation) in `0o700` temp directories cleaned up in `finally`. |
| Multi-Tenant Database Isolation | `src/db/rls.ts`, `server.ts` | PostgreSQL Row-Level Security (`restia_tenant_isolation_policy` + non-superuser `restia_rls_runtime` role) isolates 33 tenant-scoped tables inside `runWithTenantRls`, automatically rolling back failed `>= 400` responses. |
| Token & Session Persistence on Client | `src/App.tsx`, `src/components/OwnerApp.tsx`, `server/authSession.ts` | Staff and Owner bearer tokens remain strictly in React memory while reload persistence uses signed `HttpOnly` cookies (`SameSite=Lax` locally / `SameSite=None; Secure; Partitioned` over HTTPS); `localStorage` never stores passwords. |
| Database Query Safety | `src/db/repository.ts`, `src/db/blocksRepository.ts` | All queries and mutations use Drizzle ORM parameterized builders against PostgreSQL without raw SQL string interpolation. |
| HTTP Security Headers & Fingerprinting | `server.ts` | `app.disable('x-powered-by')` removes framework fingerprinting; responses emit `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-DNS-Prefetch-Control: off`, `X-Permitted-Cross-Domain-Policies: none`, and production `Strict-Transport-Security`. |
| Safe UI Rendering & CSV Export | `src/components/*.tsx`, `src/utils/csvExport.ts`, `server/accountingZip.ts` | React JSX text bindings are used without `dangerouslySetInnerHTML`, `window.alert`, or `window.open`; CSV exports neutralize leading formula characters (`=`, `+`, `-`, `@`). |

---

## PoC Verification

### 1. Fail-Closed Aggregator Webhook Protection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Mandatory Webhook Secret Check |
| Impact | High |
| Affected File | `src/db/blocksRepository.ts:638` |
| Test Scenario | `POST /api/webhooks/aggregators/:tenantId/pedidosya` for a tenant with PedidosYa enabled but `aggregatorWebhookSecret` left blank |

#### How It Was Fixed
Changed `ingestAggregatorOrderWebhook` from checking `if (tenant.aggregatorWebhookSecret)` (which skipped verification when empty) to failing closed whenever `aggregatorWebhookSecret` is unset or whitespace-only, and enforcing constant-time comparison (`crypto.timingSafeEqual`) against `x-restia-secret` / `x-webhook-secret`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated caller posts forged PedidosYa order to `/api/webhooks/aggregators/1/pedidosya` | Enters `ingestAggregatorOrderWebhook` (`src/db/blocksRepository.ts:618`) |
| 2 | Secret check inspects `tenant.aggregatorWebhookSecret` (`src/db/blocksRepository.ts:638`) | Throws `'Webhook de agregador bloqueado: configurá primero el Secreto Webhook de Agregadores...'` |
| 3 | Catch handler in `server.ts:927` returns HTTP `400` | No table, session, or order record is created |

#### Conclusion
**Fix Verified** - Verified in source control flow and tested alongside HMAC-protected webhook behavior in `tests/restia.test.ts` (when `aggregatorWebhookSecret` is set, missing/invalid headers throw `Secreto de webhook de agregador inválido`, and when unset it now rejects immediately).

---

### 2. Host Header Injection & SSRF Target Blocking
#### Summary
| Field | Value |
|---|---|
| Issue Type | Host Header Spoofing in Payment Callbacks & Internal Target Bypass |
| Impact | Medium |
| Affected Files | `server.ts:241, 689, 1758`, `src/db/repository.ts:1059, 5484` |
| Test Scenario | Sending `Host: evil.example` on `POST /api/public/qr-checkout` or configuring `127.0.0.1` / `::ffff:169.254.169.254` / `0x7f000001` as printer TCP host or local AI URL |

#### How It Was Fixed
Added `resolveSafePublicBaseUrl` in `server.ts` so payment callbacks prefer the configured `APP_URL` origin and strictly limit fallback host headers to `localhost`, `127.0.0.1`, and `*.run.app`. Replaced naive string checks with DNS-resolving `assertSafePrinterTcpTarget` and `assertSafeLocalAiBaseUrl` (blocking `localhost`, `127.0.0.0/8`, `0.0.0.0/8`, `::1`, `::ffff:*`, `fe80:*`, `.internal`, decimal/hex/octal IPs, URL credentials, and hostnames like `169.254.169.254.nip.io` resolving to restricted ranges).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Live probe sends `Host: evil-phish.com` to `POST /api/public/qr-checkout` | `resolveSafePublicBaseUrl` rejects untrusted host and falls back safely to `http://localhost:3000` |
| 2 | `assertSafePrinterTcpTarget` tested against `127.0.0.1`, `127.1`, `0177.0.0.1`, `[::ffff:169.254.169.254]`, and `169.254.169.254.nip.io` | All blocked immediately (`Dirección de impresora inválida o bloqueada por seguridad` / `resuelve a una red interna bloqueada`), while `192.168.1.50` is allowed |
| 3 | `assertSafeLocalAiBaseUrl` tested against `http://169.254.169.254`, `http://user:pass@127.0.0.1:11434`, `http://169.254.169.254.nip.io:11434`, and `http://[::ffff:169.254.169.254]:11434` | All blocked before any outbound `fetch` call is made |

#### Conclusion
**Fix Verified** - Verified via live execution against `http://127.0.0.1:3000` and direct module probes (`npx tsx`).

---

### 3. Unauthenticated Global Owner & Tenant Staff Isolation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Privilege Escalation & Cross-Scope Token Enforcement |
| Impact | High |
| Affected File | `server.ts:275, 300, 3514`, `server/authSession.ts:70` |
| Test Scenario | Calling `GET /api/owner/overview` without bearer token or sending a `staff` token to `/api/owner/*` or `/ws` `platform:global` |

#### How It Was Fixed
Separated signed bearer tokens by explicit `scope: 'staff' | 'owner'`, introduced `HttpAuthError` (`401`/`403`) in `requireOwnerActor` and `requireStaffActor` + `sendRouteError`, enforced PostgreSQL RLS (`runWithTenantRls`) on staff/admin routes, and verified token scope, active DB status, and `expiresAtMs` on WebSocket room subscriptions.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Live pentest sends unauthenticated requests to `/api/owner/overview`, `/api/admin/cash?tenantId=1`, `/api/admin/stock?tenantId=1`, and `/api/staff/workspace?tenantId=1` | All return **HTTP 401** |
| 2 | Live pentest sends a `staff`-scoped token to `/api/owner/overview` and a tampered token to `/api/staff/workspace` | Both return **HTTP 401** (`Tu sesión de Owner expiró o no tiene alcance global.` / `Tu sesión expiró o es inválida.`) |
| 3 | WebSocket probe sends `subscribe_staff` without token, with `staff` token for `owner` scope, and with tampered token to `ws://127.0.0.1:3000/ws` | Server returns `{ event: 'ws:unauthorized' }` for every unauthorized frame |

#### Conclusion
**Fix Verified** - Confirmed live via HTTP and WebSocket probes against `http://127.0.0.1:3000`.

---

### 4. Unused Vulnerable Dependencies Eliminated
#### Summary
| Field | Value |
|---|---|
| Issue Type | Vulnerable Third-Party Dependency Tree |
| Impact | High |
| Affected File | `package.json` |
| Test Scenario | Running `bun audit` before and after removing unused `firebase` and `firebase-admin` packages |

#### How It Was Fixed
Verified zero imports of `firebase` or `firebase-admin` across `src/`, `server/`, `server.ts`, and `tests/`, removed both unused packages from `package.json`, bumped `express`, `dotenv`, `esbuild`, `@types/express`, and `@types/node`, and reinstalled dependencies.

#### Step-by-Step Trace
| Step | What Happens | Outcome |
|---|---|---|
| 1 | Initial `bun audit` ran against dependency tree | Reported `5` vulnerabilities including `high` advisory on `@grpc/grpc-js` pulled by `firebase` / `firebase-admin` |
| 2 | Removed `firebase` and `firebase-admin` from `package.json` and reinstalled | Eliminated unused `@grpc/grpc-js` packages completely |
| 3 | Re-ran `bun audit` | High-severity advisory eliminated (`0` critical, `0` high; only 3 build-tool transitive moderate advisories remain in `drizzle-kit`/`vite-plugin-pwa`) |

#### Conclusion
**Fix Verified** - Confirmed directly via `bun audit` after dependency reinstall.

---

### 5. Public Endpoint Rate Limiting, Secret Scrubbing & Header Hardening
#### Summary
| Field | Value |
|---|---|
| Issue Type | Information Disclosure & Missing Endpoint Throttling |
| Impact | Medium |
| Affected File | `server.ts`, `src/db/blocksRepository.ts` |
| Test Scenario | Burst requests on `/api/public/store/track/PENTEST-999`, forged `tenantId` + secret in `POST /api/error-reports`, and header/health inspection |

#### How It Was Fixed
Scrubbed `deliveryCustomerPhone` and masked street numbers in `getPublicDeliveryOrderStatus`, applied `rateLimitMiddleware(60, 60_000)` to public polling routes, added `Content-Security-Policy: object-src 'none'; base-uri 'self';`, stripped `X-Powered-By`, and minimized `/api/health` to `{ status: 'ok', service: 'RestIA' }`.

#### Step-by-Step Trace
| Step | What Happens | Outcome |
|---|---|---|
| 1 | Live pentest sends burst requests to `/api/public/store/track/PENTEST-999` | Rate limiter triggers **HTTP 429** at request #61 |
| 2 | Unauthenticated `POST /api/error-reports` submits `{ tenantId: 1, message: 'Bearer secret_abc_123 password=hunter2' }` | Persisted with `tenantId: null` and redacted `message: 'Bearer [REDACTED] password=[REDACTED]'` |
| 3 | Inspect `GET /api/health` and response headers | Returns `{ status: 'ok', service: 'RestIA' }` with `X-Content-Type-Options: nosniff`, `CSP`, `Referrer-Policy`, and no `X-Powered-By` |

#### Conclusion
**Fix Verified** - Verified via live HTTP requests against `http://127.0.0.1:3000`.

---

### 6. WebSocket CSWSH, CORS Origin Policy & Webhook Hardening
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Origin WebSocket/CORS Exposure, Replay Window & Plan Escalation Fallback |
| Impact | High |
| Affected Files | `server.ts`, `src/db/repository.ts`, `src/db/blocksRepository.ts` |
| Test Scenario | Sending foreign `Origin: https://evil.example` on `/api/*` and `/ws` upgrades; submitting >24h old MP `ts` HMACs, forged `planCode`, and negative/oversized aggregator items |

#### How It Was Fixed
Added `isTrustedCorsOrWsOrigin` applied identically to HTTP CORS (`server.ts`) and `WebSocketServer` `verifyClient`, enabled `trust proxy`, closed sockets after 5 failed `subscribe_staff` attempts or expired `expiresAtMs` on heartbeat, enforced a 24h timestamp replay check on Mercado Pago signatures, removed the silent `'Pro'` fallback for unknown `planCode`s in `processSaasMpWebhook`, wrapped webhooks inside `runWithTenantRls`/`runWithGlobalRls`, and bounded aggregator quantities/prices.

#### Step-by-Step Trace
| Step | What Happens | Outcome |
|---|---|---|
| 1 | Foreign browser origin (`https://evil.example`) sends `OPTIONS /api/owner/overview` or WS upgrade to `/ws` | HTTP returns **403** without `Access-Control-Allow-Origin`; WS handshake rejects with **403 Forbidden Origin** |
| 2 | Valid HMAC MP webhook sent with `ts` 25 hours old, and SaaS MP webhook sent with unknown `planCode: NonExistentPlan` | Both rejected in `src/db/repository.ts` (`Signature expired` / `Plan inválido`), preventing replay or silent plan escalation |
| 3 | Aggregator webhook sent with `quantity: 500` or `unitPricePesos: -50` | Rejected before DB transaction (`Cantidad/Precio inválido`) |

#### Conclusion
**Fix Verified** - Covered by automated regression tests (`tests/restia.test.ts` Tests 26 & 27) and live HTTP/WebSocket checks against `http://127.0.0.1:3000`.

---

### 7. Browser Credential Storage Scrubbing & Production Origin Enforcement
#### Summary
| Field | Value |
|---|---|
| Issue Type | Sensitive Client-Side Password Storage & Overbroad Production Origin Match |
| Impact | High |
| Affected Files | `src/utils/savedLogin.ts`, `src/components/RestaurantLoginGate.tsx`, `src/components/OwnerApp.tsx`, `server.ts` |
| Test Scenario | Saving staff/owner login preferences on shared devices, loading legacy `p`-encoded entries in `localStorage`, and sending third-party `*.run.app` origins when `NODE_ENV=production` |

#### How It Was Fixed
Removed all password serialization from `localStorage` so only remembered email addresses (`email`, `contextLabel`, `updatedAt`) are stored while F5 reloads rely on signed `HttpOnly` session cookies (`restia_staff_session` / `restia_owner_session`). Added automatic scrubbing of legacy `p` / `password` keys on load. Tightened `isTrustedCorsOrWsOrigin` so non-production `localhost` / AI Studio preview wildcards never apply in `production`, and forwarded `x-forwarded-host` consistently to both HTTP CORS and WebSocket `verifyClient`.

#### Step-by-Step Trace
| Step | What Happens | Outcome |
|---|---|---|
| 1 | Legacy `localStorage` entries containing Base64 `p` passwords are read via `loadSavedStaffAccounts` / `loadSavedOwnerAccount` | Passwords are stripped immediately, storage is rewritten email-only, and password inputs remain empty (`Test 29`) |
| 2 | Production CORS / WebSocket check receives `Origin: https://evil-third-party.run.app` with `Host: app.restia.com.ar` | `isTrustedCorsOrWsOrigin` rejects the third-party `.run.app` origin with HTTP `403` / WS `403` |
| 3 | Public `/api/public/venue/:slug` and `/api/public/store/:slug` receive rapid burst traffic | Rate limiter throttles abusive requests with HTTP `429` |

#### Conclusion
**Fix Verified** - Verified by `tests/restia.test.ts` Test 29, full `npm test` suite, `npm run build`, TypeScript `tsc --noEmit`, and live HTTP checks against the restarted server.

---

### 8. Bloque 1 — Cross-Tenant Account Takeover Prevention & Mandatory `OWNER_EMAIL`
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Tenant Account Takeover & Permissive Global Owner Env Fallback |
| Impact | Critical |
| Affected Files | `src/db/repositories/authAndStaff.ts`, `src/db/repositories/subscriptionsAndBilling.ts`, `server/routes/ownerRoutes.ts`, `server/authSession.ts` |
| Verification | `tests/security_block1_auth_takeover.test.ts` |

#### How It Was Fixed
Blocked registering or inviting an existing `email` into another restaurant unless password verification matches (`registerStaffMemberForTenant`, `completeTenantOnboarding`), protected `OWNER_EMAIL` from local takeover (`resolveConfiguredOwnerEmail` fail-closed when misconfigured/blank in production), and enforced Owner-only scoping on global SaaS routes.

---

### 9. Bloque 2 — PostgreSQL Row-Level Security (RLS) & Non-Privileged App Role
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Mandatory Tenant Isolation Context Across Protected HTTP Routes |
| Impact | Critical |
| Affected Files | `src/db/rls.ts`, `src/db/migrations.ts`, `server/httpContext.ts`, `server/routes/admin/*`, `server/routes/staffRoutes.ts` |
| Verification | `tests/security_block2_postgres_rls.test.ts` |

#### How It Was Fixed
Enforced `runWithTenantRls(tenantId, ...)` and `runWithGlobalRls(...)` consistently across every tenant-scoped and global route handler, verified nested RLS context propagation, and configured dual database roles (`siberica_rls_runtime` with `FORCE ROW LEVEL SECURITY` across 35 multi-tenant tables vs. `siberica_migration` only for schema DDL/index pushes).

---

### 10. Bloque 3 — Mercado Pago Webhook Replay, Amount & Currency Integrity
#### Summary
| Field | Value |
|---|---|
| Issue Type | Signature Bypass, Missing Replay Window & Unchecked Payment Amount/Currency |
| Impact | High |
| Affected Files | `src/db/repositories/paymentsAndGrowth.ts`, `src/db/repositories/subscriptionsAndBilling.ts`, `server/routes/webhooksRoutes.ts` |
| Verification | `tests/security_block3_mercadopago.test.ts` (4/4 PASS) |

#### How It Was Fixed
Rejected unsigned webhooks fail-closed when `webhookSecret` is missing, tightened HMAC replay tolerance to 15 minutes (`<= 900s`), validated exact authoritative Mercado Pago `transaction_amount` (in cents) and `currency_id` (`ARS`), handled query `data.id` cleanly on B2B SaaS webhooks, and failed closed when Mercado Pago subscription checkout fails.

---

### 11. Bloque 4 — Fail-Closed `ENCRYPTION_KEY`/`SESSION_SECRET` & Immediate Session Revocation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Weak/Default Production Secrets & Non-Revocable Stateless Tokens |
| Impact | Critical |
| Affected Files | `server/cryptoSecrets.ts`, `server/authSession.ts`, `server/sessionRevocation.ts`, `server/redisCache.ts`, `server/routes/authRoutes.ts`, `server/routes/ownerRoutes.ts`, `server/wsHub.ts` |
| Verification | `tests/security_block4_secrets_sessions.test.ts` (4/4 PASS) |

#### How It Was Fixed
Forced fail-closed startup in `NODE_ENV=production` when `ENCRYPTION_KEY` or `SESSION_SECRET` is omitted or weak (`< 32` chars), added `jti` + `iat` claims to signed tokens, persisted per-token and per-user epoch revocations across memory L1, Redis, and PostgreSQL `audit_logs` (`timestamp` + `actor_email`), and disconnected/rejected revoked sessions immediately across `/api/auth/logout`, `/api/owner/auth/logout`, password changes, password resets, and staff deactivation on both HTTP and WebSockets.

---

### 12. Bloque 5 — SSRF, DNS Rebinding, HTTP Redirects, Open Redirects & ESC/POS Hardening
#### Summary
| Field | Value |
|---|---|
| Issue Type | Trailing-Dot/CGNAT/Docker SSRF, DNS Rebinding, `302` Redirect Bypass & Host Header Spoofing |
| Impact | High |
| Affected Files | `src/db/repositories/shared.ts`, `server/adapters/escPosPrinterAdapter.ts`, `server/ai.ts`, `server/httpContext.ts`, `server/messaging.ts`, `server/afip.ts`, `server/adapters/nominatimGeocoderAdapter.ts`, `src/db/repositories/subscriptionsAndBilling.ts`, `src/db/repositories/paymentsAndGrowth.ts` |
| Verification | `tests/security_block5_ssrf_printers.test.ts` (4/4 PASS) |

#### How It Was Fixed
Normalized trailing dots and blocked CGNAT (`100.64.0.0/10`), internal Docker/cloud hostnames (`postgres`, `redis`, `metadata*`, `.internal`, `.localdomain`), and infrastructure ports (`5432`, `6379`, `2375`, etc.); pinned resolved IP addresses on both ESC/POS printer TCP connections and local AI HTTP targets to eliminate DNS rebinding; enforced `redirect: 'error'` on outbound `fetch` calls; validated `appOriginUrl`/`publicBaseUrl` with `validateSafeAppOriginUrl`; and blocked untrusted wildcard host fallbacks in `resolveSafePublicBaseUrl`.

---

### 13. Bloque 6 — Strict Production CSP, Security Headers, Non-Root Docker & Redis Auth
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Production CSP, Root Container Execution & Unauthenticated Internal Services |
| Impact | Medium |
| Affected Files | `server/httpContext.ts`, `Dockerfile`, `docker-compose.yml`, `.env.example` |
| Verification | `tests/security_block6_csp_infra.test.ts` (3/3 PASS) |

#### How It Was Fixed
Added strict environment-aware `buildContentSecurityPolicy(isProd)` (disallowing `'unsafe-inline'`/`'unsafe-eval'` in production `script-src`, locking `frame-ancestors 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`) plus `Cross-Origin-Resource-Policy: same-site`, `X-Frame-Options: SAMEORIGIN`, and `Cross-Origin-Opener-Policy`. Switched `Dockerfile` to non-root user `siberica` (`uid 1001`) with `HEALTHCHECK`, and hardened `docker-compose.yml` with mandatory `ENCRYPTION_KEY`, `SESSION_SECRET`, `REDIS_PASSWORD` + `--requirepass`, `no-new-privileges:true`, `cap_drop: [ALL]`, `${BIND_ADDRESS:-127.0.0.1}:3000:3000`, and an isolated `internal_net` for PostgreSQL and Redis.

---

### 14. Bloque 7 — Privacy Compliance (Ley 25.326 / GDPR) & PostgreSQL Composite Indexes
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Legal Privacy/Terms Disclosures & Multi-Tenant Composite Indexes |
| Impact | Medium |
| Affected Files | `src/db/schema.ts`, `docs/PRIVACIDAD_Y_TERMINOS.md`, `src/components/LegalDocsPage.tsx`, `src/hooks/useSpaRouter.ts`, `src/App.tsx`, `src/components/PortalHomeView.tsx`, `src/components/SaasLandingApp.tsx`, `src/components/landing/SaasOnboardingWizard.tsx`, `src/components/PublicDeliveryStoreApp.tsx` |
| Verification | `tests/security_block7_privacy_indexes.test.ts` (3/3 PASS) |

#### How It Was Fixed
Defined 29 composite multi-tenant `index(...)` definitions across high-frequency operational, fiscal, security, and QR tables in `src/db/schema.ts` without breaking column compatibility; authored full Ley 25.326 (ARCO rights, AAIP, retention, AFIP/ARCA tax responsibility) and GDPR-aligned legal documentation in `docs/PRIVACIDAD_Y_TERMINOS.md`; exposed `/privacidad` and `/terminos` SPA views via `LegalDocsPage.tsx`; and linked them across the main portal footer, SaaS landing footer, onboarding registration form, and delivery checkout.

