import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import 'dotenv/config';
import express from 'express';
import { eq, inArray, or } from 'drizzle-orm';
import { WebSocket } from 'ws';
import {
  OWNER_SESSION_COOKIE,
  STAFF_SESSION_COOKIE,
  signRestaurantSessionToken,
  verifyRestaurantSessionToken,
} from '../server/authSession.ts';
import { defaultServerContainer } from '../server/container.ts';
import { decryptSecret, encryptSecret } from '../server/cryptoSecrets.ts';
import { securityAndCorsMiddleware, tenantRlsMiddleware } from '../server/httpContext.ts';
import { clearLocalCacheForTests } from '../server/redisCache.ts';
import { createAuthRouter } from '../server/routes/authRoutes.ts';
import { createOwnerRouter } from '../server/routes/ownerRoutes.ts';
import { createStaffRouter } from '../server/routes/staffRoutes.ts';
import { attachWebSocketServer } from '../server/wsHub.ts';
import { createPool, db } from '../src/db/index.ts';
import { runWithGlobalRls } from '../src/db/rls.ts';
import { auditLogs, tenants, users } from '../src/db/schema.ts';
import {
  authenticateGlobalOwner,
  authenticateRestaurantUser,
  createOrUpdateTenantUserPassword,
  createStaffPasswordResetCode,
  createTenantWithDefaults,
  redeemPasswordResetCode,
  setMembershipStatus,
  setupInitialGlobalOwner,
} from '../src/db/repository.ts';

const RUN_ID = crypto.randomUUID().slice(0, 6);
const OWNER_BOOTSTRAP_EMAIL = `sec4-owner-${RUN_ID}@restia.test`;
const ADMIN_EMAIL = `sec4-admin-${RUN_ID}@restia.test`;
const WAITER_EMAIL = `sec4-waiter-${RUN_ID}@restia.test`;
const INITIAL_PASS = 'Sec4Pass_123!';
const NEW_PASS = 'Sec4NewPass_456!';

let tenantId = 0;
let waiterMembershipId = 0;
let createdLocalOwner = false;
let baseUrl = '';
let wsUrl = '';
let httpServer: http.Server | null = null;

async function subscribeStaffWs(params: {
  scope: 'tenant' | 'owner';
  token: string;
  tenantId?: number;
}): Promise<{ event: string }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => {
      try {
        ws.terminate();
      } catch {
        // Ignore
      }
      reject(new Error('WS timeout waiting for auth response'));
    }, 3000);

    ws.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    ws.once('open', () => {
      ws.send(
        JSON.stringify({
          type: 'subscribe_staff',
          scope: params.scope,
          tenantId: params.tenantId,
          token: params.token,
        }),
      );
    });

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as { event: string };
      if (msg.event === 'ws:ready' || msg.event === 'ws:unauthorized') {
        clearTimeout(timer);
        ws.close();
        resolve(msg);
      }
    });
  });
}

