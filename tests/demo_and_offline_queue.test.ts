import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import 'dotenv/config';
import express from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import { runAutoDatabaseMigrations } from '../src/db/migrations.ts';
import {
  cashMovements,
  invoices,
  orders,
  passwordResetCodes,
  tenants,
  users,
} from '../src/db/schema.ts';
import {
  DEMO_SANDBOX_EMAIL,
  DEMO_SANDBOX_SLUG,
  adjustSimpleProductStock,
  changeUserPasswordByEmail,
  createCashMovement,
  createCategory,
  createInvoiceAndPayment,
  createManualOrder,
  createProduct,
  createTenantWithDefaults,
  getSimpleStockWorkspace,
  openCashRegister,
  requestPublicPasswordResetCode,
  startOrResumeLiveDemoSession,
  upsertFiscalConfig,
  upsertSimpleProductStock,
} from '../src/db/repository.ts';
import { defaultServerContainer } from '../server/container.ts';
import { createOwnerRouter } from '../server/routes/ownerRoutes.ts';
import { createPublicRouter } from '../server/routes/publicRoutes.ts';
import { ApiClientError, type ApiRequestOptions } from '../src/services/apiClient.ts';
import {
  enqueueOfflineOp,
  flushOfflineQueue,
  mergeOfflineQueueIntoOrders,
  readOfflineQueue,
  type StorageAdapter,
} from '../src/lib/offlineQueue.ts';
import type { Order } from '../src/types.ts';

