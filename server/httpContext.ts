import type express from 'express';
import { GeocoderError } from './adapters/nominatimGeocoderAdapter.ts';
import { verifyRestaurantSessionToken } from './authSession.ts';
import type {
  HttpGuardsPort,
  OwnerActorContext,
  StaffActorContext,
} from './ports/index.ts';
import { incrementRateBucket } from './redisCache.ts';
import { isSessionTokenRevoked } from './sessionRevocation.ts';
import { createPool } from '../src/db/index.ts';
import { runWithTenantRls } from '../src/db/rls.ts';
import {
  AccountSecurityError,
  PlanRestrictionError,
  SupervisorPinRequiredError,
  TableReservedError,
  getUserMembershipForTenant,
  isGlobalOwnerActive,
  type StaffRole,
} from '../src/db/repository.ts';

export const PORT = Number(process.env.PORT) || 3000;

export class HttpAuthError extends Error {
  readonly statusCode: 401 | 403;
  constructor(message: string, statusCode: 401 | 403 = 401) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function sendRouteError(
  res: express.Response,
  err: unknown,
  fallbackStatus = 400,
  fallbackMessage = 'Error procesando la solicitud.',
): void {
  if (err instanceof HttpAuthError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  if (err instanceof AccountSecurityError) {
    res.status(err.httpStatus).json({ error: err.message });
    return;
  }
  if (err instanceof GeocoderError) {
    res.status(err.httpStatus).json({ error: err.message });
    return;
  }
  if (err instanceof SupervisorPinRequiredError) {
    res.status(err.httpStatus).json({
      error: err.message,
      code: err.code,
      requiredPermission: err.requiredPermission,
    });
    return;
  }
  if (err instanceof PlanRestrictionError) {
    res.status(err.httpStatus).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof TableReservedError) {
    res.status(403).json({ error: err.message, code: 'TABLE_RESERVED' });
    return;
  }
  res.status(fallbackStatus).json({
    error: err instanceof Error ? err.message : fallbackMessage,
  });
}

export function parseTenantId(req: express.Request): number {
  const raw = req.query.tenantId ?? req.body?.tenantId ?? req.headers['x-tenant-id'];
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('Se requiere un tenantId válido.');
  }
  return id;
}

export function readBearerToken(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length).trim() || null;
}

export function isTrustedCorsOrWsOrigin(
  originHeader: string | undefined,
  hostHeader: string | undefined,
): boolean {
  if (!originHeader) return true;
  let parsed: URL;
  try {
    parsed = new URL(originHeader.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  const cleanReqHost = String(hostHeader || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (cleanReqHost && parsed.host.toLowerCase() === cleanReqHost) {
    return true;
  }

  const hostOnly = parsed.hostname.toLowerCase();
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    if (hostOnly === 'localhost' || hostOnly === '127.0.0.1' || hostOnly === '::1') {
      return true;
    }
    if (/^ais-(dev|pre)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/i.test(hostOnly)) {
      return true;
    }
  }

  const envAppUrl = String(process.env.APP_URL || '').trim();
  if (envAppUrl && envAppUrl !== 'MY_APP_URL') {
    try {
      if (new URL(envAppUrl).origin.toLowerCase() === parsed.origin.toLowerCase()) {
        return true;
      }
    } catch {
      // Ignore malformed APP_URL
    }
  }

  const extraOrigins = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().toLowerCase())
    .filter(Boolean);
  if (extraOrigins.includes(parsed.origin.toLowerCase())) {
    return true;
  }

  return false;
}

export function isSafeCookieMutationRequest(req: express.Request): boolean {
  const requestedWith = String(req.headers['x-requested-with'] || '').trim();
  if (requestedWith === 'SIBERICA' || requestedWith === 'RestIA') {
    return true;
  }
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  if (originHeader) {
    const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
    return isTrustedCorsOrWsOrigin(originHeader, forwardedHost);
  }
  return false;
}

export function resolveSafePublicBaseUrl(req: express.Request): string {
  const envUrl = String(process.env.APP_URL || '').trim();
  if (envUrl && envUrl !== 'MY_APP_URL') {
    try {
      const parsed = new URL(envUrl);
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        !parsed.username &&
        !parsed.password
      ) {
        return parsed.origin;
      }
    } catch {
      // Fallback to strictly allowlisted host headers below
    }
  }
  const rawHost = String(req.get('host') || '').split(',')[0].trim();
  const hostNoPort = rawHost.replace(/:\d{1,5}$/, '').toLowerCase();
  const isProd = process.env.NODE_ENV === 'production';
  const proto = req.protocol === 'https' ? 'https' : 'http';
  const candidateOrigin = /^[a-z0-9.:[\]-]+$/i.test(rawHost) ? `${proto}://${rawHost}` : '';

  const allowedExtras = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().toLowerCase())
    .filter(Boolean);

  const isExplicitlyAllowed = Boolean(
    candidateOrigin && allowedExtras.includes(candidateOrigin.toLowerCase()),
  );
  const isLocal = hostNoPort === 'localhost' || hostNoPort === '127.0.0.1' || hostNoPort === '::1';
  const isPreviewHost =
    !isProd && /^ais-(dev|pre)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/i.test(hostNoPort);

  const safeHost =
    /^[a-z0-9.-]+(:\d{1,5})?$/i.test(rawHost) && (isExplicitlyAllowed || isLocal || isPreviewHost)
      ? rawHost
      : `127.0.0.1:${PORT}`;
  return `${proto}://${safeHost}`;
}

