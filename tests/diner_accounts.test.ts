import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import 'dotenv/config';
import express from 'express';
import { eq, inArray } from 'drizzle-orm';
import { createPool, db } from '../src/db/index.ts';
import { runAutoDatabaseMigrations } from '../src/db/migrations.ts';
import { runWithGlobalRls, runWithTenantRls } from '../src/db/rls.ts';
import {
  branches,
  dinerUsers,
  diningRooms,
  tables,
} from '../src/db/schema.ts';
import {
  createBranch,
  createCategory,
  createProduct,
  createTable,
  createTenantWithDefaults,
  deleteTenantPermanently,
} from '../src/db/repository.ts';
import { defaultServerContainer } from '../server/container.ts';
import { createDinerRouter } from '../server/routes/dinerRoutes.ts';
import { matchRoute } from '../src/hooks/useSpaRouter.ts';
import { createDinerService } from '../src/services/dinerService.ts';
import type {
  DinerSavedItemRecord,
  DinerUserProfile,
  PublicRecommendationPayload,
  ResolvedSibericaQrPayload,
} from '../src/types.ts';

function extractSetCookieValue(res: Response, cookieName: string): string | null {
  const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const rawList = typeof getSetCookie === 'function'
    ? getSetCookie.call(res.headers)
    : res.headers.get('set-cookie')
      ? [res.headers.get('set-cookie') as string]
      : [];

  for (const header of rawList) {
    const firstPart = header.split(';')[0] || '';
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0 && firstPart.slice(0, eqIdx).trim() === cookieName) {
      return firstPart;
    }
  }
  return null;
}

function getRawSetCookieHeader(res: Response, cookieName: string): string {
  const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const rawList = typeof getSetCookie === 'function'
    ? getSetCookie.call(res.headers)
    : res.headers.get('set-cookie')
      ? [res.headers.get('set-cookie') as string]
      : [];

  return rawList.find((h) => h.startsWith(`${cookieName}=`)) || '';
}