function createMemoryStorage(): StorageAdapter {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, val) => {
      store.set(key, val);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe('Offline Sync Queue (FIFO, temp ID mapping & error isolation)', () => {
  test('merges optimistic offline order, status change and Ticket X payment, then flushes cleanly across network drop', async () => {
    const storage = createMemoryStorage();
    const tenantId = 77;
    const tempOrderId = -9001;
    const nowIso = '2026-12-11T22:00:00.000Z';

    const optimisticOrder: Order = {
      id: tempOrderId,
      tenantId,
      branchId: 1,
      tableId: 10,
      tableCode: 'M-01',
      qrSessionId: 'offline-sess-M-01',
      idempotencyKey: 'off-manual-9001',
      orderChannel: 'dine_in',
      status: 'Accepted',
      paymentStatus: 'unpaid',
      itemsJson: [
        {
          id: 'it-1',
          productId: 50,
          productName: 'Milanesa Napolitana',
          station: 'kitchen',
          unitPriceCents: 1500000,
          variantName: null,
          modifiersSummary: [],
          quantity: 1,
          lineTotalCents: 1500000,
          notes: '',
        },
      ],
      totalCents: 1500000,
      customerNotes: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    enqueueOfflineOp(
      {
        tenantId,
        kind: 'manual_order',
        label: 'Pedido Mesa M-01',
        payload: {
          tempOrderId,
          idempotencyKey: 'off-manual-9001',
          tableId: 10,
          tableCode: 'M-01',
          isCounter: false,
          items: [{ productId: 50, quantity: 1 }],
          customerNotes: '',
          autoAccept: true,
          optimisticOrder,
        },
      },
      storage,
    );

    enqueueOfflineOp(
      {
        tenantId,
        kind: 'order_status',
        label: 'Cocina -> En preparación',
        payload: {
          orderId: tempOrderId,
          targetStatus: 'InPreparation',
        },
      },
      storage,
    );

    enqueueOfflineOp(
      {
        tenantId,
        kind: 'cash_invoice',
        label: 'Ticket X Mesa M-01',
        payload: {
          clientOpId: 'inv-off-9001',
          registerId: 3,
          orderId: tempOrderId,
          orderIds: [tempOrderId],
          markOrdersPaid: true,
          tableCode: 'Mesa M-01',
          invoiceType: 'Ticket X',
          paymentMethod: 'cash',
          subtotalPesos: 15000,
        },
      },
      storage,
    );

    const merged = mergeOfflineQueueIntoOrders([], tenantId, storage);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].id, tempOrderId);
    assert.equal(merged[0].status, 'InPreparation');
    assert.equal(merged[0].paymentStatus, 'paid');

    // Attempt 1: manual_order succeeds (maps -9001 -> 555), order_status drops with network TypeError
    const callsAttempt1: Array<{ path: string; body: Record<string, unknown> }> = [];
    let callIdx = 0;
    const res1 = await flushOfflineQueue({
      tenantId,
      authToken: 'tok-test',
      storage,
      requester: async <T>(path: string, options?: ApiRequestOptions): Promise<T> => {
        callIdx += 1;
        callsAttempt1.push({ path, body: (options?.body || {}) as Record<string, unknown> });
        if (callIdx === 1) {
          return { order: { ...optimisticOrder, id: 555 } } as T;
        }
        throw new TypeError('Failed to fetch');
      },
    });

    assert.equal(res1.syncedCount, 1);
    assert.equal(res1.abortedOffline, true);
    assert.equal(res1.remainingCount, 2);
    const remainingAfterDrop = readOfflineQueue(tenantId, storage);
    assert.equal(remainingAfterDrop[0].status, 'pending');
    assert.equal(remainingAfterDrop[1].status, 'pending');

    // Attempt 2: connection restored -> resolves -9001 to 555 on both order_status and cash_invoice
    const callsAttempt2: Array<{ path: string; body: Record<string, unknown> }> = [];
    const res2 = await flushOfflineQueue({
      tenantId,
      authToken: 'tok-test',
      storage,
      requester: async <T>(path: string, options?: ApiRequestOptions): Promise<T> => {
        callsAttempt2.push({ path, body: (options?.body || {}) as Record<string, unknown> });
        return {} as T;
      },
    });

    assert.equal(res2.syncedCount, 2);
    assert.equal(res2.abortedOffline, false);
    assert.equal(res2.remainingCount, 0);
    assert.equal(callsAttempt2[0].path, '/api/staff/orders/555/status');
    assert.equal(callsAttempt2[0].body.status, 'InPreparation');
    assert.equal(callsAttempt2[1].path, '/api/admin/cash/invoices');
    assert.equal(callsAttempt2[1].body.orderId, 555);
    assert.deepEqual(callsAttempt2[1].body.orderIds, [555]);
    assert.equal(callsAttempt2[1].body.clientOpId, 'inv-off-9001');
  });

  test('marks non-network 4xx errors as failed instead of stalling subsequent queued operations', async () => {
    const storage = createMemoryStorage();
    const tenantId = 78;

    enqueueOfflineOp(
      {
        tenantId,
        kind: 'table_status',
        label: 'Mesa invalida',
        payload: { tableId: 9999, tableCode: 'M-99', status: 'occupied' },
      },
      storage,
    );
    enqueueOfflineOp(
      {
        tenantId,
        kind: 'cash_movement',
        label: 'Ingreso efectivo',
        payload: {
          clientOpId: 'mov-ok-1',
          registerId: 1,
          type: 'income',
          category: 'otros',
          paymentMethod: 'cash',
          amountPesos: 1200,
          description: 'Cambio inicial',
        },
      },
      storage,
    );

    const res = await flushOfflineQueue({
      tenantId,
      authToken: 'tok-test',
      storage,
      requester: async <T>(path: string): Promise<T> => {
        if (path.includes('/tables/9999/')) {
          throw new ApiClientError('Mesa inexistente.', 404);
        }
        return {} as T;
      },
    });

    assert.equal(res.failedCount, 1);
    assert.equal(res.syncedCount, 1);
    const left = readOfflineQueue(tenantId, storage);
    assert.equal(left.length, 1);
    assert.equal(left[0].status, 'failed');
    assert.equal(left[0].lastError, 'Mesa inexistente.');
  });
});

