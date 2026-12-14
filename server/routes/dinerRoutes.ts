import express from 'express';
import {
  DINER_SESSION_COOKIE,
  DINER_SESSION_TTL_SECONDS,
} from '../authSession.ts';
import { defaultServerContainer } from '../container.ts';
import type { DinerRouterDeps } from '../ports/index.ts';
import type { DinerUserProfile } from '../../src/types.ts';

export function createDinerRouter(
  deps: DinerRouterDeps = defaultServerContainer.dinerRouterDeps,
): express.Router {
  const { dinerAccounts, verifyGoogleIdToken, session: sessionPort, http } = deps;
  const router = express.Router();
  const dinerCookieName = sessionPort.dinerCookieName || DINER_SESSION_COOKIE;

  async function resolveAuthenticatedDiner(
    req: express.Request,
    res: express.Response,
    opts?: { requireCsrfOnCookie?: boolean },
  ): Promise<{ user: DinerUserProfile; usedCookie: boolean } | null> {
    const bearerToken = http.readBearerToken(req);
    const cookieToken = sessionPort.readCookieValue(req.headers.cookie, dinerCookieName);
    const token = bearerToken || cookieToken;
    const usedCookie = !bearerToken && Boolean(cookieToken);

    if (!token) {
      res.status(401).json({ error: 'Iniciá sesión para continuar.' });
      return null;
    }

    if (usedCookie && opts?.requireCsrfOnCookie && !http.isSafeCookieMutationRequest(req)) {
      res.status(403).json({ error: 'Solicitud no autorizada desde origen externo.' });
      return null;
    }

    const session = sessionPort.verifySessionToken(token, 'diner');
    const isRevoked =
      session && session.jti && typeof session.iat === 'number' && sessionPort.isSessionTokenRevoked
        ? await sessionPort.isSessionTokenRevoked({
            email: session.email,
            scope: 'diner',
            jti: session.jti,
            iat: session.iat,
          })
        : false;

    if (!session || isRevoked) {
      if (cookieToken) {
        sessionPort.clearSessionCookie(req, res, dinerCookieName);
      }
      res.status(401).json({ error: 'Tu sesión expiró. Iniciá sesión nuevamente.' });
      return null;
    }

    const user = await dinerAccounts.getDinerUserProfileByUid(session.uid);
    if (!user) {
      if (cookieToken) {
        sessionPort.clearSessionCookie(req, res, dinerCookieName);
      }
      res.status(401).json({ error: 'Cuenta de usuario no disponible.' });
      return null;
    }

    return { user, usedCookie };
  }

  function issuePersistentDinerCookie(
    req: express.Request,
    res: express.Response,
    user: DinerUserProfile,
  ): string {
    const token = sessionPort.signSessionToken(
      {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
      },
      'diner',
    );
    res.setHeader('Cache-Control', 'no-store');
    sessionPort.setSessionCookie(req, res, dinerCookieName, token, DINER_SESSION_TTL_SECONDS);
    return token;
  }

  // --- REGISTER (EMAIL + PASSWORD) ---
  router.post(
    '/api/diner/auth/register',
    http.rateLimitMiddleware(15, 60_000),
    async (req, res) => {
      try {
        res.setHeader('Cache-Control', 'no-store');
        const user = await dinerAccounts.registerDinerAccount({
          displayName: String(req.body?.displayName || ''),
          email: String(req.body?.email || ''),
          password: String(req.body?.password || ''),
        });
        issuePersistentDinerCookie(req, res, user);
        const savedItems = await dinerAccounts.listDinerSavedItems(user.id);
        res.status(201).json({ user, savedItems });
      } catch (err) {
        http.sendRouteError(res, err, 400, 'No se pudo crear tu cuenta.');
      }
    },
  );

  // --- LOGIN (EMAIL + PASSWORD) ---
  router.post(
    '/api/diner/auth/login',
    http.rateLimitMiddleware(25, 60_000),
    async (req, res) => {
      try {
        res.setHeader('Cache-Control', 'no-store');
        const user = await dinerAccounts.authenticateDinerLocal(
          String(req.body?.email || ''),
          String(req.body?.password || ''),
        );
        issuePersistentDinerCookie(req, res, user);
        const savedItems = await dinerAccounts.listDinerSavedItems(user.id);
        res.json({ user, savedItems });
      } catch (err) {
        res.status(401).json({
          error: err instanceof Error ? err.message : 'Correo o contraseña inválidos.',
        });
      }
    },
  );

  // --- PUBLIC GOOGLE SIGN-IN CONFIG (NON-SECRET CLIENT FIREBASE WEB IDENTIFIERS) ---
  router.get('/api/diner/auth/google-config', (_req, res) => {
    const cfg = deps.getPublicGoogleConfig?.();
    if (!cfg || !cfg.enabled) {
      res.json({ enabled: false });
      return;
    }
    res.json({
      enabled: true,
      apiKey: cfg.apiKey,
      authDomain: cfg.authDomain,
      projectId: cfg.projectId,
      appId: cfg.appId,
    });
  });

  // --- LOGIN WITH GOOGLE (VERIFIES FIREBASE GOOGLE ID TOKEN SERVER-SIDE) ---
  router.post(
    '/api/diner/auth/google',
    http.rateLimitMiddleware(25, 60_000),
    async (req, res) => {
      try {
        res.setHeader('Cache-Control', 'no-store');
        const idToken = String(req.body?.idToken || '').trim();
        if (!idToken) {
          res.status(400).json({ error: 'Falta el token de verificación de Google.' });
          return;
        }
        const verified = await verifyGoogleIdToken(idToken);
        const user = await dinerAccounts.authenticateDinerWithGoogle(verified);
        issuePersistentDinerCookie(req, res, user);
        const savedItems = await dinerAccounts.listDinerSavedItems(user.id);
        res.json({ user, savedItems });
      } catch (err) {
        res.status(401).json({
          error:
            err instanceof Error
              ? err.message
              : 'No se pudo verificar el ingreso con Google.',
        });
      }
    },
  );

  // --- HYDRATE PERSISTENT SESSION (SLIDING 180-DAY COOKIE REFRESH) ---
  router.get('/api/diner/auth/me', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const resolved = await resolveAuthenticatedDiner(req, res);
    if (!resolved) return;
    issuePersistentDinerCookie(req, res, resolved.user);
    const savedItems = await dinerAccounts.listDinerSavedItems(resolved.user.id);
    res.json({ user: resolved.user, savedItems });
  });

  // --- EXPLICIT LOGOUT (ONLY WAY SESSION TERMINATES EARLY) ---
  router.post('/api/diner/auth/logout', async (req, res) => {
    const bearerToken = http.readBearerToken(req);
    const cookieToken = sessionPort.readCookieValue(req.headers.cookie, dinerCookieName);
    if (!bearerToken && !http.isSafeCookieMutationRequest(req)) {
      res.status(403).json({ error: 'Solicitud de cierre de sesión no autorizada.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    if (bearerToken) {
      await sessionPort.revokeSessionToken?.(bearerToken, 'diner');
    }
    if (cookieToken && cookieToken !== bearerToken) {
      await sessionPort.revokeSessionToken?.(cookieToken, 'diner');
    }
    sessionPort.clearSessionCookie(req, res, dinerCookieName);
    res.json({ ok: true });
  });

  // --- SAVED RESTAURANTS & DISHES (PERSONAL COLLECTION + RECOMMENDATIONS) ---
  router.get('/api/diner/saved', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const resolved = await resolveAuthenticatedDiner(req, res);
    if (!resolved) return;
    try {
      const items = await dinerAccounts.listDinerSavedItems(resolved.user.id);
      res.json({ items });
    } catch (err) {
      http.sendRouteError(res, err, 500, 'No se pudieron cargar tus guardados.');
    }
  });

  router.post(
    '/api/diner/saved',
    http.rateLimitMiddleware(40, 60_000),
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const resolved = await resolveAuthenticatedDiner(req, res, { requireCsrfOnCookie: true });
      if (!resolved) return;
      try {
        const item = await dinerAccounts.saveDinerItem(resolved.user.id, {
          branchId: Number(req.body?.branchId),
          productId:
            req.body?.productId !== undefined && req.body?.productId !== null
              ? Number(req.body.productId)
              : null,
          note: typeof req.body?.note === 'string' ? req.body.note : undefined,
        });
        res.status(201).json({ item });
      } catch (err) {
        http.sendRouteError(res, err, 400, 'No se pudo guardar este favorito.');
      }
    },
  );

  router.patch(
    '/api/diner/saved/:id',
    http.rateLimitMiddleware(40, 60_000),
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const resolved = await resolveAuthenticatedDiner(req, res, { requireCsrfOnCookie: true });
      if (!resolved) return;
      try {
        const item = await dinerAccounts.updateDinerSavedItemNote(
          resolved.user.id,
          Number(req.params.id),
          String(req.body?.note ?? ''),
        );
        res.json({ item });
      } catch (err) {
        http.sendRouteError(res, err, 404, 'No se pudo actualizar la recomendación.');
      }
    },
  );

  router.delete(
    '/api/diner/saved/:id',
    http.rateLimitMiddleware(40, 60_000),
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const resolved = await resolveAuthenticatedDiner(req, res, { requireCsrfOnCookie: true });
      if (!resolved) return;
      try {
        const result = await dinerAccounts.deleteDinerSavedItem(
          resolved.user.id,
          Number(req.params.id),
        );
        res.json(result);
      } catch (err) {
        http.sendRouteError(res, err, 404, 'No se pudo quitar de tus guardados.');
      }
    },
  );

  // --- RESOLVE SCANNED QR MENU OF A SIBERICA-ASSOCIATED RESTAURANT ---
  router.post(
    '/api/diner/qr/resolve',
    http.rateLimitMiddleware(40, 60_000),
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const resolved = await resolveAuthenticatedDiner(req, res, { requireCsrfOnCookie: true });
      if (!resolved) return;
      try {
        const qrInput = String(req.body?.qrInput || '');
        const match = await dinerAccounts.resolveSibericaQrToken(qrInput);
        res.json(match);
      } catch (err) {
        http.sendRouteError(
          res,
          err,
          404,
          'Este código QR no corresponde a un menú de restaurante asociado a SIBERICA.',
        );
      }
    },
  );

  // --- AUTHENTICATED SIBERICA GO DISCOVERY FEED, VENUE DETAIL & QUICK BOOKING ---
  router.get(
    '/api/diner/go/venues',
    http.rateLimitMiddleware(90, 60_000),
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const resolved = await resolveAuthenticatedDiner(req, res);
      if (!resolved) return;
      if (!deps.discovery) {
        res.status(503).json({ error: 'Servicio SIBERICA Go no disponible.' });
        return;
      }
      try {
        const latRaw = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
        const lngRaw = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
        const radiusRaw = req.query.radiusKm !== undefined ? Number(req.query.radiusKm) : undefined;
        const geoOnly = req.query.geoOnly === '1' || req.query.geoOnly === 'true';
        const onlyOffers = req.query.onlyOffers === '1' || req.query.onlyOffers === 'true';
        const onlyAvailableTables =
          req.query.onlyAvailableTables === '1' || req.query.onlyAvailableTables === 'true';
        const q = typeof req.query.q === 'string' ? req.query.q : undefined;
        const cuisine = typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined;

        const venues = await deps.discovery.listPublicDiscoveryVenues({
          lat: Number.isFinite(latRaw) ? latRaw : undefined,
          lng: Number.isFinite(lngRaw) ? lngRaw : undefined,
          radiusKm: Number.isFinite(radiusRaw) ? radiusRaw : undefined,
          geoOnly,
          onlyOffers,
          onlyAvailableTables,
          q,
          cuisine,
        });

        res.json({
          venues,
          totalCount: venues.length,
        });
      } catch (err) {
        http.sendRouteError(res, err, 500, 'No se pudo cargar los restaurantes abiertos.');
      }
    },
  );

  router.get(
    '/api/diner/go/venues/:slug',
    http.rateLimitMiddleware(90, 60_000),
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const resolved = await resolveAuthenticatedDiner(req, res);
      if (!resolved) return;
      if (!deps.discovery) {
        res.status(503).json({ error: 'Servicio SIBERICA Go no disponible.' });
        return;
      }
      try {
        const branchIdRaw =
          req.query.branchId !== undefined ? Number(req.query.branchId) : undefined;
        const detail = await deps.discovery.getPublicDiscoveryVenueDetail(
          String(req.params.slug || ''),
          Number.isInteger(branchIdRaw) && branchIdRaw! > 0 ? branchIdRaw : undefined,
        );
        res.json(detail);
      } catch (err) {
        http.sendRouteError(res, err, 404, 'Restaurante no encontrado.');
      }
    },
  );

  router.post(
    '/api/diner/go/venues/:slug/quick-book',
    http.rateLimitMiddleware(20, 60_000),
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const resolved = await resolveAuthenticatedDiner(req, res, { requireCsrfOnCookie: true });
      if (!resolved) return;
      if (!deps.discovery) {
        res.status(503).json({ error: 'Servicio SIBERICA Go no disponible.' });
        return;
      }
      try {
        const customerNameRaw = String(req.body?.customerName || '').trim();
        const result = await deps.discovery.createPublicReservation(String(req.params.slug || ''), {
          branchId: req.body?.branchId ? Number(req.body.branchId) : undefined,
          customerName: customerNameRaw || resolved.user.displayName,
          customerPhone: String(req.body?.customerPhone || ''),
          partySize: Number(req.body?.partySize || 2),
          reservedFor: String(req.body?.reservedFor || ''),
          notes: typeof req.body?.notes === 'string' ? req.body.notes : '',
        });
        deps.realtime?.broadcastToRoom(
          `tenant:${result.reservation.tenantId}`,
          'reservation:updated',
          result.reservation,
        );
        if (result.table) {
          deps.realtime?.broadcastToRoom(
            `tenant:${result.reservation.tenantId}`,
            'table:status_changed',
            result.table,
          );
        }
        res.status(201).json(result);
      } catch (err) {
        http.sendRouteError(res, err, 400, 'No se pudo confirmar la reserva.');
      }
    },
  );

  // --- PUBLIC FRIEND RECOMMENDATION PREVIEW (?rec=<shareCode>) ---
  router.get(
    '/api/public/recommendations/:shareCode',
    http.rateLimitMiddleware(60, 60_000),
    async (req, res) => {
      try {
        const rec = await dinerAccounts.getPublicRecommendationByShareCode(
          String(req.params.shareCode || ''),
        );
        res.json(rec);
      } catch (err) {
        http.sendRouteError(res, err, 404, 'Recomendación no encontrada.');
      }
    },
  );

  return router;
}