describe('Diner Accounts, Google Sign-In, Saved Favorites & SIBERICA QR Resolver Tests', () => {
  const RUN_ID = crypto.randomUUID().slice(0, 6);
  const TENANT_ADMIN = `diner-tenant-${RUN_ID}@siberica.test`;
  const USER_A_EMAIL = `sofia-${RUN_ID}@diner.test`;
  const USER_B_EMAIL = `lucas-${RUN_ID}@diner.test`;
  const GOOGLE_ONLY_EMAIL = `martina-google-${RUN_ID}@diner.test`;
  const PASS = 'ComensalSegura123!';

  let tenantId = 0;
  let activeBranchId = 0;
  let inactiveBranchId = 0;
  let activeProductId = 0;
  let activeQrToken = '';
  let inactiveQrToken = '';

  const createdDinerIds: number[] = [];
  let baseUrl = '';
  let server: http.Server;

  before(async () => {
    await runAutoDatabaseMigrations();

    const prov = await createTenantWithDefaults(
      { uid: `owner-dnr-${RUN_ID}`, email: `owner-dnr-${RUN_ID}@siberica.test` },
      {
        name: `Bistró Diner ${RUN_ID}`,
        city: 'Buenos Aires',
        plan: 'Enterprise',
        adminEmail: TENANT_ADMIN,
        adminPassword: PASS,
      },
    );
    tenantId = prov.tenant.id;
    const actor = { uid: `admin-dnr-${RUN_ID}`, email: TENANT_ADMIN, tenantId };

    const branchRows = await db
      .select()
      .from(branches)
      .where(eq(branches.tenantId, tenantId));
    activeBranchId = branchRows[0].id;

    await runWithTenantRls(createPool(), tenantId, () =>
      db
        .update(branches)
        .set({
          isOpenNow: true,
          latitude: -34.588,
          longitude: -58.425,
          address: 'Gorriti 4800',
          cuisineTag: 'Pastas & Bistró',
        })
        .where(eq(branches.id, activeBranchId)),
    );

    const cat = await createCategory(actor, 'Pastas');
    const prod = await createProduct(actor, {
      categoryId: cat.id,
      name: 'Sorrentinos de Calabaza',
      description: 'Con crema de salvia',
      pricePesos: 14500,
      ingredients: [],
      allergens: [],
      prepMinutes: 12,
    });
    activeProductId = prod.id;

    const [roomRow] = await runWithTenantRls(createPool(), tenantId, () =>
      db
        .select()
        .from(diningRooms)
        .where(eq(diningRooms.branchId, activeBranchId))
        .limit(1),
    );
    assert.ok(roomRow);

    const activeTable = await createTable(actor, {
      diningRoomId: roomRow.id,
      code: `DNR-${RUN_ID}`,
      seats: 4,
    });
    activeQrToken = activeTable.qrToken;

    const inactiveBranch = await createBranch(actor, {
      name: 'Sucursal Cerrada',
      address: 'Corrientes 999',
    });
    inactiveBranchId = inactiveBranch.id;

    const [inactiveRoom] = await runWithTenantRls(createPool(), tenantId, () =>
      db
        .select()
        .from(diningRooms)
        .where(eq(diningRooms.branchId, inactiveBranchId))
        .limit(1),
    );
    assert.ok(inactiveRoom);
    const inactiveTable = await createTable(actor, {
      diningRoomId: inactiveRoom.id,
      code: `OFF-${RUN_ID}`,
      seats: 2,
    });
    inactiveQrToken = inactiveTable.qrToken;

    await runWithTenantRls(createPool(), tenantId, () =>
      db
        .update(branches)
        .set({ isActive: false })
        .where(eq(branches.id, inactiveBranchId)),
    );

    const app = express();
    app.use(express.json());
    app.use(
      createDinerRouter({
        ...defaultServerContainer.dinerRouterDeps,
        getPublicGoogleConfig: () => ({
          enabled: true,
          apiKey: 'public-test-key',
          authDomain: 'siberica-test.firebaseapp.com',
          projectId: 'siberica-test',
          appId: '1:123:web:abc',
        }),
        verifyGoogleIdToken: async (idToken: string) => {
          if (idToken === 'valid-new-google-token') {
            return {
              sub: `google-sub-new-${RUN_ID}`,
              email: GOOGLE_ONLY_EMAIL,
              emailVerified: true,
              displayName: 'Martina Google',
              avatarUrl: 'https://example.com/martina.jpg',
            };
          }
          if (idToken === 'valid-link-user-a-token') {
            return {
              sub: `google-sub-link-${RUN_ID}`,
              email: USER_A_EMAIL,
              emailVerified: true,
              displayName: 'Sofía Méndez',
              avatarUrl: 'https://example.com/sofia.jpg',
            };
          }
          throw new Error('Token de Google inválido.');
        },
      }),
    );

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        assert.ok(addr && typeof addr === 'object');
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (createdDinerIds.length > 0) {
      await runWithGlobalRls(createPool(), () =>
        db.delete(dinerUsers).where(inArray(dinerUsers.id, createdDinerIds)),
      );
    }
    if (tenantId > 0) {
      await deleteTenantPermanently(
        { uid: `owner-dnr-${RUN_ID}`, email: `owner-dnr-${RUN_ID}@siberica.test` },
        tenantId,
      );
    }
  });

  let userACookie = '';
  let userBCookie = '';
  let savedDishId = 0;
  let savedDishShareCode = '';

  test('Local registration, duplicate rejection, login, and sliding 180-day HttpOnly cookie hydration work cleanly', async () => {
    const regRes = await fetch(`${baseUrl}/api/diner/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'Sofía Méndez',
        email: USER_A_EMAIL,
        password: PASS,
      }),
    });
    assert.equal(regRes.status, 201);
    const regData = (await regRes.json()) as {
      user: DinerUserProfile;
      savedItems: DinerSavedItemRecord[];
    };
    assert.equal(regData.user.email, USER_A_EMAIL);
    assert.equal(regData.user.authProvider, 'local');
    createdDinerIds.push(regData.user.id);

    const rawSetCookie = getRawSetCookieHeader(regRes, 'siberica_diner_session');
    assert.match(rawSetCookie, /HttpOnly/i);
    assert.match(rawSetCookie, /Max-Age=15552000/i);
    userACookie = extractSetCookieValue(regRes, 'siberica_diner_session') || '';
    assert.ok(userACookie);

    // Duplicate registration rejected
    const dupRes = await fetch(`${baseUrl}/api/diner/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'Sofía Duplicada',
        email: USER_A_EMAIL,
        password: PASS,
      }),
    });
    assert.equal(dupRes.status, 400);

    // Wrong password rejected with 401
    const badLoginRes = await fetch(`${baseUrl}/api/diner/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: USER_A_EMAIL, password: 'WrongPassword123' }),
    });
    assert.equal(badLoginRes.status, 401);

    // Valid login sets fresh cookie
    const loginRes = await fetch(`${baseUrl}/api/diner/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: USER_A_EMAIL, password: PASS }),
    });
    assert.equal(loginRes.status, 200);
    userACookie = extractSetCookieValue(loginRes, 'siberica_diner_session') || userACookie;

    // Sliding cookie hydration on GET /api/diner/auth/me
    const meRes = await fetch(`${baseUrl}/api/diner/auth/me`, {
      headers: { Cookie: userACookie },
    });
    assert.equal(meRes.status, 200);
    const meSetCookie = getRawSetCookieHeader(meRes, 'siberica_diner_session');
    assert.match(meSetCookie, /Max-Age=15552000/i);

    // Public Google config endpoint exposes non-secret client web config
    const cfgRes = await fetch(`${baseUrl}/api/diner/auth/google-config`);
    assert.equal(cfgRes.status, 200);
    const cfgJson = (await cfgRes.json()) as { enabled: boolean; projectId?: string };
    assert.equal(cfgJson.enabled, true);
    assert.equal(cfgJson.projectId, 'siberica-test');
  });

  test('Google Sign-In creates new account, links existing local account to "both", and rejects invalid tokens', async () => {
    // Missing token -> 400
    const missingRes = await fetch(`${baseUrl}/api/diner/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(missingRes.status, 400);

    // Invalid token -> 401
    const invalidRes = await fetch(`${baseUrl}/api/diner/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'tampered-token' }),
    });
    assert.equal(invalidRes.status, 401);

    // Valid new Google user -> creates account
    const newGoogleRes = await fetch(`${baseUrl}/api/diner/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'valid-new-google-token' }),
    });
    assert.equal(newGoogleRes.status, 200);
    const newGoogleData = (await newGoogleRes.json()) as { user: DinerUserProfile };
    createdDinerIds.push(newGoogleData.user.id);
    assert.equal(newGoogleData.user.email, GOOGLE_ONLY_EMAIL);
    assert.equal(newGoogleData.user.authProvider, 'google');

    // Existing local user signs in with Google -> links account cleanly to 'both'
    const linkRes = await fetch(`${baseUrl}/api/diner/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'valid-link-user-a-token' }),
    });
    assert.equal(linkRes.status, 200);
    const linkData = (await linkRes.json()) as { user: DinerUserProfile };
    assert.equal(linkData.user.email, USER_A_EMAIL);
    assert.equal(linkData.user.authProvider, 'both');
  });

  test('Saved restaurants/dishes CRUD, note updates, public ?rec= preview, and cross-user isolation', async () => {
    // Register User B
    const regBRes = await fetch(`${baseUrl}/api/diner/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'Lucas Gómez',
        email: USER_B_EMAIL,
        password: PASS,
      }),
    });
    assert.equal(regBRes.status, 201);
    const regB = (await regBRes.json()) as { user: DinerUserProfile };
    createdDinerIds.push(regB.user.id);
    userBCookie = extractSetCookieValue(regBRes, 'siberica_diner_session') || '';
    assert.ok(userBCookie);

    // Cookie mutation without CSRF header is blocked (403)
    const csrfBlockedRes = await fetch(`${baseUrl}/api/diner/saved`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: userACookie,
      },
      body: JSON.stringify({ branchId: activeBranchId, productId: null }),
    });
    assert.equal(csrfBlockedRes.status, 403);

    // Save restaurant
    const saveRestRes = await fetch(`${baseUrl}/api/diner/saved`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SIBERICA',
        Cookie: userACookie,
      },
      body: JSON.stringify({ branchId: activeBranchId, productId: null }),
    });
    assert.equal(saveRestRes.status, 201);
    const savedRest = ((await saveRestRes.json()) as { item: DinerSavedItemRecord }).item;
    assert.equal(savedRest.itemType, 'restaurant');

    // Save dish
    const saveDishRes = await fetch(`${baseUrl}/api/diner/saved`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SIBERICA',
        Cookie: userACookie,
      },
      body: JSON.stringify({
        branchId: activeBranchId,
        productId: activeProductId,
        note: 'Excelente salsa de salvia',
      }),
    });
    assert.equal(saveDishRes.status, 201);
    const savedDish = ((await saveDishRes.json()) as { item: DinerSavedItemRecord }).item;
    assert.equal(savedDish.itemType, 'dish');
    assert.equal(savedDish.productId, activeProductId);
    savedDishId = savedDish.id;
    savedDishShareCode = savedDish.shareCode;

    // Idempotent re-save preserves ID & shareCode
    const resavedDishRes = await fetch(`${baseUrl}/api/diner/saved`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SIBERICA',
        Cookie: userACookie,
      },
      body: JSON.stringify({ branchId: activeBranchId, productId: activeProductId }),
    });
    assert.equal(resavedDishRes.status, 201);
    const resavedDish = ((await resavedDishRes.json()) as { item: DinerSavedItemRecord }).item;
    assert.equal(resavedDish.id, savedDishId);
    assert.equal(resavedDish.shareCode, savedDishShareCode);

    // PATCH updates note
    const patchRes = await fetch(`${baseUrl}/api/diner/saved/${savedDishId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SIBERICA',
        Cookie: userACookie,
      },
      body: JSON.stringify({ note: 'Pedir con queso parmesano extra!' }),
    });
    assert.equal(patchRes.status, 200);
    const patched = ((await patchRes.json()) as { item: DinerSavedItemRecord }).item;
    assert.equal(patched.note, 'Pedir con queso parmesano extra!');

    // User B cannot PATCH or DELETE User A's saved item
    const userBPatch = await fetch(`${baseUrl}/api/diner/saved/${savedDishId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SIBERICA',
        Cookie: userBCookie,
      },
      body: JSON.stringify({ note: 'Hack' }),
    });
    assert.equal(userBPatch.status, 404);

    const userBDelete = await fetch(`${baseUrl}/api/diner/saved/${savedDishId}`, {
      method: 'DELETE',
      headers: {
        'X-Requested-With': 'SIBERICA',
        Cookie: userBCookie,
      },
    });
    assert.equal(userBDelete.status, 404);

    // Public ?rec= share code endpoint returns first name + live open status + note
    const pubRecRes = await fetch(`${baseUrl}/api/public/recommendations/${savedDishShareCode}`);
    assert.equal(pubRecRes.status, 200);
    const pubRec = (await pubRecRes.json()) as PublicRecommendationPayload;
    assert.equal(pubRec.recommendedBy, 'Sofía');
    assert.equal(pubRec.saved.note, 'Pedir con queso parmesano extra!');
    assert.equal(pubRec.isOpenNow, true);
    assert.equal(pubRec.saved.productId, activeProductId);

    // Unknown share code -> 404
    const missingRecRes = await fetch(`${baseUrl}/api/public/recommendations/notfound999`);
    assert.equal(missingRecRes.status, 404);

    // Owner User A deletes restaurant bookmark cleanly
    const delRestRes = await fetch(`${baseUrl}/api/diner/saved/${savedRest.id}`, {
      method: 'DELETE',
      headers: {
        'X-Requested-With': 'SIBERICA',
        Cookie: userACookie,
      },
    });
    assert.equal(delRestRes.status, 200);
  });

  test('Authenticated SIBERICA QR Resolver accepts valid tokens/URLs and rejects inactive venues & unsafe URLs', async () => {
    // Unauthenticated rejected
    const unauthRes = await fetch(`${baseUrl}/api/diner/qr/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SIBERICA' },
      body: JSON.stringify({ qrInput: activeQrToken }),
    });
    assert.equal(unauthRes.status, 401);

    // Raw token, /qr/<token>, full URL, and ?qr=<token> all resolve
    const inputs = [
      activeQrToken,
      `/qr/${activeQrToken}`,
      `https://app.siberica.test/qr/${activeQrToken}`,
      `https://app.siberica.test/?qr=${activeQrToken}`,
    ];
    for (const qrInput of inputs) {
      const res = await fetch(`${baseUrl}/api/diner/qr/resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SIBERICA',
          Cookie: userACookie,
        },
        body: JSON.stringify({ qrInput }),
      });
      assert.equal(res.status, 200, `Expected 200 for ${qrInput}`);
      const payload = (await res.json()) as ResolvedSibericaQrPayload;
      assert.equal(payload.qrToken, activeQrToken);
      assert.equal(payload.redirectPath, `/qr/${encodeURIComponent(activeQrToken)}`);
    }

    // Inactive branch QR rejected
    const inactiveRes = await fetch(`${baseUrl}/api/diner/qr/resolve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SIBERICA',
        Cookie: userACookie,
      },
      body: JSON.stringify({ qrInput: inactiveQrToken }),
    });
    assert.equal(inactiveRes.status, 404);

    // Unsafe / non-SIBERICA URLs rejected
    for (const badInput of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'https://evil.com/menu/123',
      '/admin/login',
    ]) {
      const badRes = await fetch(`${baseUrl}/api/diner/qr/resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SIBERICA',
          Cookie: userACookie,
        },
        body: JSON.stringify({ qrInput: badInput }),
      });
      assert.equal(badRes.status, 404, `Expected 404 for ${badInput}`);
    }
  });

  test('Explicit logout enforces CSRF and revokes diner session token immediately', async () => {
    // Missing CSRF header -> 403
    const badLogout = await fetch(`${baseUrl}/api/diner/auth/logout`, {
      method: 'POST',
      headers: { Cookie: userACookie },
    });
    assert.equal(badLogout.status, 403);

    // Valid logout revokes token
    const okLogout = await fetch(`${baseUrl}/api/diner/auth/logout`, {
      method: 'POST',
      headers: {
        'X-Requested-With': 'SIBERICA',
        Cookie: userACookie,
      },
    });
    assert.equal(okLogout.status, 200);

    // Reusing old cookie must fail with 401 because jti is revoked
    const staleMe = await fetch(`${baseUrl}/api/diner/auth/me`, {
      headers: { Cookie: userACookie },
    });
    assert.equal(staleMe.status, 401);
  });

  test('SIBERICA Go discovery, venue detail, and quick-book strictly require authenticated diner session', async () => {
    const unauthFeed = await fetch(`${baseUrl}/api/diner/go/venues`);
    assert.equal(unauthFeed.status, 401);

    const unauthDetail = await fetch(`${baseUrl}/api/diner/go/venues/demo-slug?branchId=${activeBranchId}`);
    assert.equal(unauthDetail.status, 401);

    const unauthBook = await fetch(`${baseUrl}/api/diner/go/venues/demo-slug/quick-book`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SIBERICA' },
      body: JSON.stringify({
        branchId: activeBranchId,
        customerName: 'Sin Cuenta',
        customerPhone: '1155551234',
        partySize: 2,
        reservedFor: new Date(Date.now() + 15 * 60_000).toISOString(),
      }),
    });
    assert.equal(unauthBook.status, 401);

    const authFeed = await fetch(`${baseUrl}/api/diner/go/venues`, {
      headers: { Cookie: userBCookie },
    });
    assert.equal(authFeed.status, 200);
    const feedJson = (await authFeed.json()) as { venues: unknown[]; totalCount: number };
    assert.ok(Array.isArray(feedJson.venues));

    // CSRF protection blocks cookie mutation without X-Requested-With
    const csrfBlockedBook = await fetch(`${baseUrl}/api/diner/go/venues/demo-slug/quick-book`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userBCookie },
      body: JSON.stringify({ branchId: activeBranchId }),
    });
    assert.equal(csrfBlockedBook.status, 403);
  });

  test('Frontend dinerService DIP contract and ?rec= SPA routing match expected paths', async () => {
    const calls: Array<{ url: string; method: string; credentials?: RequestCredentials }> = [];
    const svc = createDinerService(async (url, opts) => {
      calls.push({
        url,
        method: opts?.method || 'GET',
        credentials: opts?.credentials,
      });
      if (url === '/api/diner/qr/resolve') {
        return {
          qrToken: 'qr-demo',
          tenantId: 1,
          tenantName: 'Demo',
          slug: 'demo',
          branchId: 1,
          branchName: 'Central',
          tableId: 1,
          tableCode: 'M-1',
          tableStatus: 'available',
          redirectPath: '/qr/qr-demo',
        } as never;
      }
      return { enabled: false } as never;
    });

    await svc.resolveQrToken('qr-demo');
    await svc.fetchGoogleConfig();
    assert.equal(calls[0].url, '/api/diner/qr/resolve');
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[0].credentials, 'same-origin');
    assert.equal(calls[1].url, '/api/diner/auth/google-config');

    assert.equal(matchRoute('/', '?rec=abc123').kind, 'comer');
    assert.equal(matchRoute('/go', '?rec=abc123').kind, 'comer');
    assert.equal(matchRoute('/comer', '?rec=abc123').kind, 'comer');
    assert.equal(matchRoute('/', '').kind, 'portal');
  });
});