describe('Demo en Vivo Sandbox & Backend Idempotency Tests', () => {
  const RUN_ID = crypto.randomUUID().slice(0, 6);
  const ADMIN_EMAIL = `idemp-admin-${RUN_ID}@siberica.test`;
  const PASS = 'IdempTest_123!';
  const createdTenantIds: number[] = [];

  before(async () => {
    await runAutoDatabaseMigrations();
  });

  after(async () => {
    try {
      for (const tid of createdTenantIds) {
        await db.delete(tenants).where(eq(tenants.id, tid));
      }
      await db.delete(users).where(eq(users.email, ADMIN_EMAIL));
    } catch {
      // ignore cleanup failures
    }
  });

  test('POST /api/public/demo-session provisions idempotently, restricts owner access & guards demo credentials/AFIP', async () => {
    const app = express();
    app.use(express.json());
    app.use(createPublicRouter(defaultServerContainer.publicRouterDeps));
    app.use(createOwnerRouter(defaultServerContainer.ownerRouterDeps));

    const server = http.createServer(app);
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const r1 = await fetch(`${baseUrl}/api/public/demo-session`, {
        method: 'POST',
        headers: { 'X-Requested-With': 'SIBERICA' },
      });
      assert.equal(r1.status, 200);
      const setCookie = r1.headers.get('set-cookie') || '';
      assert.match(setCookie, /HttpOnly/i);
      const d1 = await r1.json();
      assert.ok(d1.token);
      assert.equal(d1.tenant.slug, DEMO_SANDBOX_SLUG);
      assert.equal(d1.user.email, DEMO_SANDBOX_EMAIL);
      assert.ok(d1.demoQrToken);

      const r2 = await fetch(`${baseUrl}/api/public/demo-session`, {
        method: 'POST',
        headers: { 'X-Requested-With': 'SIBERICA' },
      });
      assert.equal(r2.status, 200);
      const d2 = await r2.json();
      assert.equal(d2.tenant.id, d1.tenant.id);
      assert.equal(d2.user.uid, d1.user.uid);

      // Demo staff token MUST be denied on Owner endpoints
      const ownerRes = await fetch(`${baseUrl}/api/owner/overview`, {
        headers: { Authorization: `Bearer ${d1.token}` },
      });
      assert.ok(ownerRes.status === 401 || ownerRes.status === 403);

      // Demo user cannot generate reset codes or change password
      const resetRes = await requestPublicPasswordResetCode(DEMO_SANDBOX_EMAIL);
      assert.equal(resetRes.ok, true);
      const demoResetRows = await db
        .select()
        .from(passwordResetCodes)
        .where(eq(passwordResetCodes.email, DEMO_SANDBOX_EMAIL));
      assert.equal(demoResetRows.length, 0);
      await assert.rejects(
        () => changeUserPasswordByEmail(DEMO_SANDBOX_EMAIL, 'any', 'NewPassword123!', 'staff'),
        /demo/i,
      );

      // Demo tenant cannot store ARCA/AFIP certificates
      await assert.rejects(
        () =>
          upsertFiscalConfig(
            { uid: d1.user.uid, email: DEMO_SANDBOX_EMAIL, tenantId: d1.tenant.id },
            {
              legalName: 'Demo',
              cuit: '30712345679',
              taxCondition: 'Responsable Inscripto',
              pointOfSale: '0001',
              emissionMode: 'electronic_wsfe',
              iibb: '',
              activityStartDate: '',
              defaultVatRate: 21,
              afipCertificatePem: '-----BEGIN CERTIFICATE-----\nFAKE\n-----END CERTIFICATE-----',
              afipPrivateKeyPem: '-----BEGIN PRIVATE KEY-----\nFAKE\n-----END PRIVATE KEY-----',
            },
          ),
        /demo/i,
      );

      const direct = await startOrResumeLiveDemoSession();
      assert.equal(direct.tenant.id, d1.tenant.id);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('createManualOrder, createCashMovement and createInvoiceAndPayment deduplicate retries via idempotencyKey/clientOpId', async () => {
    const prov = await createTenantWithDefaults(
      { uid: `owner-${RUN_ID}`, email: `owner-${RUN_ID}@siberica.test` },
      {
        name: `Idemp Resto ${RUN_ID}`,
        city: 'Córdoba',
        plan: 'Pro',
        adminEmail: ADMIN_EMAIL,
        adminPassword: PASS,
      },
    );
    const tid = prov.tenant.id;
    createdTenantIds.push(tid);
    const [adminRow] = await db
      .select({ uid: users.uid })
      .from(users)
      .where(eq(users.email, ADMIN_EMAIL))
      .limit(1);
    assert.ok(adminRow?.uid);

    const actor = {
      uid: adminRow.uid,
      email: ADMIN_EMAIL,
      role: 'restaurant_admin' as const,
      tenantId: tid,
    };

    const cat = await createCategory(actor, 'Bebidas');
    const firstProd = await createProduct(actor, {
      categoryId: cat.id,
      name: `Gaseosa Test ${RUN_ID}`,
      description: 'Bebida 500ml',
      pricePesos: 3500,
      ingredients: [],
      allergens: [],
      prepMinutes: 1,
    });

    // Configure unit-tracked stock for product
    await upsertSimpleProductStock(actor, {
      productId: firstProd.id,
      tracked: true,
      currentUnits: 10,
      minUnits: 2,
    });

    const idempotencyKey = `off-manual-${RUN_ID}`;
    const firstCall = await createManualOrder(actor, {
      isCounter: true,
      items: [{ productId: firstProd.id, quantity: 2 }],
      autoAccept: true,
      idempotencyKey,
    });
    assert.equal(firstCall.deduplicated, false);

    const replayCall = await createManualOrder(actor, {
      isCounter: true,
      items: [{ productId: firstProd.id, quantity: 2 }],
      autoAccept: true,
      idempotencyKey,
    });
    assert.equal(replayCall.deduplicated, true);
    assert.equal(replayCall.order.id, firstCall.order.id);

    const stockRows = await getSimpleStockWorkspace(tid);
    const trackedItem = stockRows.items.find((it) => it.productId === firstProd.id);
    assert.ok(trackedItem);
    assert.equal(trackedItem.currentUnits, 8, 'Stock should only be deducted once on replay');

    const dbOrdersCount = await db.select().from(orders).where(eq(orders.tenantId, tid));
    assert.equal(dbOrdersCount.length, 1);

    // Open cash register before movements and Ticket X invoice
    const register = await openCashRegister(actor, {
      branchId: prov.branch.id,
      openingAmountPesos: 10000,
    });

    // Cash movement replay
    const movOpId = `mov-idemp-${RUN_ID}`;
    const m1 = await createCashMovement(actor, {
      registerId: register.id,
      type: 'income',
      category: 'otros',
      paymentMethod: 'cash',
      amountPesos: 1500,
      description: 'Fondo adicional',
      clientOpId: movOpId,
    });
    const m2 = await createCashMovement(actor, {
      registerId: register.id,
      type: 'income',
      category: 'otros',
      paymentMethod: 'cash',
      amountPesos: 1500,
      description: 'Fondo adicional',
      clientOpId: movOpId,
    });
    assert.equal(m2.id, m1.id);
    const allMovs = await db.select().from(cashMovements).where(eq(cashMovements.tenantId, tid));
    assert.equal(
      allMovs.filter((m) => m.description === 'Fondo adicional').length,
      1,
    );

    // Ticket X invoice replay
    const invOpId = `inv-idemp-${RUN_ID}`;
    const inv1 = await createInvoiceAndPayment(actor, {
      registerId: register.id,
      orderId: firstCall.order.id,
      orderIds: [firstCall.order.id],
      markOrdersPaid: true,
      invoiceType: 'Ticket X',
      paymentMethod: 'cash',
      subtotalPesos: Math.round(firstCall.order.totalCents / 100),
      clientOpId: invOpId,
    });
    const inv2 = await createInvoiceAndPayment(actor, {
      registerId: register.id,
      orderId: firstCall.order.id,
      orderIds: [firstCall.order.id],
      markOrdersPaid: true,
      invoiceType: 'Ticket X',
      paymentMethod: 'cash',
      subtotalPesos: Math.round(firstCall.order.totalCents / 100),
      clientOpId: invOpId,
    });
    assert.equal(inv2.id, inv1.id);
    const allInvs = await db.select().from(invoices).where(eq(invoices.tenantId, tid));
    assert.equal(allInvs.length, 1);

    // Restore stock for clean sanity check
    await adjustSimpleProductStock(actor, {
      productId: firstProd.id,
      mode: 'restock',
      units: 2,
    });
  });
});