export function rateLimitMiddleware(maxRequests: number, windowMs: number) {
  return async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    try {
      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      const rawTenant = req.query.tenantId ?? req.body?.tenantId ?? req.headers['x-tenant-id'];
      const tenantScope =
        Number.isInteger(Number(rawTenant)) && Number(rawTenant) > 0 ? `:t${Number(rawTenant)}` : '';
      const key = `${req.path}${tenantScope}:${ip}`;
      const bucket = await incrementRateBucket(key, windowMs);
      if (bucket.count > maxRequests) {
        res.status(429).json({
          error: 'Demasiados intentos en poco tiempo. Esperá unos segundos y volvé a intentar.',
        });
        return;
      }
    } catch {
      // Fail-open if cache backend is transiently unavailable
    }
    next();
  };
}

export async function requireStaffActor(
  req: express.Request,
  allowedRoles: StaffRole[],
): Promise<{ uid: string; email: string; role: StaffRole; tenantId: number }> {
  const token = readBearerToken(req);
  if (!token) {
    throw new HttpAuthError('Sesión no iniciada. Ingresá con tu correo y contraseña.', 401);
  }
  const session = verifyRestaurantSessionToken(token, 'staff');
  if (!session || (await isSessionTokenRevoked(session))) {
    throw new HttpAuthError('Tu sesión expiró o es inválida. Iniciá sesión nuevamente.', 401);
  }
  const tenantId = parseTenantId(req);
  const membership = await getUserMembershipForTenant(session.email, tenantId, allowedRoles);
  if (!membership) {
    throw new HttpAuthError('No tenés permisos activos para operar este restaurante.', 403);
  }
  return {
    uid: session.uid,
    email: session.email,
    role: membership.role as StaffRole,
    tenantId: membership.tenantId,
  };
}

export async function requireOwnerActor(
  req: express.Request,
): Promise<{ uid: string; email: string; displayName: string }> {
  const token = readBearerToken(req);
  if (!token) {
    throw new HttpAuthError('Acceso restringido. Iniciá sesión como Owner SaaS.', 401);
  }
  const session = verifyRestaurantSessionToken(token, 'owner');
  if (!session || (await isSessionTokenRevoked(session))) {
    throw new HttpAuthError('Tu sesión de Owner expiró o no tiene alcance global.', 401);
  }
  const active = await isGlobalOwnerActive(session.email);
  if (!active) {
    throw new HttpAuthError('La cuenta de Owner ya no se encuentra activa.', 401);
  }
  return {
    uid: session.uid,
    email: session.email,
    displayName: session.displayName,
  };
}

