import type express from 'express';
import type { OwnerRouterDeps } from '../../ports/index.ts';

export function registerOwnerAuthRoutes(router: express.Router, deps: OwnerRouterDeps): void {
  const { auth, session: sessionPort, http } = deps;

  router.get('/api/owner/auth/status', async (_req, res) => {
    try {
      const status = await auth.getOwnerAuthStatus();
      res.json(status);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Error verificando estado de Owner.',
      });
    }
  });

  router.post('/api/owner/auth/setup', http.rateLimitMiddleware(15, 60_000), async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const email = String(req.body?.email || '');
      const password = String(req.body?.password || '');
      const displayName =
        typeof req.body?.displayName === 'string' ? req.body.displayName : undefined;
      const user = await auth.setupInitialGlobalOwner(email, password, displayName);
      const token = sessionPort.signSessionToken(user, 'owner');
      if (req.body?.ephemeral !== true) {
        sessionPort.setSessionCookie(req, res, sessionPort.ownerCookieName, token);
      }
      res.status(201).json({ token, user });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo configurar la cuenta Owner.',
      });
    }
  });

  router.post('/api/owner/auth/login', http.rateLimitMiddleware(30, 60_000), async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const email = String(req.body?.email || '');
      const password = String(req.body?.password || '');
      const user = await auth.authenticateGlobalOwner(email, password);
      const token = sessionPort.signSessionToken(user, 'owner');
      if (req.body?.ephemeral !== true) {
        sessionPort.setSessionCookie(req, res, sessionPort.ownerCookieName, token);
      }
      res.json({ token, user });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Credenciales de Owner inválidas.',
      });
    }
  });

  router.get('/api/owner/auth/me', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cookieToken = sessionPort.readCookieValue(req.headers.cookie, sessionPort.ownerCookieName);
    const token = http.readBearerToken(req) || cookieToken;
    const session = token ? sessionPort.verifySessionToken(token, 'owner') : null;
    const isRevoked =
      session && session.jti && typeof session.iat === 'number' && sessionPort.isSessionTokenRevoked
        ? await sessionPort.isSessionTokenRevoked({
            email: session.email,
            scope: 'owner',
            jti: session.jti,
            iat: session.iat,
          })
        : false;
    if (!session || isRevoked) {
      if (cookieToken) {
        sessionPort.clearSessionCookie(req, res, sessionPort.ownerCookieName);
      }
      res.status(401).json({ error: 'Sesión de Owner inválida o expirada.' });
      return;
    }
    const active = await auth.isGlobalOwnerActive(session.email);
    if (!active) {
      if (cookieToken) {
        sessionPort.clearSessionCookie(req, res, sessionPort.ownerCookieName);
      }
      res.status(401).json({ error: 'La cuenta de Owner ya no se encuentra activa.' });
      return;
    }
    const userSummary = {
      uid: session.uid,
      email: session.email,
      displayName: session.displayName,
    };
    const freshToken = sessionPort.signSessionToken(userSummary, 'owner');
    sessionPort.setSessionCookie(req, res, sessionPort.ownerCookieName, freshToken);
    res.json({
      token: freshToken,
      user: userSummary,
    });
  });

  router.post('/api/owner/auth/logout', async (req, res) => {
    const bearerToken = http.readBearerToken(req);
    const cookieToken = sessionPort.readCookieValue(req.headers.cookie, sessionPort.ownerCookieName);
    if (!bearerToken && !http.isSafeCookieMutationRequest(req)) {
      res.status(403).json({ error: 'Solicitud de cierre de sesión no autorizada.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    if (bearerToken) {
      await sessionPort.revokeSessionToken?.(bearerToken, 'owner');
    }
    if (cookieToken && cookieToken !== bearerToken) {
      await sessionPort.revokeSessionToken?.(cookieToken, 'owner');
    }
    sessionPort.clearSessionCookie(req, res, sessionPort.ownerCookieName);
    res.json({ ok: true });
  });

  router.post(
    '/api/owner/auth/change-password',
    http.rateLimitMiddleware(15, 60_000),
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      let ownerActor;
      try {
        ownerActor = await http.requireOwnerActor(req);
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Acceso denegado.' });
        return;
      }
      try {
        const result = await auth.changeUserPasswordByEmail(
          ownerActor.email,
          String(req.body?.currentPassword || ''),
          String(req.body?.newPassword || ''),
          'owner',
        );
        const token = http.readBearerToken(req);
        if (token) {
          await sessionPort.revokeSessionToken?.(token, 'owner');
        }
        const freshToken = sessionPort.signSessionToken(ownerActor, 'owner');
        sessionPort.setSessionCookie(req, res, sessionPort.ownerCookieName, freshToken);
        res.json({ ...result, token: freshToken });
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error ? err.message : 'No se pudo cambiar la contraseña de Owner.',
        });
      }
    },
  );
}
