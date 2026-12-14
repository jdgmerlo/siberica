import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import 'dotenv/config';
import express from 'express';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { createPool, db } from '../src/db/index.ts';
import { runAutoDatabaseMigrations } from '../src/db/migrations.ts';
import {
  NULLABLE_TENANT_RLS_TABLES,
  STRICT_TENANT_RLS_TABLES,
  ensurePostgresRlsPolicies,
  rlsTxStorage,
  runWithGlobalRls,
  runWithTenantRls,
} from '../src/db/rls.ts';
import {
  categories,
  fiscalConfigs,
  invoices,
  orders,
  products,
  tenants,
  users,
} from '../src/db/schema.ts';
import {
  createCategory,
  createInvoiceAndPayment,
  createOrderFromQR,
  createProduct,
  createTable,
  createTenantWithDefaults,
  getSaasSettings,
  openCashRegister,
  openOrResumeQRSession,
  upsertFiscalConfig,
} from '../src/db/repository.ts';
import { signRestaurantSessionToken } from '../server/authSession.ts';
import { importMenuFromUpload, syncAndRetrieveRagChunks } from '../server/ai.ts';
import { defaultServerContainer } from '../server/container.ts';
import { tenantRlsMiddleware } from '../server/httpContext.ts';
import { createAdminRouter } from '../server/routes/adminRoutes.ts';
import { createStaffRouter } from '../server/routes/staffRoutes.ts';
import type { SaasSettingsRecord } from '../src/types.ts';

const RUN_ID = crypto.randomUUID().slice(0, 6);
const OWNER_ACTOR = { uid: `sec2-owner-${RUN_ID}`, email: `sec2-owner-${RUN_ID}@restia.test` };
const ADMIN_A_EMAIL = `sec2-admin-a-${RUN_ID}@restia.test`;
const ADMIN_B_EMAIL = `sec2-admin-b-${RUN_ID}@restia.test`;
const PASS = 'Sec2PostgresRls_123!';

let tenantAId = 0;
let tenantBId = 0;
let adminAToken = '';
let orderAId = 0;
let orderBId = 0;
let invoiceAId = 0;
let invoiceBId = 0;

interface UnscopedCallEvent {
  method: string;
}

/**
 * Intercepts calls to global._activeDbHolder.db when rlsTxStorage is NOT active.
 * Measures whether DB operations inside a target callback execute inside runWithTenantRls
 * instead of touching the unscoped pool fallback.
 */
async function trackUnscopedDbCallsDuring<T>(fn: () => Promise<T>): Promise<{
  result: T;
  unscopedCalls: UnscopedCallEvent[];
}> {
  const holder = global._activeDbHolder;
  assert.ok(holder, 'Expected global._activeDbHolder to be initialized');
  const originalDb = holder.db;
  const unscopedCalls: UnscopedCallEvent[] = [];

  holder.db = new Proxy(originalDb, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, target);
      if (
        typeof value === 'function' &&
        ['select', 'insert', 'update', 'delete', 'transaction', 'execute'].includes(String(prop))
      ) {
        return (...args: unknown[]) => {
          if (!rlsTxStorage.getStore()) {
            unscopedCalls.push({ method: String(prop) });
          }
          return value.apply(target, args);
        };
      }
      if (typeof value === 'function') {
        return value.bind(target);
      }
      return value ?? Reflect.get(target, prop, receiver);
    },
  });

  try {
    const result = await fn();
    return { result, unscopedCalls };
  } finally {
    holder.db = originalDb;
  }
}

