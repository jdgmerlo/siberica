import express from 'express';
import { defaultServerContainer } from '../container.ts';
import type { AuthRouterDeps } from '../ports/index.ts';

export function createAuthRouter(
  deps: AuthRouterDeps = defaultServerContainer.authRouterDeps,
): express.Router {
  const { authRepo, session: sessionPort, http } = deps;
  const router = express.Router();

  router.post('/api/auth/login', http.rateLimitMiddleware(30, 60_000), async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const email = String(req.body?.email || '');
      const password = String(req.body?.password || '');
      const result = await authRepo.authenticateRestaurantUser(email, password);
      const token = sessionPort.signSessionToken(result.user, 'staff');
      sessionPort.setSessionCookie(req, res, sessionPort.staffCookieName, token);
      res.json({ token, user: result.user, memberships: result.memberships });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Correo o contraseña inválidos.',
      });
    }
  });

  router.get('/api/auth/me', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cookieToken = sessionPort.readCookieValue(req.headers.cookie, sessionPort.staffCookieName);
    const token = http.readBearerToken(req) || cookieToken;
    const session = token ? sessionPort.verifySessionToken(token, 'staff') : null;
    const isRevoked =
      session && session.jti && typeof session.iat === 'number' && sessionPort.isSessionTokenRevoked
        ? await sessionPort.isSessionTokenRevoked({
            email: session.email,
            scope: 'staff',
            jti: session.jti,
            iat: session.iat,
          })
        : false;
    if (!session || isRevoked) {
      if (cookieToken) {
        sessionPort.clearSessionCookie(req, res, sessionPort.staffCookieName);
      }
      res.status(401).json({ error: 'Sesión inválida.' });
      return;
    }
    const isActive = await authRepo.isUserActiveByEmail(session.email);
    if (!isActive) {
      if (cookieToken) {
        sessionPort.clearSessionCookie(req, res, sessionPort.staffCookieName);
      }
      res.status(401).json({ error: 'Usuario deshabilitado.' });
      return;
    }
    const userSummary = {
      uid: session.uid,
      email: session.email,
      displayName: session.displayName,
    };
    const userMemberships = await authRepo.getUserMembershipsByEmail(session.email);
    const freshToken = sessionPort.signSessionToken(userSummary, 'staff');
    sessionPort.setSessionCookie(req, res, sessionPort.staffCookieName, freshToken);
    res.json({
      token: freshToken,
      user: userSummary,
      memberships: userMemberships.filter((m) => m.tenantStatus === 'active'),
    });
  });

  router.post('/api/auth/logout', async (req, res) => {
    const bearerToken = http.readBearerToken(req);
    const cookieToken = sessionPort.readCookieValue(req.headers.cookie, sessionPort.staffCookieName);
    if (!bearerToken && !http.isSafeCookieMutationRequest(req)) {
      res.status(403).json({ error: 'Solicitud de cierre de sesión no autorizada.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    if (bearerToken) {
      await sessionPort.revokeSessionToken?.(bearerToken, 'staff');
    }
    if (cookieToken && cookieToken !== bearerToken) {
      await sessionPort.revokeSessionToken?.(cookieToken, 'staff');
    }
    sessionPort.clearSessionCookie(req, res, sessionPort.staffCookieName);
    res.json({ ok: true });
  });

  router.post('/api/auth/change-password', http.rateLimitMiddleware(20, 60_000), async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const token = http.readBearerToken(req);
      const session = token ? sessionPort.verifySessionToken(token, 'staff') : null;
      const isRevoked =
        session && session.jti && typeof session.iat === 'number' && sessionPort.isSessionTokenRevoked
          ? await sessionPort.isSessionTokenRevoked({
              email: session.email,
              scope: 'staff',
              jti: session.jti,
              iat: session.iat,
            })
          : false;
      if (!session || isRevoked) {
        res.status(401).json({ error: 'Sesión no iniciada o expirada.' });
        return;
      }
      const isActive = await authRepo.isUserActiveByEmail(session.email);
      if (!isActive) {
        res.status(401).json({ error: 'Usuario deshabilitado.' });
        return;
      }
      const result = await authRepo.changeUserPasswordByEmail(
        session.email,
        String(req.body?.currentPassword || ''),
        String(req.body?.newPassword || ''),
        'staff',
      );
      if (token) {
        await sessionPort.revokeSessionToken?.(token, 'staff');
      }
      const freshToken = sessionPort.signSessionToken(
        {
          uid: session.uid,
          email: session.email,
          displayName: session.displayName,
        },
        'staff',
      );
      sessionPort.setSessionCookie(req, res, sessionPort.staffCookieName, freshToken);
      res.json({ ...result, token: freshToken });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo cambiar la contraseña.',
      });
    }
  });

  router.post('/api/auth/forgot-password', http.rateLimitMiddleware(5, 60_000), async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const result = await authRepo.requestPublicPasswordResetCode(String(req.body?.email || ''));
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo procesar la solicitud.',
      });
    }
  });

  router.post('/api/auth/reset-password', http.rateLimitMiddleware(12, 60_000), async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const result = await authRepo.redeemPasswordResetCode(
        String(req.body?.email || ''),
        String(req.body?.code || ''),
        String(req.body?.newPassword || ''),
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo restablecer la contraseña.',
      });
    }
  });

  return router;
}