export interface TenantRlsMiddlewareDeps {
  getPool: typeof createPool;
  runWithTenantRls: typeof runWithTenantRls;
  getUserMembershipForTenant: typeof getUserMembershipForTenant;
  verifySessionToken: typeof verifyRestaurantSessionToken;
  isSessionTokenRevoked?: typeof isSessionTokenRevoked;
}

const TENANT_RLS_SKIP_EXACT = new Set([
  '/api/admin/ai/import-menu',
  '/api/admin/ai/insights',
  '/api/admin/ai/chat',
  '/api/admin/cash/test-afip',
  '/api/admin/cash/invoices',
  '/api/staff/print-escpos',
  '/api/admin/messaging/test',
]);

export function createTenantRlsMiddleware(
  deps: TenantRlsMiddlewareDeps,
): express.RequestHandler {
  return async (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ): Promise<void> => {
    const reqPath = (req.originalUrl || req.path || '').split('?')[0].replace(/\/+$/, '');
    // Skip holding an open DB transaction across slow external AI / AFIP / Printer / Messaging I/O calls
    // (those handlers enforce short scoped runWithTenantRls phases around their own DB reads/writes).
    if (
      TENANT_RLS_SKIP_EXACT.has(reqPath) ||
      /^\/api\/admin\/cash\/invoices\/\d+\/(?:credit-note|send-digital)$/.test(reqPath)
    ) {
      next();
      return;
    }
    try {
      const token = readBearerToken(req);
      const session = token ? deps.verifySessionToken(token, 'staff') : null;
      if (!session || (deps.isSessionTokenRevoked && (await deps.isSessionTokenRevoked(session)))) {
        next();
        return;
      }
      const rawTenant = req.query.tenantId ?? req.body?.tenantId ?? req.headers['x-tenant-id'];
      const tenantId = Number(rawTenant);
      if (!Number.isInteger(tenantId) || tenantId <= 0) {
        next();
        return;
      }
      const membership = await deps.getUserMembershipForTenant(session.email, tenantId, [
        'waiter',
        'kitchen',
        'restaurant_admin',
      ]);
      if (!membership) {
        next();
        return;
      }
      await deps.runWithTenantRls(
        deps.getPool(),
        membership.tenantId,
        () =>
          new Promise<void>((resolve) => {
            let settled = false;
            const done = () => {
              if (settled) return;
              settled = true;
              resolve();
            };
            res.once('finish', done);
            res.once('close', done);
            next();
          }),
        () => res.statusCode >= 400,
      );
    } catch (err) {
      if (!res.headersSent) {
        sendRouteError(res, err, 500, 'Error de aislamiento de sesión del local.');
      }
    }
  };
}

export const tenantRlsMiddleware: express.RequestHandler = createTenantRlsMiddleware({
  getPool: createPool,
  runWithTenantRls,
  getUserMembershipForTenant,
  verifySessionToken: verifyRestaurantSessionToken,
  isSessionTokenRevoked,
});

export function buildContentSecurityPolicy(isProd: boolean): string {
  const directives = [
    "default-src 'self'",
    isProd
      ? "script-src 'self' https://apis.google.com https://www.gstatic.com"
      : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://www.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    isProd
      ? "connect-src 'self' ws: wss: https://fonts.googleapis.com https://fonts.gstatic.com https://*.tile.openstreetmap.org https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://*.firebaseapp.com"
      : "connect-src 'self' ws: wss: http: https:",
    "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    isProd
      ? "frame-ancestors 'self'"
      : "frame-ancestors 'self' https://aistudio.google.com https://*.google.com",
  ];
  return `${directives.join('; ')};`;
}