async function withFullRlsHttpServer(
  onTrackedAction: { current: ((phase: string) => void) | null },
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use(['/api/staff', '/api/admin'], tenantRlsMiddleware);

  // Use real staff & admin routers with tracking wrappers on handlers so we measure
  // unscoped DB calls AFTER requireStaffActor auth lookup finishes.
  const trackedRef = { unscopedCalls: [] as UnscopedCallEvent[], active: false };
  const holder = global._activeDbHolder!;
  const originalDb = holder.db;
  holder.db = new Proxy(originalDb, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (
        typeof value === 'function' &&
        ['select', 'insert', 'update', 'delete', 'transaction', 'execute'].includes(String(prop))
      ) {
        return (...args: unknown[]) => {
          if (trackedRef.active && !rlsTxStorage.getStore()) {
            trackedRef.unscopedCalls.push({ method: String(prop) });
          }
          return value.apply(target, args);
        };
      }
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });

  const adminDeps = {
    ...defaultServerContainer.adminRouterDeps,
    http: {
      ...defaultServerContainer.adminRouterDeps.http,
      async requireStaffActor(
        req: express.Request,
        allowedRoles: Array<'waiter' | 'kitchen' | 'restaurant_admin'>,
      ) {
        const actor = await defaultServerContainer.adminRouterDeps.http.requireStaffActor(
          req,
          allowedRoles,
        );
        trackedRef.unscopedCalls = [];
        trackedRef.active = true;
        onTrackedAction.current?.(req.path);
        return actor;
      },
    },
  };
  const staffDeps = {
    ...defaultServerContainer.staffRouterDeps,
    http: {
      ...defaultServerContainer.staffRouterDeps.http,
      async requireStaffActor(
        req: express.Request,
        allowedRoles: Array<'waiter' | 'kitchen' | 'restaurant_admin'>,
      ) {
        const actor = await defaultServerContainer.staffRouterDeps.http.requireStaffActor(
          req,
          allowedRoles,
        );
        trackedRef.unscopedCalls = [];
        trackedRef.active = true;
        onTrackedAction.current?.(req.path);
        return actor;
      },
    },
  };

  app.use((_req, res, next) => {
    res.once('finish', () => {
      trackedRef.active = false;
    });
    next();
  });
  app.use(createStaffRouter(staffDeps));
  app.use(createAdminRouter(adminDeps));

  // Attach getter for tests via header-free helper on request? Instead expose small test inspection helper via closure
  (onTrackedAction as unknown as { readUnscoped: () => UnscopedCallEvent[] }).readUnscoped = () => [
    ...trackedRef.unscopedCalls,
  ];

  const server = http.createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    holder.db = originalDb;
    server.close();
    throw new Error('Failed to bind test HTTP server.');
  }
  try {
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    trackedRef.active = false;
    holder.db = originalDb;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Bloque 2 Security Tests: PostgreSQL Isolation, RLS & Nesting', () => {
  const createdTenantIds: number[] = [];
  const createdUserEmails = [ADMIN_A_EMAIL, ADMIN_B_EMAIL];

  before(async () => {
    await runAutoDatabaseMigrations();

    const provA = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Sec2 Resto A ${RUN_ID}`,
      city: 'Buenos Aires',
      plan: 'Enterprise',
      adminEmail: ADMIN_A_EMAIL,
      adminPassword: PASS,
    });
    const provB = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Sec2 Resto B ${RUN_ID}`,
      city: 'Córdoba',
      plan: 'Enterprise',
      adminEmail: ADMIN_B_EMAIL,
      adminPassword: PASS,
    });
    tenantAId = provA.tenant.id;
    tenantBId = provB.tenant.id;
    createdTenantIds.push(tenantAId, tenantBId);

    const adminA = {
      uid: `sec2-admA-${RUN_ID}`,
      email: ADMIN_A_EMAIL,
      role: 'restaurant_admin' as const,
      tenantId: tenantAId,
    };
    const adminB = {
      uid: `sec2-admB-${RUN_ID}`,
      email: ADMIN_B_EMAIL,
      role: 'restaurant_admin' as const,
      tenantId: tenantBId,
    };

    adminAToken = signRestaurantSessionToken({
      uid: adminA.uid,
      email: ADMIN_A_EMAIL,
      displayName: 'Admin A',
    });

    await upsertFiscalConfig(adminA, {
      legalName: `SRL A ${RUN_ID}`,
      cuit: '30711111119',
      taxCondition: 'Responsable Inscripto',
      pointOfSale: '0001',
      emissionMode: 'internal',
      defaultVatRate: 21,
      allowInvoiceWithoutOpenRegister: true,
    });
    await upsertFiscalConfig(adminB, {
      legalName: `SRL B ${RUN_ID}`,
      cuit: '30722222229',
      taxCondition: 'Responsable Inscripto',
      pointOfSale: '0002',
      emissionMode: 'internal',
      defaultVatRate: 21,
      allowInvoiceWithoutOpenRegister: true,
    });

    await openCashRegister(adminA, { branchId: provA.branch.id, openingAmountPesos: 1000 });
    await openCashRegister(adminB, { branchId: provB.branch.id, openingAmountPesos: 1000 });

    const catA = await createCategory(adminA, 'Principales A');
    const prodA = await createProduct(adminA, {
      categoryId: catA.id,
      name: `Bife A ${RUN_ID}`,
      description: 'Bife jugoso',
      pricePesos: 12000,
      ingredients: ['Carne'],
      allergens: [],
      prepMinutes: 15,
    });
    const tableA = await createTable(adminA, {
      diningRoomId: provA.room.id,
      code: 'A-1',
      seats: 4,
    });
    const qrA = await openOrResumeQRSession(tableA.qrToken);
    const ordA = await createOrderFromQR(
      qrA.session.id,
      `sec2-ordA-${RUN_ID}`,
      [{ productId: prodA.id, quantity: 1 }],
      '',
    );
    orderAId = ordA.order.id;

    const catB = await createCategory(adminB, 'Principales B');
    const prodB = await createProduct(adminB, {
      categoryId: catB.id,
      name: `Pasta B ${RUN_ID}`,
      description: 'Pasta artesanal',
      pricePesos: 9500,
      ingredients: ['Harina'],
      allergens: ['Gluten'],
      prepMinutes: 12,
    });
    const tableB = await createTable(adminB, {
      diningRoomId: provB.room.id,
      code: 'B-1',
      seats: 4,
    });
    const qrB = await openOrResumeQRSession(tableB.qrToken);
    const ordB = await createOrderFromQR(
      qrB.session.id,
      `sec2-ordB-${RUN_ID}`,
      [{ productId: prodB.id, quantity: 1 }],
      '',
    );
    orderBId = ordB.order.id;

    assert.ok(orderAId > 0 && orderBId > 0, 'Expected real order IDs for Tenant A & Tenant B');

    const invA = await createInvoiceAndPayment(adminA, {
      orderId: orderAId,
      invoiceType: 'Ticket X',
      paymentMethod: 'cash',
      subtotalPesos: 12000,
    });
    invoiceAId = invA.id;

    const invB = await createInvoiceAndPayment(adminB, {
      orderId: orderBId,
      invoiceType: 'Ticket X',
      paymentMethod: 'cash',
      subtotalPesos: 9500,
    });
    invoiceBId = invB.id;
  });

  after(async () => {
    if (createdTenantIds.length > 0) {
      await db.delete(tenants).where(inArray(tenants.id, createdTenantIds));
    }
    await db.delete(users).where(inArray(users.email, createdUserEmails));
    await createPool().end();
  });

  test('2.1 Strict PostgreSQL RLS isolates SELECT/UPDATE/DELETE/INSERT across tenants without WHERE tenantId', async () => {
    const pool = createPool();
    await runWithTenantRls(pool, tenantAId, async () => {
      const visibleInvoices = await db.select({ id: invoices.id, tenantId: invoices.tenantId }).from(invoices);
      assert.ok(visibleInvoices.length >= 1);
      assert.ok(visibleInvoices.every((row) => row.tenantId === tenantAId));
      assert.equal(
        visibleInvoices.some((row) => row.id === invoiceBId || row.tenantId === tenantBId),
        false,
      );

      const visibleOrders = await db.select({ id: orders.id, tenantId: orders.tenantId }).from(orders);
      assert.ok(visibleOrders.every((row) => row.tenantId === tenantAId));

      const visibleFiscal = await db
        .select({ id: fiscalConfigs.id, tenantId: fiscalConfigs.tenantId })
        .from(fiscalConfigs);
      assert.ok(visibleFiscal.every((row) => row.tenantId === tenantAId));

      const updatedOther = await db
        .update(invoices)
        .set({ notes: 'hacked-cross-tenant' })
        .where(eq(invoices.id, invoiceBId))
        .returning({ id: invoices.id });
      assert.equal(updatedOther.length, 0);

      const deletedOther = await db
        .delete(orders)
        .where(eq(orders.id, orderBId))
        .returning({ id: orders.id });
      assert.equal(deletedOther.length, 0);
    });

    // Cross-tenant INSERT with Tenant B's tenantId inside Tenant A's RLS context MUST fail
    await assert.rejects(
      () =>
        runWithTenantRls(pool, tenantAId, async () => {
          await db.insert(categories).values({
            tenantId: tenantBId,
            name: `RogueCat_${RUN_ID}`,
            sortOrder: 99,
          });
        }),
      (err: unknown) => {
        const e = err as { message?: string; cause?: { code?: string; message?: string } };
        return (
          e?.cause?.code === '42501' ||
          /row-level security policy/i.test(`${e?.message || ''} ${e?.cause?.message || ''}`)
        );
      },
    );
  });

  test('2.2 Connection pool reuse resets role and RLS GUCs cleanly after commit and rollback', async () => {
    const pool = createPool();
    await runWithTenantRls(pool, tenantAId, async () => {
      const [row] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, tenantAId));
      assert.equal(row?.id, tenantAId);
    });

    await assert.rejects(
      () =>
        runWithTenantRls(pool, tenantAId, async () => {
          throw new Error('Intentional rollback test');
        }),
      /Intentional rollback test/,
    );

    const rawClient = await pool.connect();
    try {
      const state = await rawClient.query<{
        usr: string;
        bypass: string | null;
        tid: string | null;
      }>(`
        SELECT
          current_user AS usr,
          current_setting('app.rls_bypass', true) AS bypass,
          current_setting('app.current_tenant_id', true) AS tid
      `);
      assert.notEqual(state.rows[0]?.usr, 'siberica_rls_runtime');
      assert.notEqual(state.rows[0]?.bypass, 'off');
      assert.ok(!state.rows[0]?.tid);
    } finally {
      rawClient.release();
    }

    await runWithTenantRls(pool, tenantBId, async () => {
      const rows = await db.select({ id: invoices.id, tenantId: invoices.tenantId }).from(invoices);
      assert.ok(rows.every((r) => r.tenantId === tenantBId));
      assert.equal(rows.some((r) => r.id === invoiceAId), false);
    });
  });

  test('2.3 Nested RLS contexts cannot leak Global bypass or switch tenant silently', async () => {
    const pool = createPool();

    // Case A: runWithGlobalRls -> nested runWithTenantRls(tenantAId) MUST enforce Tenant A RLS
    const fromGlobalToTenantA = await runWithGlobalRls(pool, async () => {
      return runWithTenantRls(pool, tenantAId, async () => {
        const meta = await db.execute(sql`
          SELECT
            current_user AS usr,
            current_setting('app.rls_bypass', true) AS bypass,
            current_setting('app.current_tenant_id', true) AS tid
        `);
        const rows = await db.select({ id: invoices.id, tenantId: invoices.tenantId }).from(invoices);
        return {
          meta: meta.rows[0] as { usr: string; bypass: string; tid: string },
          rows,
        };
      });
    });

    assert.equal(fromGlobalToTenantA.meta.bypass, 'off');
    assert.equal(fromGlobalToTenantA.meta.tid, String(tenantAId));
    assert.ok(fromGlobalToTenantA.rows.every((r) => r.tenantId === tenantAId));
    assert.equal(fromGlobalToTenantA.rows.some((r) => r.id === invoiceBId), false);

    // Case B: runWithTenantRls(tenantAId) -> nested runWithTenantRls(tenantBId) MUST isolate to Tenant B
    const fromAToB = await runWithTenantRls(pool, tenantAId, async () => {
      return runWithTenantRls(pool, tenantBId, async () => {
        const meta = await db.execute(sql`
          SELECT
            current_setting('app.rls_bypass', true) AS bypass,
            current_setting('app.current_tenant_id', true) AS tid
        `);
        const rows = await db.select({ id: invoices.id, tenantId: invoices.tenantId }).from(invoices);
        return {
          meta: meta.rows[0] as { bypass: string; tid: string },
          rows,
        };
      });
    });

    assert.equal(fromAToB.meta.bypass, 'off');
    assert.equal(fromAToB.meta.tid, String(tenantBId));
    assert.ok(fromAToB.rows.every((r) => r.tenantId === tenantBId));
    assert.equal(fromAToB.rows.some((r) => r.id === invoiceAId), false);

    // Case C: Escalation from tenant scope to global bypass MUST be rejected
    await assert.rejects(
      () =>
        runWithTenantRls(pool, tenantAId, async () => {
          return runWithGlobalRls(pool, async () => {
            return db.select({ id: invoices.id }).from(invoices);
          });
        }),
      /escalar|aislada|global/i,
    );
  });

  test('2.4 Previously bypassed HTTP routes & AI/Messaging/Cash DB phases enforce runWithTenantRls', async () => {
    const tracker = { current: null as ((phase: string) => void) | null } as {
      current: ((phase: string) => void) | null;
      readUnscoped?: () => UnscopedCallEvent[];
    };

    await withFullRlsHttpServer(tracker, async (baseUrl) => {
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminAToken}`,
        'x-tenant-id': String(tenantAId),
      };

      // 1. GET /api/admin/ai/analytics (was accidentally skipped by startsWith('/api/admin/ai/'))
      const analyticsRes = await fetch(`${baseUrl}/api/admin/ai/analytics?tenantId=${tenantAId}`, {
        headers,
      });
      assert.equal(analyticsRes.status, 200);
      assert.deepEqual(tracker.readUnscoped?.(), []);

      // 2. POST /api/admin/ai/import-menu/commit (was accidentally skipped by startsWith('/api/admin/ai/'))
      const commitRes = await fetch(`${baseUrl}/api/admin/ai/import-menu/commit?tenantId=${tenantAId}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ categories: [] }),
      });
      assert.equal(commitRes.status, 400);
      assert.deepEqual(tracker.readUnscoped?.(), []);

      // 3. POST /api/admin/cash/test-afip (runAfipConnectionTest DB queries must run inside runWithTenantRls)
      const afipRes = await fetch(`${baseUrl}/api/admin/cash/test-afip?tenantId=${tenantAId}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      });
      // Internal mode / missing cert returns error or connection result, either way ZERO unscoped DB calls allowed
      assert.ok(afipRes.status === 200 || afipRes.status === 400);
      assert.deepEqual(tracker.readUnscoped?.(), []);

      // 4. POST /api/admin/cash/invoices (attempting to invoice Tenant B's orderId must reject cleanly with 0 unscoped calls)
      const invCrossRes = await fetch(`${baseUrl}/api/admin/cash/invoices?tenantId=${tenantAId}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          orderId: orderBId,
          invoiceType: 'Ticket X',
          paymentMethod: 'cash',
          subtotalPesos: 9500,
        }),
      });
      assert.equal(invCrossRes.status, 400);
      assert.deepEqual(tracker.readUnscoped?.(), []);

      // Valid Ticket X for Tenant A executes with ZERO unscoped DB calls
      const invOkRes = await fetch(`${baseUrl}/api/admin/cash/invoices?tenantId=${tenantAId}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          invoiceType: 'Ticket X',
          paymentMethod: 'cash',
          subtotalPesos: 1500,
          tableCode: 'Mostrador',
        }),
      });
      assert.equal(invOkRes.status, 201);
      const invOkBody = (await invOkRes.json()) as { invoice: { id: number } };
      assert.deepEqual(tracker.readUnscoped?.(), []);

      // 5. POST /api/admin/cash/invoices/:id/send-digital (DB reads + message_deliveries + audit inside RLS)
      const sendDigitalRes = await fetch(
        `${baseUrl}/api/admin/cash/invoices/${invOkBody.invoice.id}/send-digital?tenantId=${tenantAId}`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            channel: 'email',
            recipient: `cliente-${RUN_ID}@restia.test`,
          }),
        },
      );
      assert.equal(sendDigitalRes.status, 201);
      assert.deepEqual(tracker.readUnscoped?.(), []);

      // 6. POST /api/admin/cash/invoices/:id/credit-note (must block Tenant B invoice & keep DB inside RLS)
      const cnCrossRes = await fetch(
        `${baseUrl}/api/admin/cash/invoices/${invoiceBId}/credit-note?tenantId=${tenantAId}`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ reason: 'Cross tenant test' }),
        },
      );
      assert.equal(cnCrossRes.status, 400);
      assert.deepEqual(tracker.readUnscoped?.(), []);

      const cnOkRes = await fetch(
        `${baseUrl}/api/admin/cash/invoices/${invOkBody.invoice.id}/credit-note?tenantId=${tenantAId}`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ reason: 'Devolución de prueba RLS' }),
        },
      );
      assert.equal(cnOkRes.status, 201);
      assert.deepEqual(tracker.readUnscoped?.(), []);

      // 7. POST /api/admin/messaging/test (DB entitlement + logDelivery must run inside RLS)
      const msgTestRes = await fetch(`${baseUrl}/api/admin/messaging/test?tenantId=${tenantAId}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          channel: 'email',
          recipient: `test-${RUN_ID}@restia.test`,
          message: 'Prueba RLS mensajería',
        }),
      });
      assert.equal(msgTestRes.status, 200);
      assert.deepEqual(tracker.readUnscoped?.(), []);

      // 8. POST /api/staff/print-escpos (already uses runWithTenantRls, verify stays 0 unscoped calls)
      const printRes = await fetch(`${baseUrl}/api/staff/print-escpos?tenantId=${tenantAId}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          station: 'kitchen',
          rawBase64: Buffer.from('TICKET DE PRUEBA').toString('base64'),
        }),
      });
      assert.ok(printRes.status === 400 || printRes.status === 502);
      assert.deepEqual(tracker.readUnscoped?.(), []);
    });

    // 9. server/ai.ts DB phases (`syncAndRetrieveRagChunks` + `importMenuFromUpload` DB gating) stay inside RLS
    const baseSettings = await getSaasSettings();
    const localLexicalSettings: SaasSettingsRecord = {
      ...baseSettings,
      aiEnabled: true,
      aiMode: 'local',
      localProvider: 'ollama',
      localBaseUrl: 'http://127.0.0.1:11434',
      localChatModel: 'qwen3.5:9b',
      localEmbeddingModel: 'lexical-rag-384',
      localRequestTimeoutMs: 15000,
    };

    const ragTrack = await trackUnscopedDbCallsDuring(() =>
      syncAndRetrieveRagChunks(
        localLexicalSettings,
        tenantAId,
        ['menu_product'],
        [{ entityType: 'menu_product', entityId: 'p1', contentText: 'Bife de chorizo $12000' }],
        'carne',
        3,
      ),
    );
    assert.equal(ragTrack.result.retrievedTexts.length, 1);
    assert.deepEqual(ragTrack.unscopedCalls, []);

    const importerTrack = await trackUnscopedDbCallsDuring(async () => {
      await assert.rejects(
        () =>
          importMenuFromUpload(tenantAId, {
            kind: 'csv_text',
            rawText: 'x',
          }),
        /Pegá el texto/i,
      );
    });
    assert.deepEqual(importerTrack.unscopedCalls, []);

    // Verify cleanup & that product/rag rows belong only to Tenant A
    await runWithTenantRls(createPool(), tenantBId, async () => {
      const catCheck = await db.select({ name: categories.name }).from(categories);
      assert.equal(catCheck.some((c) => c.name === 'Principales A'), false);
    });
  });

  test('2.5 Live DB tables enforce RLS and ensurePostgresRlsPolicies applies FORCE ROW LEVEL SECURITY when owner', async () => {
    const pool = createPool();
    const expectedTables = ['tenants', ...STRICT_TENANT_RLS_TABLES, ...NULLABLE_TENANT_RLS_TABLES];
    const rlsRes = await pool.query<{ tablename: string; rowsecurity: boolean }>(
      `SELECT tablename, rowsecurity
       FROM pg_tables
       WHERE schemaname = 'public' AND tablename = ANY($1::text[])`,
      [expectedTables],
    );
    assert.equal(rlsRes.rows.length, expectedTables.length);
    assert.ok(rlsRes.rows.every((r) => r.rowsecurity === true));

    // Verify with a fake owner client that ensurePostgresRlsPolicies executes FORCE ROW LEVEL SECURITY
    const executedSql: string[] = [];
    const fakePool = {
      async connect() {
        return {
          async query(sqlText: string, _params?: unknown[]) {
            executedSql.push(sqlText);
            if (sqlText.includes('is_member')) return { rows: [{ is_member: true }] };
            if (sqlText.includes('can_alter_tenants')) return { rows: [{ can_alter_tenants: true }] };
            return { rows: [] };
          },
          release() {},
        };
      },
    } as unknown as Parameters<typeof ensurePostgresRlsPolicies>[0];

    const status = await ensurePostgresRlsPolicies(fakePool, 'siberica_app', 'siberica_migration');
    assert.equal(status.policiesApplied, true);
    for (const tableName of expectedTables) {
      const forceMatch = executedSql.some((q) =>
        new RegExp(`ALTER TABLE (?:"${tableName}"|${tableName}) FORCE ROW LEVEL SECURITY`, 'i').test(q),
      );
      assert.equal(forceMatch, true, `Missing FORCE ROW LEVEL SECURITY on ${tableName}`);
    }
  });
});
