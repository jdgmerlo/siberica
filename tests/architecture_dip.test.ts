import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { describe, test } from 'node:test';
import express from 'express';
import { buildCbtesAsocXml, buildFecaeSolicitarXml } from '../server/afip.ts';
import {
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
} from '../server/cryptoSecrets.ts';
import {
  buildWhatsAppCloudPayload,
  createMessagingService,
  type MessagingStorePort,
} from '../server/messaging.ts';
import type {
  AdminMenuPort,
  AdminRouterDeps,
  AdminVenuePort,
  AuthRepositoryPort,
  AuthRouterDeps,
  GeocoderPort,
  HttpGuardsPort,
  OwnerRouterDeps,
  OwnerTenantsPort,
  PublicDeliveryPort,
  PublicDiscoveryAndBookingPort,
  PublicRouterDeps,
  PublicSaasPort,
  RealtimeHubPort,
  RlsRunnerPort,
  SchedulerRunnerPort,
  SchedulerStatePort,
  SchedulerStateSnapshot,
  SessionPort,
  StaffOperationsPort,
  StaffRouterDeps,
  WebhooksRepositoryPort,
  WebhooksRouterDeps,
} from '../server/ports/index.ts';
import { createAdminRouter } from '../server/routes/adminRoutes.ts';
import { createAuthRouter } from '../server/routes/authRoutes.ts';
import { createOwnerRouter } from '../server/routes/ownerRoutes.ts';
import { createPublicRouter } from '../server/routes/publicRoutes.ts';
import { createStaffRouter } from '../server/routes/staffRoutes.ts';
import { createWebhooksRouter } from '../server/routes/webhooksRoutes.ts';
import { createTenantRlsMiddleware } from '../server/httpContext.ts';
import { runSchedulerTick } from '../server/scheduler.ts';
import { serializeSafeTenant } from '../src/db/repositories/shared.ts';
import type { StaffPermissions, TenantEntitlements } from '../src/types.ts';

async function withTestApp(
  router: express.Router,
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use(router);

  const server = http.createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('Failed to bind ephemeral HTTP test server.');
  }

  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
}

function createFakeRealtimeHub(): {
  hub: RealtimeHubPort;
  events: Array<{ room: string; event: string; payload: unknown }>;
} {
  const events: Array<{ room: string; event: string; payload: unknown }> = [];
  const hub: RealtimeHubPort = {
    broadcastToRoom(room, event, payload) {
      events.push({ room, event, payload });
    },
    broadcastPlanUpdated() {},
    broadcastSystemVersionUpdated() {},
  };
  return { hub, events };
}

function createFakeSessionPort(): SessionPort {
  return {
    staffCookieName: 'test_staff_cookie',
    ownerCookieName: 'test_owner_cookie',
    readCookieValue: () => null,
    setSessionCookie: (_req, res, name, token) => {
      res.setHeader('Set-Cookie', `${name}=${token}; Path=/; HttpOnly`);
    },
    clearSessionCookie: (_req, res, name) => {
      res.setHeader('Set-Cookie', `${name}=; Path=/; Max-Age=0`);
    },
    signSessionToken: (user, scope) => `fake-${scope}-token:${user.email}`,
    verifySessionToken: (token, expectedScope) => {
      const prefix = `fake-${expectedScope || 'staff'}-token:`;
      if (!token.startsWith(prefix)) return null;
      const email = token.slice(prefix.length);
      return { uid: 'uid-test', email, displayName: 'Test User' };
    },
  };
}

function createFakeHttpGuards(overrides?: Partial<HttpGuardsPort>): HttpGuardsPort {
  return {
    requireStaffActor: async () => ({
      uid: 'staff-1',
      email: 'admin@bistro.local',
      role: 'restaurant_admin',
      tenantId: 77,
    }),
    requireOwnerActor: async () => ({
      uid: 'owner-1',
      email: 'owner@siberica.local',
      displayName: 'Global Owner',
    }),
    rateLimitMiddleware: () => (_req, _res, next) => next(),
    readBearerToken: (req) => {
      const auth = String(req.headers.authorization || '');
      return auth.startsWith('Bearer ') ? auth.slice(7).trim() : null;
    },
    isSafeCookieMutationRequest: () => true,
    resolveSafePublicBaseUrl: () => 'http://127.0.0.1:3000',
    sendRouteError: (res, err, fallbackStatus = 400, fallbackMessage = 'Error') => {
      const message = err instanceof Error ? err.message : fallbackMessage;
      res.status(fallbackStatus).json({ error: message });
    },
    ...overrides,
  };
}

