import 'dotenv/config';
import http from 'node:http';
import express from 'express';
import { assertProductionAuthSecretsConfigured } from './server/authSession.ts';
import { createServerContainer } from './server/container.ts';
import { assertProductionEncryptionKeyConfigured } from './server/cryptoSecrets.ts';
import {
  PORT,
  securityAndCorsMiddleware,
  tenantRlsMiddleware,
} from './server/httpContext.ts';
import { createAdminRouter } from './server/routes/adminRoutes.ts';
import { createAuthRouter } from './server/routes/authRoutes.ts';
import { createDinerRouter } from './server/routes/dinerRoutes.ts';
import { createOwnerRouter } from './server/routes/ownerRoutes.ts';
import { createPublicRouter } from './server/routes/publicRoutes.ts';
import { createStaffRouter } from './server/routes/staffRoutes.ts';
import { createWebhooksRouter } from './server/routes/webhooksRoutes.ts';
import { startBackgroundScheduler } from './server/scheduler.ts';
import { mountSpaAndErrorHandlers } from './server/spaHosting.ts';
import { attachWebSocketServer } from './server/wsHub.ts';
import { runAutoDatabaseMigrations } from './src/db/migrations.ts';

async function startServer(): Promise<void> {
  assertProductionAuthSecretsConfigured();
  assertProductionEncryptionKeyConfigured();
  const container = createServerContainer();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use('/api/admin/ai/import-menu', express.json({ limit: '10mb' }));
  app.use(express.json({ limit: '1mb' }));
  app.use(securityAndCorsMiddleware);

  // Domain API Routers with explicitly injected port contracts
  app.use(createPublicRouter(container.publicRouterDeps));
  app.use(createWebhooksRouter(container.webhooksRouterDeps));
  app.use(createAuthRouter(container.authRouterDeps));
  app.use(createDinerRouter(container.dinerRouterDeps));

  // Enforce PostgreSQL tenant RLS transaction isolation across staff & admin endpoints
  app.use(['/api/staff', '/api/admin'], tenantRlsMiddleware);
  app.use(createStaffRouter(container.staffRouterDeps));
  app.use(createAdminRouter(container.adminRouterDeps));

  // Global SaaS Owner Console & Auth
  app.use(createOwnerRouter(container.ownerRouterDeps));

  // Dedicated PWA manifests, Vite/dist SPA hosting, and Express error fallback
  await mountSpaAndErrorHandlers(app);

  const server = http.createServer(app);
  attachWebSocketServer(server, container.wsHubAuth);

  await runAutoDatabaseMigrations().catch((err) => {
    console.warn(
      '[SIBERICA DB Migration] Advertencia ejecutando migración automática al arrancar:',
      err instanceof Error ? err.message : String(err),
    );
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SIBERICA server running at http://localhost:${PORT} (bound on 0.0.0.0:${PORT})`);
    startBackgroundScheduler(container.schedulerCallbacks);
  });
}

startServer().catch((err) => {
  console.error('Fatal error starting SIBERICA server:', err);
  process.exit(1);
});