export function securityAndCorsMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
): void {
  const isProd = process.env.NODE_ENV === 'production';
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('Content-Security-Policy', buildContentSecurityPolicy(isProd));
  res.setHeader('Vary', 'Origin');
  if (isProd) {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  const reqPath = req.path || '';
  const forwardedHost =
    (typeof req.headers['x-forwarded-host'] === 'string' && req.headers['x-forwarded-host']) ||
    req.headers.host;
  if (originHeader && !reqPath.startsWith('/api/webhooks/')) {
    if (!isTrustedCorsOrWsOrigin(originHeader, forwardedHost)) {
      if (req.method === 'OPTIONS' || reqPath.startsWith('/api/')) {
        res.status(403).json({ error: 'Origen no autorizado por política CORS.' });
        return;
      }
    } else {
      res.setHeader('Access-Control-Allow-Origin', originHeader);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, x-tenant-id, x-restia-secret, x-webhook-secret, x-signature, x-request-id',
      );
      res.setHeader('Access-Control-Max-Age', '86400');
    }
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
}

export interface HttpGuardsFactoryDeps {
  getUserMembershipForTenant: typeof getUserMembershipForTenant;
  isGlobalOwnerActive: typeof isGlobalOwnerActive;
  verifySessionToken: typeof verifyRestaurantSessionToken;
  isSessionTokenRevoked?: typeof isSessionTokenRevoked;
  incrementRateBucket: typeof incrementRateBucket;
}

export function createHttpGuards(deps: HttpGuardsFactoryDeps): HttpGuardsPort {
  return {
    async requireStaffActor(
      req: express.Request,
      allowedRoles: StaffRole[],
    ): Promise<StaffActorContext> {
      const token = readBearerToken(req);
      if (!token) {
        throw new HttpAuthError('Sesión no iniciada. Ingresá con tu correo y contraseña.', 401);
      }
      const session = deps.verifySessionToken(token, 'staff');
      if (!session || (deps.isSessionTokenRevoked && (await deps.isSessionTokenRevoked(session)))) {
        throw new HttpAuthError('Tu sesión expiró o es inválida. Iniciá sesión nuevamente.', 401);
      }
      const tenantId = parseTenantId(req);
      const membership = await deps.getUserMembershipForTenant(
        session.email,
        tenantId,
        allowedRoles,
      );
      if (!membership) {
        throw new HttpAuthError('No tenés permisos activos para operar este restaurante.', 403);
      }
      return {
        uid: session.uid,
        email: session.email,
        role: membership.role as StaffRole,
        tenantId: membership.tenantId,
      };
    },
    async requireOwnerActor(req: express.Request): Promise<OwnerActorContext> {
      const token = readBearerToken(req);
      if (!token) {
        throw new HttpAuthError('Acceso restringido. Iniciá sesión como Owner SaaS.', 401);
      }
      const session = deps.verifySessionToken(token, 'owner');
      if (!session || (deps.isSessionTokenRevoked && (await deps.isSessionTokenRevoked(session)))) {
        throw new HttpAuthError('Tu sesión de Owner expiró o no tiene alcance global.', 401);
      }
      const active = await deps.isGlobalOwnerActive(session.email);
      if (!active) {
        throw new HttpAuthError('La cuenta de Owner ya no se encuentra activa.', 401);
      }
      return {
        uid: session.uid,
        email: session.email,
        displayName: session.displayName,
      };
    },
    rateLimitMiddleware(maxRequests: number, windowMs: number) {
      return async (req: express.Request, res: express.Response, next: express.NextFunction) => {
        try {
          const ip = req.ip || req.socket.remoteAddress || 'unknown';
          const rawTenant = req.query.tenantId ?? req.body?.tenantId ?? req.headers['x-tenant-id'];
          const tenantScope =
            Number.isInteger(Number(rawTenant)) && Number(rawTenant) > 0
              ? `:t${Number(rawTenant)}`
              : '';
          const key = `${req.path}${tenantScope}:${ip}`;
          const bucket = await deps.incrementRateBucket(key, windowMs);
          if (bucket.count > maxRequests) {
            res.status(429).json({
              error: 'Demasiados intentos en poco tiempo. Esperá unos segundos y volvé a intentar.',
            });
            return;
          }
        } catch {
          // Fail-open if cache backend is transiently unavailable
        }
        next();
      };
    },
    readBearerToken,
    isSafeCookieMutationRequest,
    resolveSafePublicBaseUrl,
    sendRouteError,
  };
}

export const defaultHttpGuards: HttpGuardsPort = createHttpGuards({
  getUserMembershipForTenant,
  isGlobalOwnerActive,
  verifySessionToken: verifyRestaurantSessionToken,
  isSessionTokenRevoked,
  incrementRateBucket,
});