describe('DIP & Port Injection Architecture (Zero DB / Zero Network)', () => {
  test('createAuthRouter resolves login and /me purely via injected AuthRepositoryPort + SessionPort', async () => {
    const emptyPermissions = {} as StaffPermissions;
    const authRepo: AuthRepositoryPort = {
      authenticateRestaurantUser: async (email: string, password: string) => {
        assert.equal(email, 'chef@cordoba.ar');
        assert.equal(password, 'secreto123');
        return {
          user: {
            uid: 'u-10',
            email: 'chef@cordoba.ar',
            displayName: 'Chef Córdoba',
          },
          memberships: [
            {
              id: 1,
              tenantId: 77,
              branchId: null,
              role: 'restaurant_admin',
              isActive: true,
              tenantName: 'Bistró Güemes',
              tenantStatus: 'active',
              hasPin: false,
              permissions: emptyPermissions,
            },
          ],
        };
      },
      isUserActiveByEmail: async (email) => email === 'chef@cordoba.ar',
      getUserMembershipsByEmail: async () => [
        {
          id: 1,
          tenantId: 77,
          branchId: null,
          role: 'restaurant_admin',
          isActive: true,
          tenantName: 'Bistró Güemes',
          tenantStatus: 'active',
          hasPin: false,
          permissions: emptyPermissions,
        },
        {
          id: 2,
          tenantId: 88,
          branchId: null,
          role: 'waiter',
          isActive: true,
          tenantName: 'Suspended Place',
          tenantStatus: 'suspended',
          hasPin: false,
          permissions: emptyPermissions,
        },
      ],
      changeUserPasswordByEmail: async () => ({ ok: true }),
      requestPublicPasswordResetCode: async (email) => ({
        ok: true as const,
        message: `Si ${email} pertenece a una cuenta activa, enviamos un código.`,
      }),
      redeemPasswordResetCode: async (email) => ({ ok: true, email }),
    };

    const deps: AuthRouterDeps = {
      authRepo,
      session: createFakeSessionPort(),
      http: createFakeHttpGuards(),
    };

    await withTestApp(createAuthRouter(deps), async (baseUrl) => {
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'chef@cordoba.ar', password: 'secreto123' }),
      });
      assert.equal(loginRes.status, 200);
      const loginBody = (await loginRes.json()) as {
        token: string;
        user: { email: string };
        memberships: Array<{ tenantId: number }>;
      };
      assert.equal(loginBody.token, 'fake-staff-token:chef@cordoba.ar');
      assert.equal(loginBody.user.email, 'chef@cordoba.ar');
      assert.equal(loginBody.memberships[0]?.tenantId, 77);
      assert.match(String(loginRes.headers.get('set-cookie') || ''), /test_staff_cookie=/);

      const meRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${loginBody.token}` },
      });
      assert.equal(meRes.status, 200);
      const meBody = (await meRes.json()) as {
        user: { email: string };
        memberships: Array<{ tenantId: number }>;
      };
      assert.equal(meBody.user.email, 'chef@cordoba.ar');
      assert.equal(meBody.memberships.length, 1);
      assert.equal(meBody.memberships[0]?.tenantId, 77);

      const forgotRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'chef@cordoba.ar' }),
      });
      assert.equal(forgotRes.status, 200);
      const forgotBody = (await forgotRes.json()) as { ok: boolean; message: string };
      assert.equal(forgotBody.ok, true);
      assert.match(forgotBody.message, /código/);
    });
  });

  test('createAdminRouter delegates category creation and branch geocoding to injected ports', async () => {
    const { hub, events } = createFakeRealtimeHub();
    let geocodedInput = '';

    const menu: Partial<AdminMenuPort> = {
      createCategory: (async (actor, name) => {
        assert.equal(actor.tenantId, 77);
        return {
          id: 501,
          tenantId: actor.tenantId,
          name,
          sortOrder: 1,
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
        };
      }) as AdminMenuPort['createCategory'],
    };

    const venue: Partial<AdminVenuePort> = {
      assertTenantFeature: async () => ({}) as TenantEntitlements,
      assertBranchBelongsToTenant: async (tenantId, branchId) => {
        assert.equal(tenantId, 77);
        assert.equal(branchId, 12);
        return { id: branchId };
      },
    };

    const geocoder: GeocoderPort = {
      geocodeAddress: async (address) => {
        geocodedInput = address;
        return {
          latitude: -31.4201,
          longitude: -64.1888,
          formattedAddress: 'Belgrano 750, Güemes, Córdoba',
          placeId: 'mock-osm-1',
          provider: 'mock-geocoder',
        };
      },
    };

    const adminDeps = {
      menu,
      venue,
      geocoder,
      staff: {},
      settings: {},
      cash: {},
      stock: {},
      deliveryCrm: {},
      ai: {},
      errors: {},
      realtime: hub,
      http: createFakeHttpGuards(),
    } as unknown as AdminRouterDeps;

    await withTestApp(createAdminRouter(adminDeps), async (baseUrl) => {
      const catRes = await fetch(`${baseUrl}/api/admin/categories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Tragos de Autor' }),
      });
      assert.equal(catRes.status, 201);
      const catBody = (await catRes.json()) as { category: { id: number; name: string } };
      assert.equal(catBody.category.id, 501);
      assert.equal(catBody.category.name, 'Tragos de Autor');
      assert.equal(events.length, 1);
      assert.equal(events[0]?.room, 'tenant:77');
      assert.equal(events[0]?.event, 'menu:updated');

      const geoRes = await fetch(`${baseUrl}/api/admin/branches/12/geocode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: 'Belgrano 750, Córdoba' }),
      });
      assert.equal(geoRes.status, 200);
      const geoBody = (await geoRes.json()) as {
        latitude: number;
        longitude: number;
        provider: string;
      };
      assert.equal(geocodedInput, 'Belgrano 750, Córdoba');
      assert.equal(geoBody.latitude, -31.4201);
      assert.equal(geoBody.longitude, -64.1888);
      assert.equal(geoBody.provider, 'mock-geocoder');
    });
  });

  test('createOwnerRouter serves overview and executes scheduler via injected SchedulerRunnerPort', async () => {
    const { hub } = createFakeRealtimeHub();
    let schedulerTriggered = 0;

    const tenants: Partial<OwnerTenantsPort> = {
      getOwnerOverview: (async () => ({
        tenants: [],
        metrics: {
          totalTenants: 4,
          activeTenants: 4,
          suspendedTenants: 0,
          trialTenants: 1,
          activePaidTenants: 3,
          pendingPlanRequestsCount: 0,
          estimatedMrrPesos: 180000,
          paidMrrPesos: 180000,
          openErrorReports: 0,
          newLeadsCount: 2,
        },
        pendingPlanRequests: [],
        plans: [],
        leads: [],
        recentSubscriptions: [],
      })) as unknown as OwnerTenantsPort['getOwnerOverview'],
    };

    const scheduler: SchedulerRunnerPort = {
      runNow: async () => {
        schedulerTriggered += 1;
        return {
          ranBilling: true,
          ranPurge: true,
          ranReservationReminders: true,
        };
      },
    };

    const ownerDeps = {
      auth: {},
      tenants,
      plansBilling: {},
      settings: {},
      ai: {},
      scheduler,
      session: createFakeSessionPort(),
      realtime: hub,
      http: createFakeHttpGuards(),
    } as unknown as OwnerRouterDeps;

    await withTestApp(createOwnerRouter(ownerDeps), async (baseUrl) => {
      const overviewRes = await fetch(`${baseUrl}/api/owner/overview`);
      assert.equal(overviewRes.status, 200);
      const overviewBody = (await overviewRes.json()) as { metrics: { totalTenants: number } };
      assert.equal(overviewBody.metrics.totalTenants, 4);

      const schedRes = await fetch(`${baseUrl}/api/owner/maintenance/run-scheduler`, {
        method: 'POST',
      });
      assert.equal(schedRes.status, 200);
      const schedBody = (await schedRes.json()) as {
        result: { ranBilling: boolean; ranPurge: boolean; ranReservationReminders: boolean };
      };
      assert.equal(schedulerTriggered, 1);
      assert.equal(schedBody.result.ranBilling, true);
      assert.equal(schedBody.result.ranPurge, true);
      assert.equal(schedBody.result.ranReservationReminders, true);
    });
  });

  test('createOwnerRouter enforces requireOwnerActor on per-tenant AI settings endpoints', async () => {
    const { hub, events } = createFakeRealtimeHub();
    let ownerAuthorized = false;

    const httpGuards = {
      ...createFakeHttpGuards(),
      requireOwnerActor: async () => {
        if (!ownerAuthorized) {
          throw new Error('Acceso restringido al Owner SaaS.');
        }
        return { uid: 'owner-1', email: 'owner@siberica.test' };
      },
    };

    const settingsPort = {
      getTenantAiSettingsSnapshot: async (tenantId: number) => ({
        tenantId,
        tenantName: 'Resto Isolated',
        override: { mode: 'local', aiEnabled: true, localBaseUrl: 'http://192.168.1.50:11434' },
        globalSettings: {},
        effectiveSettings: { aiMode: 'local', effectiveScope: 'tenant' },
      }),
      updateTenantAiOverride: async (
        _actor: { uid: string; email: string },
        tenantId: number,
        body: Record<string, unknown>,
      ) => ({
        tenant: { id: tenantId, name: 'Resto Isolated', aiOverrideJson: body },
        snapshot: {
          tenantId,
          tenantName: 'Resto Isolated',
          override: body,
          globalSettings: {},
          effectiveSettings: { aiMode: body.mode || 'local', effectiveScope: 'tenant' },
        },
      }),
    };

    const ownerDeps = {
      auth: {},
      tenants: {},
      plansBilling: {},
      settings: settingsPort,
      ai: {},
      scheduler: { runNow: async () => ({ ranBilling: false, ranPurge: false, ranReservationReminders: false }) },
      session: createFakeSessionPort(),
      realtime: hub,
      http: httpGuards,
    } as unknown as OwnerRouterDeps;

    await withTestApp(createOwnerRouter(ownerDeps), async (baseUrl) => {
      // Unauthenticated / non-owner rejected with 401
      const deniedGet = await fetch(`${baseUrl}/api/owner/tenants/77/ai-settings`);
      assert.equal(deniedGet.status, 401);
      const deniedPut = await fetch(`${baseUrl}/api/owner/tenants/77/ai-settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'local' }),
      });
      assert.equal(deniedPut.status, 401);

      // Authorized Owner succeeds and broadcasts tenant:updated cleanly
      ownerAuthorized = true;
      const okGet = await fetch(`${baseUrl}/api/owner/tenants/77/ai-settings`);
      assert.equal(okGet.status, 200);
      const getBody = (await okGet.json()) as { tenantId: number; tenantName: string };
      assert.equal(getBody.tenantId, 77);
      assert.equal(getBody.tenantName, 'Resto Isolated');

      const okPut = await fetch(`${baseUrl}/api/owner/tenants/77/ai-settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'local', localBaseUrl: 'http://192.168.1.50:11434' }),
      });
      assert.equal(okPut.status, 200);
      assert.equal(
        events.some((e) => e.room === 'tenant:77' && e.event === 'tenant:updated'),
        true,
      );
      assert.equal(
        events.some((e) => e.room === 'platform:global' && e.event === 'tenant:updated'),
        true,
      );
    });
  });

  test('runSchedulerTick runs billing, purge, and reminders purely against in-memory SchedulerStatePort', async () => {
    const state: SchedulerStateSnapshot = {
      id: 1,
      autoBillingEnabled: true,
      auditRetentionDays: 60,
      lastBillingRunAt: null,
      lastPurgeRunAt: null,
    };

    const stateStore: SchedulerStatePort = {
      getSchedulerState: async () => ({ ...state }),
      markBillingRunAt: async (id, ts) => {
        assert.equal(id, 1);
        state.lastBillingRunAt = ts;
      },
      markPurgeRunAt: async (id, ts) => {
        assert.equal(id, 1);
        state.lastPurgeRunAt = ts;
      },
    };

    let billingActor = '';
    let purgeArgs: { days: number; actor: string } | null = null;
    let reminderRuns = 0;

    const callbacks = {
      stateStore,
      onBillingCycle: async (actorEmail: string) => {
        billingActor = actorEmail;
      },
      onPurgeLogs: async (retentionDays: number, actorEmail: string) => {
        purgeArgs = { days: retentionDays, actor: actorEmail };
      },
      onReservationReminders: async () => {
        reminderRuns += 1;
      },
    };

    const firstSummary = await runSchedulerTick(callbacks, false);
    assert.deepEqual(firstSummary, {
      ranBilling: true,
      ranPurge: true,
      ranReservationReminders: true,
    });
    assert.equal(billingActor, 'scheduler@siberica.system');
    assert.deepEqual(purgeArgs, { days: 60, actor: 'scheduler@siberica.system' });
    assert.equal(reminderRuns, 1);
    assert.ok(state.lastBillingRunAt instanceof Date);
    assert.ok(state.lastPurgeRunAt instanceof Date);

    // Second immediate non-forced tick respects 23h gap for billing & purge
    const secondSummary = await runSchedulerTick(callbacks, false);
    assert.deepEqual(secondSummary, {
      ranBilling: false,
      ranPurge: false,
      ranReservationReminders: true,
    });
    assert.equal(reminderRuns, 2);
  });

  test('createPublicRouter serves plans, discovery radar, and online store via injected ports', async () => {
    const { hub } = createFakeRealtimeHub();
    const saas: Partial<PublicSaasPort> = {
      listSaasPlans: (async (onlyActive?: boolean) => {
        assert.equal(onlyActive, true);
        return [{ id: 1, code: 'StarterFree', name: 'Starter Free', monthlyPricePesos: 0 }];
      }) as unknown as PublicSaasPort['listSaasPlans'],
    };
    const discovery: Partial<PublicDiscoveryAndBookingPort> = {
      listPublicDiscoveryVenues: (async (filters: { onlyAvailableTables?: boolean }) => {
        assert.equal(filters.onlyAvailableTables, true);
        return [
          {
            tenantId: 10,
            branchId: 100,
            slug: 'parrilla-guemes',
            name: 'Parrilla Güemes',
            availableTablesCount: 4,
          },
        ];
      }) as unknown as PublicDiscoveryAndBookingPort['listPublicDiscoveryVenues'],
    };
    const delivery: Partial<PublicDeliveryPort> = {
      getPublicStorefrontBySlug: (async (slug: string) => {
        assert.equal(slug, 'parrilla-guemes');
        return { tenant: { id: 10, slug, name: 'Parrilla Güemes' }, categories: [], products: [] };
      }) as unknown as PublicDeliveryPort['getPublicStorefrontBySlug'],
    };

    const publicDeps = {
      saas,
      diner: {},
      discovery,
      delivery,
      ai: {},
      session: createFakeSessionPort(),
      realtime: hub,
      http: createFakeHttpGuards(),
    } as unknown as PublicRouterDeps;

    await withTestApp(createPublicRouter(publicDeps), async (baseUrl) => {
      const plansRes = await fetch(`${baseUrl}/api/public/plans`);
      assert.equal(plansRes.status, 200);
      const plansBody = (await plansRes.json()) as { plans: Array<{ code: string }> };
      assert.equal(plansBody.plans[0]?.code, 'StarterFree');

      const unauthComerRes = await fetch(`${baseUrl}/api/public/comer?onlyAvailableTables=true`);
      assert.equal(unauthComerRes.status, 401);

      const comerRes = await fetch(`${baseUrl}/api/public/comer?onlyAvailableTables=true`, {
        headers: { Authorization: 'Bearer fake-diner-token:diner@test.ar' },
      });
      assert.equal(comerRes.status, 200);
      const comerBody = (await comerRes.json()) as {
        totalCount: number;
        venues: Array<{ slug: string; availableTablesCount: number }>;
      };
      assert.equal(comerBody.totalCount, 1);
      assert.equal(comerBody.venues[0]?.slug, 'parrilla-guemes');
      assert.equal(comerBody.venues[0]?.availableTablesCount, 4);

      const storeRes = await fetch(`${baseUrl}/api/public/store/parrilla-guemes`);
      assert.equal(storeRes.status, 200);
      const storeBody = (await storeRes.json()) as { tenant: { name: string } };
      assert.equal(storeBody.tenant.name, 'Parrilla Güemes');
    });

    // Deactivated diner account must be rejected even with a structurally valid signed token
    const deactivatedDinerDeps = {
      ...publicDeps,
      diner: {
        getDinerUserProfileByUid: async () => null,
      },
    } as unknown as PublicRouterDeps;

    await withTestApp(createPublicRouter(deactivatedDinerDeps), async (baseUrl) => {
      const inactiveRes = await fetch(`${baseUrl}/api/public/comer?onlyAvailableTables=true`, {
        headers: { Authorization: 'Bearer fake-diner-token:blocked@test.ar' },
      });
      assert.equal(inactiveRes.status, 401);
      const inactiveDetailRes = await fetch(`${baseUrl}/api/public/comer/parrilla-guemes`, {
        headers: { Authorization: 'Bearer fake-diner-token:blocked@test.ar' },
      });
      assert.equal(inactiveDetailRes.status, 401);
    });
  });

  test('createTenantRlsMiddleware and serializeSafeTenant enforce DIP and strip tenant secrets', async () => {
    const rlsInvocations: number[] = [];
    const rlsMiddleware = createTenantRlsMiddleware({
      getPool: () => ({}) as never,
      runWithTenantRls: async (_pool, tenantId, fn) => {
        rlsInvocations.push(tenantId);
        return fn();
      },
      getUserMembershipForTenant: async (email, tenantId) =>
        email === 'admin@bistro.local' && tenantId === 77
          ? ({
              id: 1,
              tenantId: 77,
              branchId: 1,
              userUid: 'u1',
              email,
              role: 'restaurant_admin',
              pinSalt: '',
              pinHash: '',
              permissionsJson: {},
              isActive: true,
              createdAt: new Date(),
            } as never)
          : null,
      verifySessionToken: createFakeSessionPort().verifySessionToken as never,
      isSessionTokenRevoked: async () => false,
    });

    const app = express();
    app.use(express.json());
    app.use(rlsMiddleware);
    app.get('/api/staff/ping', (_req, res) => res.json({ ok: true }));

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    try {
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/staff/ping?tenantId=77`, {
        headers: { Authorization: 'Bearer fake-staff-token:admin@bistro.local' },
      });
      assert.equal(res.status, 200);
      assert.deepEqual(rlsInvocations, [77]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    const safe = serializeSafeTenant({
      id: 77,
      name: 'Bistró',
      slug: 'bistro',
      city: 'Córdoba',
      status: 'active',
      plan: 'Pro',
      subscriptionStatus: 'active',
      billingCycle: 'monthly',
      trialEndsAt: null,
      currentPeriodStartsAt: null,
      currentPeriodEndsAt: null,
      graceEndsAt: null,
      autoRenew: true,
      billingEmail: 'admin@bistro.local',
      currency: 'ARS',
      appVersion: '1.0.0',
      aiOverrideJson: null,
      aiUsageMonth: '',
      aiUsageCount: 0,
      aiInputTokens: 0,
      aiOutputTokens: 0,
      aiTotalTokens: 0,
      lastLoginAt: null,
      lastLoginEmail: '',
      onboardingStep: 1,
      onboardingCompleted: false,
      aiTone: '',
      mercadoPagoEnabled: true,
      mercadoPagoAccount: 'mp-acc',
      mercadoPagoLink: '',
      mercadoPagoAccessToken: 'APP_USR-SECRET-TOKEN',
      mercadoPagoWebhookSecret: 'mp-webhook-secret',
      transferAlias: '',
      transferCbu: '',
      transferBankName: '',
      googleMapsReviewUrl: '',
      feedbackPromptEnabled: true,
      publicBookingEnabled: true,
      avgTurnMinutes: 35,
      deliveryEnabled: true,
      pickupEnabled: true,
      deliveryFeeCents: 0,
      freeDeliveryAboveCents: 0,
      deliveryMinOrderCents: 0,
      deliveryEtaMinutes: 40,
      deliveryZonesJson: [],
      pedidosYaEnabled: false,
      rappiEnabled: false,
      aggregatorWebhookSecret: 'agg-secret-123',
      loyaltyEnabled: false,
      loyaltyPointsPer1000Pesos: 10,
      loyaltyPesosPerPoint: 25,
      whatsappEnabled: true,
      whatsappPhoneNumberId: '123456',
      whatsappAccessToken: 'EAA-WA-SECRET',
      printerConfigJson: {},
      themePaletteJson: {},
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    } as never);

    const record = safe as unknown as Record<string, unknown>;
    assert.equal(record.mercadoPagoAccessToken, undefined);
    assert.equal(record.mercadoPagoWebhookSecret, undefined);
    assert.equal(record.aggregatorWebhookSecret, undefined);
    assert.equal(record.whatsappAccessToken, undefined);
    assert.equal(safe.hasMercadoPagoApiToken, true);
    assert.equal(safe.hasMercadoPagoWebhookSecret, true);
    assert.equal(safe.hasAggregatorWebhookSecret, true);
    assert.equal(safe.hasWhatsappAccessToken, true);
  });

  test('createStaffRouter delegates workspace and order transitions and broadcasts realtime rooms', async () => {
    const { hub, events } = createFakeRealtimeHub();
    const staffOps: Partial<StaffOperationsPort> = {
      getTenantWorkspace: (async (tenantId: number) => {
        assert.equal(tenantId, 77);
        return { tenant: { id: 77, name: 'Bistró Centro' }, tables: [], orders: [] };
      }) as unknown as StaffOperationsPort['getTenantWorkspace'],
      transitionOrderStatus: (async (
        actor: { tenantId: number },
        orderId: number,
        status: string,
      ) => {
        assert.equal(actor.tenantId, 77);
        assert.equal(orderId, 44);
        assert.equal(status, 'Accepted');
        return {
          id: 44,
          tenantId: 77,
          qrSessionId: 'qr-sess-44',
          status: 'Accepted',
          tableCode: 'M-04',
        };
      }) as unknown as StaffOperationsPort['transitionOrderStatus'],
    };

    const staffDeps = {
      staffOps,
      shifts: {},
      printer: {},
      rls: {},
      session: createFakeSessionPort(),
      realtime: hub,
      http: createFakeHttpGuards(),
    } as unknown as StaffRouterDeps;

    await withTestApp(createStaffRouter(staffDeps), async (baseUrl) => {
      const wsRes = await fetch(`${baseUrl}/api/staff/workspace`);
      assert.equal(wsRes.status, 200);
      const wsBody = (await wsRes.json()) as { tenant: { id: number; name: string } };
      assert.equal(wsBody.tenant.id, 77);

      const patchRes = await fetch(`${baseUrl}/api/staff/orders/44/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Accepted' }),
      });
      assert.equal(patchRes.status, 200);
      const patchBody = (await patchRes.json()) as { order: { id: number; status: string } };
      assert.equal(patchBody.order.id, 44);
      assert.equal(patchBody.order.status, 'Accepted');
      assert.equal(events.length, 3);
      assert.deepEqual(
        events.map((e) => [e.room, e.event]),
        [
          ['tenant:77', 'order:status_changed'],
          ['table:qr-sess-44', 'order:status_changed'],
          ['tenant:77', 'menu:updated'],
        ],
      );
    });
  });

  test('createWebhooksRouter wraps MP webhook ingestion inside RlsRunnerPort, emits realtime events, and returns 410 for discontinued aggregators', async () => {
    const { hub, events } = createFakeRealtimeHub();
    const rlsCalls: number[] = [];

    const rls: RlsRunnerPort = {
      runWithTenantRls: async (tenantId, fn) => {
        rlsCalls.push(tenantId);
        return fn();
      },
      runWithGlobalRls: async (fn) => fn(),
    };

    const webhooksRepo: WebhooksRepositoryPort = {
      processMercadoPagoWebhook: (async ({
        tenantId,
        queryDataId,
      }: {
        tenantId: number;
        queryDataId?: string;
      }) => {
        assert.equal(tenantId, 55);
        assert.equal(queryDataId, 'mp-pay-900');
        return {
          ok: true,
          reconciled: {
            intent: {
              id: 301,
              qrSessionId: 'qr-55-1',
              status: 'approved',
            },
          },
        };
      }) as unknown as WebhooksRepositoryPort['processMercadoPagoWebhook'],
      processSaasMpWebhook: (async () => ({ ok: true, tenantId: 55 })) as unknown as WebhooksRepositoryPort['processSaasMpWebhook'],
    };

    const webhookDeps: WebhooksRouterDeps = {
      webhooksRepo,
      rls,
      realtime: hub,
      http: createFakeHttpGuards(),
    };

    await withTestApp(createWebhooksRouter(webhookDeps), async (baseUrl) => {
      const mpRes = await fetch(`${baseUrl}/api/webhooks/mercadopago/55?data.id=mp-pay-900`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'payment' }),
      });
      assert.equal(mpRes.status, 200);

      const aggRes = await fetch(`${baseUrl}/api/webhooks/aggregators/55/pedidosya`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ externalId: 'peya-1' }),
      });
      assert.equal(aggRes.status, 410);
      const aggJson = (await aggRes.json()) as { error?: string };
      assert.match(aggJson.error || '', /descontinuada/i);
      assert.deepEqual(rlsCalls, [55]);
      assert.deepEqual(
        events.map((e) => [e.room, e.event]),
        [
          ['tenant:55', 'qr_payment:approved'],
          ['table:qr-55-1', 'qr_payment:approved'],
          ['tenant:55', 'cash:updated'],
        ],
      );
    });
  });

  test('createMessagingService validates recipients and logs simulated deliveries via MessagingStorePort', async () => {
    const loggedEntries: Array<{
      id: number;
      channel: 'email' | 'whatsapp';
      recipient: string;
      status: 'sent' | 'simulated' | 'failed';
    }> = [];

    const store: MessagingStorePort = {
      getGlobalSettings: async () => null,
      getTenantWhatsappConfig: async () => null,
      logDelivery: async (entry) => {
        const id = loggedEntries.length + 1;
        loggedEntries.push({
          id,
          channel: entry.channel,
          recipient: entry.recipient,
          status: entry.status,
        });
        return {
          id,
          providerMessageId: entry.providerMessageId,
          errorMessage: entry.errorMessage,
        };
      },
    };

    const messaging = createMessagingService(store);

    const invalidEmailRes = await messaging.dispatchTransactionalEmail({
      tenantId: 12,
      to: 'invalid-email',
      subject: 'Test',
      text: 'Hola',
    });
    assert.equal(invalidEmailRes.status, 'failed');

    const simulatedEmailRes = await messaging.dispatchTransactionalEmail({
      tenantId: 12,
      to: 'dueno@bistro.com.ar',
      subject: 'Bienvenido a SIBERICA',
      text: 'Tu local está listo.',
    });
    assert.equal(simulatedEmailRes.status, 'simulated');

    const simulatedWaRes = await messaging.dispatchWhatsAppMessage({
      tenantId: 12,
      toPhone: '3515550199',
      body: 'Tu mesa está lista.',
    });
    assert.equal(simulatedWaRes.status, 'simulated');
    assert.equal(loggedEntries.length, 3);
    assert.equal(loggedEntries[2]?.channel, 'whatsapp');
  });

  test('Security & Production Hardening: AES-256-GCM secrets, ARCA CbtesAsoc XML, and WhatsApp Cloud templates', () => {
    const customKey = 'SibericaProdEncryptionKey_2026_Test!';
    const rawPem = '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqh\n-----END PRIVATE KEY-----';
    const cipher1 = encryptSecret(rawPem, customKey);
    const cipher2 = encryptSecret(rawPem, customKey);

    assert.ok(isEncryptedSecret(cipher1));
    assert.notEqual(cipher1, rawPem);
    assert.notEqual(cipher1, cipher2); // random 96-bit IV per encryption
    assert.equal(encryptSecret(cipher1, customKey), cipher1); // idempotent no double-encryption
    assert.equal(decryptSecret(cipher1, customKey), rawPem);
    assert.equal(decryptSecret('legacy-plaintext-secret', customKey), 'legacy-plaintext-secret');
    assert.equal(encryptSecret('   ', customKey), '');

    assert.throws(() => decryptSecret(cipher1, 'WrongKey_12345678'));
    const tampered = `${cipher1.slice(0, -3)}XYZ`;
    assert.throws(() => decryptSecret(tampered, customKey));

    // ARCA Credit Note CbtesAsoc XML enforcement
    assert.throws(() => buildCbtesAsocXml(8, '30712345679'));
    const ncSoap = buildFecaeSolicitarXml({
      token: 'wsaa-tok',
      sign: 'wsaa-sig',
      cuitDigits: '30712345679',
      ptoVta: 4,
      cbteTipo: 8, // Nota de Crédito B
      nextCbte: 19,
      docTipo: 96,
      docNro: '34567890',
      condicionIvaReceptor: 5,
      cbteFch: '20260405',
      impTotal: '12100.00',
      impNeto: '10000.00',
      impIva: '2100.00',
      vatAmountCents: 210000,
      vatRate: 21,
      associatedInvoice: {
        invoiceType: 'Factura B',
        pointOfSale: '0004',
        invoiceNumber: '0004-00000127',
        issueDate: '2026-04-01T15:00:00.000Z',
        cuit: '30-71234567-9',
      },
    });
    assert.match(ncSoap, /<ar:CbtesAsoc>/);
    assert.match(ncSoap, /<ar:Tipo>6<\/ar:Tipo>/);
    assert.match(ncSoap, /<ar:PtoVta>4<\/ar:PtoVta>/);
    assert.match(ncSoap, /<ar:Nro>127<\/ar:Nro>/);
    assert.match(ncSoap, /<ar:Cuit>30712345679<\/ar:Cuit>/);
    assert.ok(ncSoap.indexOf('<ar:CbtesAsoc>') < ncSoap.indexOf('<ar:Iva>'));

    // WhatsApp Cloud API approved template payload
    const tplPayload = buildWhatsAppCloudPayload('5493515550199', 'Fallback text', {
      name: 'siberica_reserva_recordatorio',
      languageCode: 'es_AR',
      bodyParameters: ['Lucía', 'Bistró Güemes', '21:30', '4', 'M-05'],
    });
    assert.equal(tplPayload.type, 'template');
    assert.equal(tplPayload.template?.name, 'siberica_reserva_recordatorio');
    assert.equal(tplPayload.template?.language.code, 'es_AR');
    assert.equal(tplPayload.template?.components?.[0]?.parameters.length, 5);

    const textPayload = buildWhatsAppCloudPayload('5493515550199', 'Hola mesa 4');
    assert.equal(textPayload.type, 'text');
    assert.equal(textPayload.text?.body, 'Hola mesa 4');
  });
});

describe('Clean Architecture Boundary Guardrails', () => {
  const rootDir = process.cwd();

  function walkTsFiles(dir: string): string[] {
    const results: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        results.push(...walkTsFiles(fullPath));
      } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
        results.push(fullPath);
      }
    }
    return results;
  }

  test('server.ts remains a thin bootstrap shell without SQL or route handlers', () => {
    const serverSrc = fs.readFileSync(path.join(rootDir, 'server.ts'), 'utf8');
    const lineCount = serverSrc.split('\n').length;
    assert.ok(lineCount <= 120, `Expected server.ts <= 120 lines, got ${lineCount}`);
    assert.doesNotMatch(serverSrc, /drizzle-orm/);
    assert.doesNotMatch(serverSrc, /\bapp\.(get|post|put|patch|delete)\s*\(/);
  });

  test('repository barrels do not hold inline Drizzle queries', () => {
    for (const rel of ['src/db/repository.ts', 'src/db/blocksRepository.ts']) {
      const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
      assert.doesNotMatch(src, /drizzle-orm/, `${rel} must remain a pure barrel export`);
      assert.doesNotMatch(src, /from\s+['"]\.\/index\.ts['"]/, `${rel} must not import db instance`);
    }
  });

  test('server/routes modules contain zero runtime DB/ORM imports (DIP enforced)', () => {
    const routeFiles = walkTsFiles(path.join(rootDir, 'server', 'routes'));
    assert.ok(routeFiles.length >= 6);
    const forbiddenTarget = /(drizzle-orm|['"]pg['"]|src\/db\/(index|schema|repository|blocksRepository))/;
    for (const filePath of routeFiles) {
      const src = fs.readFileSync(filePath, 'utf8');
      const importStatements = src.match(/^import\b[\s\S]*?\bfrom\s+['"][^'"]+['"]\s*;/gm) || [];
      for (const stmt of importStatements) {
        if (forbiddenTarget.test(stmt)) {
          assert.match(
            stmt,
            /^import\s+type\b/,
            `Runtime DB import forbidden in route ${path.relative(rootDir, filePath)}: ${stmt}`,
          );
        }
      }
    }
  });

  test('admin UI modules exist cleanly under src/components/admin/ & consolidated tabs', () => {
    for (const file of [
      'AdminMenuTab.tsx',
      'AdminTablesTab.tsx',
      'AdminQrOrdersTab.tsx',
      'AdminStaffTab.tsx',
      'AdminSubscriptionTab.tsx',
      'AdminAuditLogsTab.tsx',
      'AdminDishEditModal.tsx',
      'AdminAiMenuImporterModal.tsx',
      'AdminStaffSecurityModals.tsx',
      'ComboGroupsEditor.tsx',
      'DishVariantsModifiersEditor.tsx',
    ]) {
      assert.ok(
        fs.existsSync(path.join(rootDir, 'src', 'components', 'admin', file)),
        `Missing modular admin component ${file}`,
      );
    }
    assert.ok(
      fs.existsSync(path.join(rootDir, 'src', 'components', 'AdminReservationsReputationTab.tsx')),
      'Missing unified AdminReservationsReputationTab.tsx',
    );
  });

  test('ownerRoutes composes modular SRP sub-routers and updateTenantStatus serializes safe tenant', () => {
    const ownerComposer = fs.readFileSync(
      path.join(rootDir, 'server', 'routes', 'ownerRoutes.ts'),
      'utf8',
    );
    assert.ok(ownerComposer.split('\n').length <= 30, 'ownerRoutes.ts should remain a thin SRP composer');
    for (const file of [
      'ownerAuthRoutes.ts',
      'ownerTenantsRoutes.ts',
      'ownerBillingRoutes.ts',
      'ownerSettingsMaintenanceRoutes.ts',
    ]) {
      assert.ok(
        fs.existsSync(path.join(rootDir, 'server', 'routes', 'owner', file)),
        `Missing modular owner route module ${file}`,
      );
    }

    const saasRepoSrc = fs.readFileSync(
      path.join(rootDir, 'src', 'db', 'repositories', 'saasAndOwner.ts'),
      'utf8',
    );
    const statusMatch = saasRepoSrc.match(/export async function updateTenantStatus[\s\S]*?return\s+([^;]+);/);
    assert.ok(statusMatch, 'updateTenantStatus must exist');
    assert.match(statusMatch[1], /^serializeSafeTenant\(/, 'updateTenantStatus must return serializeSafeTenant(updated)');
  });
});
