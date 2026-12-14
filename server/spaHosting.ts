import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { verifyRestaurantSessionToken } from './authSession.ts';
import { readBearerToken } from './httpContext.ts';
import { broadcastToRoom } from './wsHub.ts';
import {
  createErrorReport,
  getQRSessionById,
  getUserMembershipForTenant,
  isGlobalOwnerActive,
} from '../src/db/repository.ts';

const PWA_ICONS = [
  { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
];

export const APP_MANIFESTS: Record<
  string,
  { id: string; name: string; short_name: string; start_url: string; scope: string; theme_color: string }
> = {
  '/manifest-admin.webmanifest': {
    id: '/admin',
    name: 'SIBERICA Admin & Caja',
    short_name: 'SIBERICA Admin',
    start_url: '/admin',
    scope: '/',
    theme_color: '#061B36',
  },
  '/manifest-waiter.webmanifest': {
    id: '/waiter',
    name: 'SIBERICA Mozos & Salón',
    short_name: 'SIBERICA Mozos',
    start_url: '/waiter',
    scope: '/',
    theme_color: '#0066E6',
  },
  '/manifest-kitchen.webmanifest': {
    id: '/kitchen',
    name: 'SIBERICA Pantalla de Cocina',
    short_name: 'SIBERICA Cocina',
    start_url: '/kitchen',
    scope: '/',
    theme_color: '#d97706',
  },
  '/manifest-owner.webmanifest': {
    id: '/owner',
    name: 'SIBERICA Owner SaaS',
    short_name: 'SIBERICA Owner',
    start_url: '/owner',
    scope: '/',
    theme_color: '#061B36',
  },
  '/manifest-pulso.webmanifest': {
    id: '/pulso',
    name: 'SIBERICA Pulso Ejecutivo',
    short_name: 'Pulso Local',
    start_url: '/pulso',
    scope: '/',
    theme_color: '#061B36',
  },
  '/manifest-go.webmanifest': {
    id: '/go',
    name: 'SIBERICA Go',
    short_name: 'SIBERICA Go',
    start_url: '/go',
    scope: '/',
    theme_color: '#061B36',
  },
};

export function rewriteHtmlForScope(html: string, reqPath: string, hasQrQuery: boolean): string {
  const isQr = reqPath === '/qr' || reqPath.startsWith('/qr/') || hasQrQuery;
  if (isQr) {
    return html
      .replace(/<link[^>]*rel=["']manifest["'][^>]*>\s*/gi, '')
      .replace(/<meta[^>]*name=["']mobile-web-app-capable["'][^>]*>\s*/gi, '')
      .replace(/<meta[^>]*name=["']apple-mobile-web-app-capable["'][^>]*>\s*/gi, '')
      .replace(/<meta[^>]*name=["']apple-mobile-web-app-status-bar-style["'][^>]*>\s*/gi, '')
      .replace(/<meta[^>]*name=["']apple-mobile-web-app-title["'][^>]*>\s*/gi, '')
      .replace(/<title>.*?<\/title>/i, '<title>Carta Digital QR — SIBERICA</title>');
  }

  let manifestPath = '/manifest.webmanifest';
  let appTitle = 'SIBERICA';
  const isCommercial =
    reqPath === '/saas' ||
    reqPath.startsWith('/saas/') ||
    reqPath === '/planes' ||
    reqPath.startsWith('/planes/') ||
    reqPath === '/registro' ||
    reqPath.startsWith('/registro/');
  const isGoScope =
    reqPath === '/go' ||
    reqPath.startsWith('/go/') ||
    reqPath === '/comer' ||
    reqPath.startsWith('/comer/') ||
    reqPath === '/quiero-comer' ||
    reqPath.startsWith('/quiero-comer/');
  const isPublicVenue =
    reqPath.startsWith('/espera/') ||
    reqPath.startsWith('/reservar/') ||
    reqPath.startsWith('/pedir/') ||
    isGoScope;
  if (reqPath === '/admin' || reqPath.startsWith('/admin/')) {
    manifestPath = '/manifest-admin.webmanifest';
    appTitle = 'SIBERICA Admin & Caja';
  } else if (reqPath === '/waiter' || reqPath.startsWith('/waiter/')) {
    manifestPath = '/manifest-waiter.webmanifest';
    appTitle = 'SIBERICA Mozos & Salón';
  } else if (reqPath === '/kitchen' || reqPath.startsWith('/kitchen/')) {
    manifestPath = '/manifest-kitchen.webmanifest';
    appTitle = 'SIBERICA Pantalla de Cocina';
  } else if (reqPath === '/owner' || reqPath.startsWith('/owner/')) {
    manifestPath = '/manifest-owner.webmanifest';
    appTitle = 'SIBERICA Owner SaaS';
  } else if (
    reqPath === '/pulso' ||
    reqPath.startsWith('/pulso/') ||
    reqPath === '/gerencia' ||
    reqPath.startsWith('/gerencia/')
  ) {
    manifestPath = '/manifest-pulso.webmanifest';
    appTitle = 'SIBERICA Pulso Ejecutivo';
  } else if (isCommercial) {
    appTitle = 'SIBERICA SaaS — Planes, Beneficios y Registro Online';
  } else if (isPublicVenue) {
    if (isGoScope) {
      manifestPath = '/manifest-go.webmanifest';
      appTitle = 'SIBERICA Go — Restaurantes Abiertos Cerca Tuyo';
    } else {
      appTitle = reqPath.startsWith('/pedir/')
        ? 'Pedí Online Delivery & Retiro — SIBERICA'
        : reqPath.startsWith('/espera/')
          ? 'Fila Virtual en Vivo — SIBERICA'
          : 'Reservas Online — SIBERICA';
    }
  }

  let out = html;
  if (isCommercial || isPublicVenue) {
    out = out.replace(/<title>.*?<\/title>/i, `<title>${appTitle}</title>`);
  }
  if (/<link[^>]*rel=["']manifest["'][^>]*>/i.test(out)) {
    out = out.replace(
      /<link([^>]*)rel=["']manifest["']([^>]*)href=["'][^"']*["']([^>]*)>/i,
      `<link$1rel="manifest"$2href="${manifestPath}"$3>`,
    );
  } else {
    out = out.replace('</head>', `  <link rel="manifest" href="${manifestPath}" />\n  </head>`);
  }
  out = out.replace(
    /<meta([^>]*)name=["']apple-mobile-web-app-title["']([^>]*)content=["'][^"']*["']([^>]*)>/i,
    `<meta$1name="apple-mobile-web-app-title"$2content="${appTitle}"$3>`,
  );
  return out;
}

export async function mountSpaAndErrorHandlers(app: express.Application): Promise<void> {
  for (const [routePath, meta] of Object.entries(APP_MANIFESTS)) {
    app.get(routePath, (_req, res) => {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.json({
        ...meta,
        description: `${meta.name} — Suite Gastronómica SIBERICA`,
        background_color: '#F3F6FA',
        display: 'standalone',
        icons: PWA_ICONS,
      });
    });
  }

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Ruta solicitada no encontrada.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.use(async (req, res, next) => {
      const accept = String(req.headers.accept || '');
      const isHtmlNav =
        req.method === 'GET' &&
        accept.includes('text/html') &&
        !req.path.startsWith('/api/') &&
        !req.path.startsWith('/ws') &&
        !req.path.startsWith('/@') &&
        !req.path.includes('.');
      if (!isHtmlNav) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf-8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const scoped = rewriteHtmlForScope(transformed, req.path, Boolean(req.query.qr));
        res.status(200).set({ 'Content-Type': 'text/html' }).end(scoped);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath, { index: false }));
    app.get('*', (req, res) => {
      const htmlPath = path.join(distPath, 'index.html');
      const rawHtml = fs.readFileSync(htmlPath, 'utf-8');
      const scoped = rewriteHtmlForScope(rawHtml, req.path, Boolean(req.query.qr));
      res.status(200).set({ 'Content-Type': 'text/html' }).send(scoped);
    });
  }

  app.use(
    async (
      err: unknown,
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      const message = err instanceof Error ? err.message : String(err);
      const stackTrace = err instanceof Error && err.stack ? err.stack : '';
      let tenantId: number | null = null;
      try {
        const token = readBearerToken(req);
        const tenantRaw = Number(req.query.tenantId ?? req.body?.tenantId ?? req.headers['x-tenant-id']);
        const staffSession = token ? verifyRestaurantSessionToken(token, 'staff') : null;
        const ownerSession = token ? verifyRestaurantSessionToken(token, 'owner') : null;
        if (ownerSession && (await isGlobalOwnerActive(ownerSession.email))) {
          if (Number.isInteger(tenantRaw) && tenantRaw > 0) tenantId = tenantRaw;
        } else if (staffSession && Number.isInteger(tenantRaw) && tenantRaw > 0) {
          const membership = await getUserMembershipForTenant(staffSession.email, tenantRaw, [
            'waiter',
            'kitchen',
            'restaurant_admin',
          ]);
          if (membership) tenantId = membership.tenantId;
        } else if (typeof req.body?.qrSessionId === 'string' && req.body.qrSessionId.trim()) {
          const qr = await getQRSessionById(req.body.qrSessionId.trim());
          if (qr) tenantId = qr.tenantId;
        }
      } catch {
        tenantId = null;
      }
      try {
        const saved = await createErrorReport({
          tenantId,
          sourceApp: 'backend',
          severity: 'fatal',
          message,
          stackTrace,
          urlPath: req.originalUrl || req.path || '/api',
          reporterEmail: 'server@siberica',
        });
        broadcastToRoom('platform:global', 'error_report:created', saved);
        if (saved.tenantId) {
          broadcastToRoom(`tenant:${saved.tenantId}`, 'error_report:created', saved);
        }
      } catch {
        // Ignore secondary logging failure
      }
      if (!res.headersSent) {
        res.status(500).json({ error: 'Error interno inesperado del servidor.' });
      }
    },
  );
}