describe('Bloque 4 Security Tests: Fail-Closed Secrets & Session Revocation', () => {
  before(async () => {
    const container = defaultServerContainer;
    const ownerRes = await createTenantWithDefaults(
      { uid: `sec4-seed-${RUN_ID}`, email: `sec4-seed-${RUN_ID}@restia.test` },
      {
        name: `Sec4 Bistro ${RUN_ID}`,
        city: 'Córdoba',
        plan: 'Pro',
        adminEmail: ADMIN_EMAIL,
        adminPassword: INITIAL_PASS,
      },
    );
    tenantId = ownerRes.tenant.id;

    const waiterMem = await createOrUpdateTenantUserPassword(
      { uid: `sec4-adm-${RUN_ID}`, email: ADMIN_EMAIL, role: 'restaurant_admin' },
      {
        tenantId,
        email: WAITER_EMAIL,
        displayName: 'Waiter Sec4',
        password: INITIAL_PASS,
        role: 'waiter',
      },
    );
    waiterMembershipId = waiterMem.id;

    const app = express();
    app.use(express.json());
    app.use(securityAndCorsMiddleware);
    app.use(createAuthRouter(container.authRouterDeps));
    app.use(['/api/staff', '/api/admin'], tenantRlsMiddleware);
    app.use(createStaffRouter(container.staffRouterDeps));
    app.use(createOwnerRouter(container.ownerRouterDeps));

    httpServer = http.createServer(app);
    attachWebSocketServer(httpServer, container.wsHubAuth);
    await new Promise<void>((resolve) => httpServer!.listen(0, '127.0.0.1', resolve));
    const addr = httpServer.address();
    assert.ok(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;
    wsUrl = `ws://127.0.0.1:${addr.port}/ws`;
  });

  after(async () => {
    if (httpServer) {
      await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
    }
    const pool = createPool();
    await runWithGlobalRls(pool, async () => {
      await db
        .delete(auditLogs)
        .where(
          or(
            eq(auditLogs.actorEmail, ADMIN_EMAIL),
            eq(auditLogs.actorEmail, WAITER_EMAIL),
            eq(auditLogs.actorEmail, OWNER_BOOTSTRAP_EMAIL),
          ),
        );
      if (tenantId > 0) {
        await db.delete(tenants).where(eq(tenants.id, tenantId));
      }
      const emailsToDelete = [ADMIN_EMAIL, WAITER_EMAIL];
      if (createdLocalOwner) {
        emailsToDelete.push(OWNER_BOOTSTRAP_EMAIL);
      }
      await db.delete(users).where(inArray(users.email, emailsToDelete));
    });
  });

  test('4.1 ENCRYPTION_KEY y SESSION_SECRET fallan cerrado (fail-closed) en NODE_ENV=production si faltan o son débiles', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevEnc = process.env.ENCRYPTION_KEY;
    const prevSess = process.env.SESSION_SECRET;

    try {
      process.env.NODE_ENV = 'production';
      delete process.env.ENCRYPTION_KEY;
      process.env.SESSION_SECRET = 'ValidProductionSessionSecret_2026!';

      // Must NEVER fall back to SESSION_SECRET or process.cwd() in production
      assert.throws(
        () => encryptSecret('secret-fiscal-key'),
        /ENCRYPTION_KEY/i,
        'encryptSecret debe fallar cerrado en producción sin ENCRYPTION_KEY explícita',
      );
      assert.throws(
        () => decryptSecret('enc:v1:AAAA:BBBB:CCCC'),
        /ENCRYPTION_KEY|descifrar/i,
        'decryptSecret debe fallar cerrado en producción sin ENCRYPTION_KEY explícita',
      );

      // Too-short ENCRYPTION_KEY must also fail
      process.env.ENCRYPTION_KEY = 'short123';
      assert.throws(() => encryptSecret('secret-fiscal-key'), /ENCRYPTION_KEY/i);

      // Strong ENCRYPTION_KEY works cleanly in production
      process.env.ENCRYPTION_KEY = 'ValidProductionEncryptionKey_2026!';
      const cipher = encryptSecret('secret-fiscal-key');
      assert.equal(decryptSecret(cipher), 'secret-fiscal-key');

      // SESSION_SECRET missing or short in production must fail closed
      delete process.env.SESSION_SECRET;
      assert.throws(
        () =>
          signRestaurantSessionToken(
            { uid: 'u-prod', email: 'prod@restia.test', displayName: 'Prod' },
            'staff',
          ),
        /SESSION_SECRET/i,
        'signRestaurantSessionToken debe fallar cerrado en producción sin SESSION_SECRET',
      );

      process.env.SESSION_SECRET = 'short-secret';
      assert.throws(
        () =>
          signRestaurantSessionToken(
            { uid: 'u-prod', email: 'prod@restia.test', displayName: 'Prod' },
            'staff',
          ),
        /SESSION_SECRET/i,
        'signRestaurantSessionToken debe rechazar SESSION_SECRET menor a 16 caracteres',
      );

      process.env.SESSION_SECRET = 'ValidProductionSessionSecret_2026!';
      const prodToken = signRestaurantSessionToken(
        { uid: 'u-prod', email: 'prod@restia.test', displayName: 'Prod' },
        'staff',
      );
      const verified = verifyRestaurantSessionToken(prodToken, 'staff');
      assert.ok(verified);
      assert.ok((verified as unknown as { jti?: string }).jti, 'El token debe incluir jti único');
      assert.ok(
        typeof (verified as unknown as { iat?: number }).iat === 'number',
        'El token debe incluir iat numérico',
      );
    } finally {
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
      if (prevEnc === undefined) delete process.env.ENCRYPTION_KEY;
      else process.env.ENCRYPTION_KEY = prevEnc;
      if (prevSess === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = prevSess;
    }
  });

  test('4.2 POST /api/auth/logout y POST /api/owner/auth/logout revocan tokens en HTTP (/me, workspace, overview) y WebSocket', async () => {
    // 1. Staff login -> token works -> logout -> token fails everywhere
    const staffLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: INITIAL_PASS }),
    });
    assert.equal(staffLoginRes.status, 200);
    const staffBody = (await staffLoginRes.json()) as { token: string };
    const staffToken = staffBody.token;

    const wsBeforeLogout = await subscribeStaffWs({
      scope: 'tenant',
      tenantId,
      token: staffToken,
    });
    assert.equal(wsBeforeLogout.event, 'ws:ready');

    const logoutStaffRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${staffToken}`,
        Cookie: `${STAFF_SESSION_COOKIE}=${encodeURIComponent(staffToken)}`,
      },
    });
    assert.equal(logoutStaffRes.status, 200);

    // Token reuse after logout MUST fail with 401 (both Bearer and Cookie)
    const meAfterLogout = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.equal(meAfterLogout.status, 401, '/api/auth/me debe rechazar token revocado tras logout');

    const meCookieAfterLogout = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: `${STAFF_SESSION_COOKIE}=${encodeURIComponent(staffToken)}` },
    });
    assert.equal(meCookieAfterLogout.status, 401, '/api/auth/me debe rechazar cookie revocada tras logout');

    const workspaceAfterLogout = await fetch(`${baseUrl}/api/staff/workspace?tenantId=${tenantId}`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.equal(
      workspaceAfterLogout.status,
      401,
      '/api/staff/workspace debe rechazar token revocado tras logout',
    );

    const wsAfterLogout = await subscribeStaffWs({
      scope: 'tenant',
      tenantId,
      token: staffToken,
    });
    assert.equal(
      wsAfterLogout.event,
      'ws:unauthorized',
      'WebSocket debe rechazar token revocado tras logout',
    );

    // Durable DB check: even after clearing L1 cache, revoked jti stays rejected
    clearLocalCacheForTests();
    const meAfterCacheClear = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.equal(
      meAfterCacheClear.status,
      401,
      'Revocación de logout debe persistir tras limpiar caché en memoria',
    );

    // 2. Owner login -> logout -> owner endpoints & WS reject revoked token
    const prevOwnerEmail = process.env.OWNER_EMAIL;
    const prevOwnerPass = process.env.OWNER_PASSWORD;
    const envOwnerEmail = `env-owner-${RUN_ID}@restia.test`;
    const envOwnerPass = 'EnvOwnerPass_123!';
    process.env.OWNER_EMAIL = envOwnerEmail;
    process.env.OWNER_PASSWORD = envOwnerPass;

    try {
      const ownerLoginRes = await fetch(`${baseUrl}/api/owner/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: envOwnerEmail, password: envOwnerPass }),
      });
      assert.equal(ownerLoginRes.status, 200);
      const ownerBody = (await ownerLoginRes.json()) as { token: string };
      const ownerToken = ownerBody.token;

      const ownerWsBefore = await subscribeStaffWs({ scope: 'owner', token: ownerToken });
      assert.equal(ownerWsBefore.event, 'ws:ready');

      const ownerLogoutRes = await fetch(`${baseUrl}/api/owner/auth/logout`, {
        method: 'POST',
        headers: {
          Cookie: `${OWNER_SESSION_COOKIE}=${encodeURIComponent(ownerToken)}`,
          'X-Requested-With': 'SIBERICA',
        },
      });
      assert.equal(ownerLogoutRes.status, 200);

      const ownerMeAfter = await fetch(`${baseUrl}/api/owner/auth/me`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      assert.equal(ownerMeAfter.status, 401, '/api/owner/auth/me debe rechazar cookie/token revocado');

      const overviewAfter = await fetch(`${baseUrl}/api/owner/overview`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      assert.equal(overviewAfter.status, 401, '/api/owner/overview debe rechazar token revocado');

      const ownerWsAfter = await subscribeStaffWs({ scope: 'owner', token: ownerToken });
      assert.equal(
        ownerWsAfter.event,
        'ws:unauthorized',
        'WebSocket owner debe rechazar token revocado',
      );
    } finally {
      if (prevOwnerEmail === undefined) delete process.env.OWNER_EMAIL;
      else process.env.OWNER_EMAIL = prevOwnerEmail;
      if (prevOwnerPass === undefined) delete process.env.OWNER_PASSWORD;
      else process.env.OWNER_PASSWORD = prevOwnerPass;
    }
  });

  test('4.3 Cambio de contraseña y reset de clave invalidan sesiones previas y permiten nuevos logins', async () => {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: WAITER_EMAIL, password: INITIAL_PASS }),
    });
    assert.equal(loginRes.status, 200);
    const { token: staleToken } = (await loginRes.json()) as { token: string };

    // Waiter changes password via endpoint
    const chgRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staleToken}`,
      },
      body: JSON.stringify({ currentPassword: INITIAL_PASS, newPassword: NEW_PASS }),
    });
    assert.equal(chgRes.status, 200);

    // Old token issued BEFORE password change MUST fail on /me, workspace, change-password, and WS
    const meWithStale = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${staleToken}` },
    });
    assert.equal(meWithStale.status, 401, 'Token antiguo debe ser rechazado tras cambio de clave');

    const wsWithStale = await fetch(`${baseUrl}/api/staff/workspace?tenantId=${tenantId}`, {
      headers: { Authorization: `Bearer ${staleToken}` },
    });
    assert.equal(wsWithStale.status, 401);

    const socketStale = await subscribeStaffWs({ scope: 'tenant', tenantId, token: staleToken });
    assert.equal(socketStale.event, 'ws:unauthorized');

    // Durable DB check even if L1 is cleared
    clearLocalCacheForTests();
    const meWithStaleAfterClear = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${staleToken}` },
    });
    assert.equal(meWithStaleAfterClear.status, 401);

    // Fresh login with NEW_PASS issues a valid working token
    const reloginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: WAITER_EMAIL, password: NEW_PASS }),
    });
    assert.equal(reloginRes.status, 200);
    const { token: freshToken } = (await reloginRes.json()) as { token: string };

    const wsFresh = await fetch(`${baseUrl}/api/staff/workspace?tenantId=${tenantId}`, {
      headers: { Authorization: `Bearer ${freshToken}` },
    });
    assert.equal(wsFresh.status, 200);

    // Password reset code also revokes freshToken!
    const issued = await createStaffPasswordResetCode(
      { uid: `sec4-adm-${RUN_ID}`, email: ADMIN_EMAIL, role: 'restaurant_admin' },
      tenantId,
      waiterMembershipId,
    );
    await redeemPasswordResetCode(WAITER_EMAIL, issued.code, INITIAL_PASS);

    const afterResetUseOld = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${freshToken}` },
    });
    assert.equal(
      afterResetUseOld.status,
      401,
      'Token previo debe quedar revocado al restablecer contraseña por código',
    );

    // Check authenticateRestaurantUser works with reset password
    const authedAfterReset = await authenticateRestaurantUser(WAITER_EMAIL, INITIAL_PASS);
    assert.equal(authedAfterReset.user.email, WAITER_EMAIL);
  });

  test('4.4 Desactivar integrante revoca sus sesiones activas y cambio de clave de Owner local revoca sesiones previas', async () => {
    const waiterLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: WAITER_EMAIL, password: INITIAL_PASS }),
    });
    assert.equal(waiterLogin.status, 200);
    const { token: waiterToken } = (await waiterLogin.json()) as { token: string };

    // Deactivate waiter membership
    await setMembershipStatus(
      { uid: `sec4-adm-${RUN_ID}`, email: ADMIN_EMAIL, tenantId },
      waiterMembershipId,
      false,
    );

    const meAfterDeactivate = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${waiterToken}` },
    });
    assert.equal(
      meAfterDeactivate.status,
      401,
      'Desactivar membresía debe revocar sesión activa del usuario en /api/auth/me',
    );

    const socketAfterDeactivate = await subscribeStaffWs({
      scope: 'tenant',
      tenantId,
      token: waiterToken,
    });
    assert.equal(socketAfterDeactivate.event, 'ws:unauthorized');

    // Reactivate waiter so cleanup/other checks stay clean
    await setMembershipStatus(
      { uid: `sec4-adm-${RUN_ID}`, email: ADMIN_EMAIL, tenantId },
      waiterMembershipId,
      true,
    );

    // Check Owner password change if no env-controlled owner exists
    const prevOwnerEmail = process.env.OWNER_EMAIL;
    const prevOwnerPass = process.env.OWNER_PASSWORD;
    delete process.env.OWNER_EMAIL;
    delete process.env.OWNER_PASSWORD;
    try {
      const existingOwners = await db
        .select()
        .from(users)
        .where(eq(users.isGlobalOwner, true))
        .limit(1);
      if (existingOwners.length === 0) {
        await setupInitialGlobalOwner(OWNER_BOOTSTRAP_EMAIL, INITIAL_PASS, 'Owner Sec4');
        createdLocalOwner = true;
        const ownerAuth = await authenticateGlobalOwner(OWNER_BOOTSTRAP_EMAIL, INITIAL_PASS);
        const oldOwnerToken = signRestaurantSessionToken(ownerAuth, 'owner');

        const ownerChg = await fetch(`${baseUrl}/api/owner/auth/change-password`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${oldOwnerToken}`,
          },
          body: JSON.stringify({ currentPassword: INITIAL_PASS, newPassword: NEW_PASS }),
        });
        assert.equal(ownerChg.status, 200);

        const ownerMeOld = await fetch(`${baseUrl}/api/owner/auth/me`, {
          headers: { Authorization: `Bearer ${oldOwnerToken}` },
        });
        assert.equal(ownerMeOld.status, 401);
      }
    } finally {
      if (prevOwnerEmail === undefined) delete process.env.OWNER_EMAIL;
      else process.env.OWNER_EMAIL = prevOwnerEmail;
      if (prevOwnerPass === undefined) delete process.env.OWNER_PASSWORD;
      else process.env.OWNER_PASSWORD = prevOwnerPass;
    }
  });
});
