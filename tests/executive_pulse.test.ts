import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import 'dotenv/config';
import express from 'express';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { createPool, db } from '../src/db/index.ts';
import { runAutoDatabaseMigrations } from '../src/db/migrations.ts';
import { runWithTenantRls } from '../src/db/rls.ts';
import {
  branches,
  diningRooms,
  orders,
  tables,
  tenants,
  users,
} from '../src/db/schema.ts';
import {
  closeCashRegister,
  createBranch,
  createCategory,
  createInvoiceAndPayment,
  createManualOrder,
  createOrUpdateTenantUserPassword,
  createProduct,
  createTable,
  createTenantWithDefaults,
  openCashRegister,
  submitGuestFeedback,
  upsertSimpleProductStock,
} from '../src/db/repository.ts';
import { signRestaurantSessionToken } from '../server/authSession.ts';
import { defaultServerContainer } from '../server/container.ts';
import { tenantRlsMiddleware } from '../server/httpContext.ts';
import { createAdminRouter } from '../server/routes/adminRoutes.ts';
import { APP_MANIFESTS, rewriteHtmlForScope } from '../server/spaHosting.ts';
import type { ExecutivePulseSnapshot } from '../src/types.ts';

describe('Enterprise Executive Pulse (/pulso) & Nightly Summary Tests', () => {
  const RUN_ID = crypto.randomUUID().slice(0, 6);
  const STARTER_ADMIN = `pulse-starter-${RUN_ID}@siberica.test`;
  const PRO_ADMIN = `pulse-pro-${RUN_ID}@siberica.test`;
  const ENT_ADMIN = `pulse-ent-${RUN_ID}@siberica.test`;
  const ENT_WAITER = `pulse-waiter-${RUN_ID}@siberica.test`;
  const PASS = 'PulseTest_123!';
  const createdTenantIds: number[] = [];

  let starterTenantId = 0;
  let proTenantId = 0;
  let entTenantId = 0;

  let starterToken = '';
  let proToken = '';
  let entAdminToken = '';
  let entWaiterToken = '';

  let branch1Id = 0;
  let branch2Id = 0;
  let closedRegisterId = 0;
  let feedbackTableCode = '';

  let baseUrl = '';
  let server: http.Server;

  before(async () => {
    await runAutoDatabaseMigrations();

    const starterProv = await createTenantWithDefaults(
      { uid: `owner-${RUN_ID}`, email: `owner-${RUN_ID}@siberica.test` },
      {
        name: `Pulse Starter ${RUN_ID}`,
        city: 'Rosario',
        plan: 'Starter',
        adminEmail: STARTER_ADMIN,
        adminPassword: PASS,
      },
    );
    starterTenantId = starterProv.tenant.id;
    createdTenantIds.push(starterTenantId);

    const proProv = await createTenantWithDefaults(
      { uid: `owner-${RUN_ID}`, email: `owner-${RUN_ID}@siberica.test` },
      {
        name: `Pulse Pro ${RUN_ID}`,
        city: 'Córdoba',
        plan: 'Pro',
        adminEmail: PRO_ADMIN,
        adminPassword: PASS,
      },
    );
    proTenantId = proProv.tenant.id;
    createdTenantIds.push(proTenantId);

    const entProv = await createTenantWithDefaults(
      { uid: `owner-${RUN_ID}`, email: `owner-${RUN_ID}@siberica.test` },
      {
        name: `Pulse Enterprise ${RUN_ID}`,
        city: 'Buenos Aires',
        plan: 'Enterprise',
        adminEmail: ENT_ADMIN,
        adminPassword: PASS,
      },
    );
    entTenantId = entProv.tenant.id;
    createdTenantIds.push(entTenantId);

    const [entAdminRow] = await db
      .select({ uid: users.uid, displayName: users.displayName })
      .from(users)
      .where(eq(users.email, ENT_ADMIN))
      .limit(1);
    assert.ok(entAdminRow);

    await createOrUpdateTenantUserPassword(
      { uid: entAdminRow.uid, email: ENT_ADMIN, role: 'restaurant_admin' },
      {
        tenantId: entTenantId,
        email: ENT_WAITER,
        displayName: 'Mozo Pulse',
        password: PASS,
        role: 'waiter',
      },
    );

    const [starterRow] = await db
      .select({ uid: users.uid, displayName: users.displayName })
      .from(users)
      .where(eq(users.email, STARTER_ADMIN))
      .limit(1);
    const [proRow] = await db
      .select({ uid: users.uid, displayName: users.displayName })
      .from(users)
      .where(eq(users.email, PRO_ADMIN))
      .limit(1);
    const [waiterRow] = await db
      .select({ uid: users.uid, displayName: users.displayName })
      .from(users)
      .where(eq(users.email, ENT_WAITER))
      .limit(1);

    starterToken = signRestaurantSessionToken(
      { uid: starterRow!.uid, email: STARTER_ADMIN, displayName: starterRow!.displayName },
      'staff',
    );
    proToken = signRestaurantSessionToken(
      { uid: proRow!.uid, email: PRO_ADMIN, displayName: proRow!.displayName },
      'staff',
    );
    entAdminToken = signRestaurantSessionToken(
      { uid: entAdminRow.uid, email: ENT_ADMIN, displayName: entAdminRow.displayName },
      'staff',
    );
    entWaiterToken = signRestaurantSessionToken(
      { uid: waiterRow!.uid, email: ENT_WAITER, displayName: waiterRow!.displayName },
      'staff',
    );

    const entActor = { uid: entAdminRow.uid, email: ENT_ADMIN, tenantId: entTenantId };
    const branchRows = await db
      .select()
      .from(branches)
      .where(eq(branches.tenantId, entTenantId));
    branch1Id = branchRows[0].id;
    await db
      .update(branches)
      .set({ phone: '5491155667788' })
      .where(eq(branches.id, branch1Id));
    const branch2 = await createBranch(entActor, {
      name: 'Sucursal Palermo',
      address: 'Honduras 4800',
    });
    branch2Id = branch2.id;

    const [b1Room, existingB1Tables] = await runWithTenantRls(
      createPool(),
      entTenantId,
      async () => {
        const rooms = await db
          .select()
          .from(diningRooms)
          .where(and(eq(diningRooms.tenantId, entTenantId), eq(diningRooms.branchId, branch1Id)))
          .limit(1);
        const tbls = await db
          .select()
          .from(tables)
          .where(
            and(
              eq(tables.tenantId, entTenantId),
              eq(tables.branchId, branch1Id),
              ne(tables.code, 'MOSTRADOR'),
            ),
          )
          .limit(1);
        return [rooms[0], tbls] as const;
      },
    );
    assert.ok(b1Room);
    const b1Table =
      existingB1Tables[0] ||
      (await createTable(entActor, {
        diningRoomId: b1Room.id,
        code: 'M-01',
        seats: 4,
      }));
    feedbackTableCode = b1Table.code;

    const [b2Room] = await runWithTenantRls(createPool(), entTenantId, () =>
      db
        .select()
        .from(diningRooms)
        .where(and(eq(diningRooms.tenantId, entTenantId), eq(diningRooms.branchId, branch2Id)))
        .limit(1),
    );
    assert.ok(b2Room);
    const b2Table = await createTable(entActor, {
      diningRoomId: b2Room.id,
      code: 'P-01',
      seats: 4,
    });

    // Catalog & Unit Stock
    const cat = await createCategory(entActor, 'Bebidas Test');
    const outProd = await createProduct(entActor, {
      categoryId: cat.id,
      name: 'Cerveza IPA Lata',
      description: 'Lata 473ml',
      pricePesos: 5000,
      ingredients: [],
      allergens: [],
      prepMinutes: 2,
    });
    const lowProd = await createProduct(entActor, {
      categoryId: cat.id,
      name: 'Agua Mineral',
      description: '500ml',
      pricePesos: 2500,
      ingredients: [],
      allergens: [],
      prepMinutes: 1,
    });
    const okProd = await createProduct(entActor, {
      categoryId: cat.id,
      name: 'Vino Malbec',
      description: '750ml',
      pricePesos: 25000,
      ingredients: [],
      allergens: [],
      prepMinutes: 2,
    });

    await upsertSimpleProductStock(entActor, {
      productId: outProd.id,
      tracked: true,
      currentUnits: 0,
      minUnits: 6,
    });
    await upsertSimpleProductStock(entActor, {
      productId: lowProd.id,
      tracked: true,
      currentUnits: 4,
      minUnits: 5,
    });
    await upsertSimpleProductStock(entActor, {
      productId: okProd.id,
      tracked: true,
      currentUnits: 25,
      minUnits: 5,
    });

    // Today order in Branch 1 ($25.000 = 2.500.000 cents)
    const todayOrderRes = await createManualOrder(
      { ...entActor, role: 'restaurant_admin' },
      {
        tableId: b1Table.id,
        items: [{ productId: okProd.id, quantity: 1 }],
        autoAccept: true,
      },
    );

    // Order from exact same weekday 7 days ago ($10.000 = 1.000.000 cents)
    const histOrderRes = await createManualOrder(
      { ...entActor, role: 'restaurant_admin' },
      {
        isCounter: true,
        items: [{ productId: okProd.id, quantity: 1 }],
        autoAccept: true,
      },
    );
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    await runWithTenantRls(createPool(), entTenantId, async () => {
      await db
        .update(orders)
        .set({
          totalCents: 1000000,
          status: 'Delivered',
          paymentStatus: 'paid',
          createdAt: sevenDaysAgo,
          updatedAt: sevenDaysAgo,
        })
        .where(eq(orders.id, histOrderRes.order.id));
    });

    // Order in Branch 2 ($5.000 = 500.000 cents) using 2 units of lowProd (4 -> 2 units remaining)
    await createManualOrder(
      { ...entActor, role: 'restaurant_admin' },
      {
        tableId: b2Table.id,
        items: [{ productId: lowProd.id, quantity: 2 }],
        autoAccept: true,
      },
    );

    // Open cash register in Branch 1, collect mixed Cash + Mercado Pago, then close with shortage
    const reg = await openCashRegister(entActor, {
      branchId: branch1Id,
      shiftName: 'Noche',
      openingAmountPesos: 10000,
      blindDrop: false,
    });

    await createInvoiceAndPayment(entActor, {
      registerId: reg.id,
      orderId: todayOrderRes.order.id,
      orderIds: [todayOrderRes.order.id],
      markOrdersPaid: true,
      tableCode: b1Table.code,
      invoiceType: 'Ticket X',
      paymentMethod: 'cash',
      payments: [
        { method: 'cash', amountPesos: 15000 },
        { method: 'mercadopago', amountPesos: 10000 },
      ],
      subtotalPesos: 25000,
    });

    // Expected cash = 10.000 opening + 15.000 cash = 25.000 -> declare 23.500 (-1.500 dif)
    const closed = await closeCashRegister(entActor, {
      registerId: reg.id,
      declaredCashPesos: 23500,
      notes: 'Faltante de prueba',
    });
    closedRegisterId = closed.id;

    // Unresolved 2-star private guest feedback alert on Branch 1 table session
    await submitGuestFeedback({
      qrSessionId: todayOrderRes.order.qrSessionId,
      rating: 2,
      comment: 'Demoró el plato principal',
    });

    const app = express();
    app.use(express.json());
    app.use('/api/admin', tenantRlsMiddleware);
    app.use(createAdminRouter(defaultServerContainer.adminRouterDeps));

    server = http.createServer(app);
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    try {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    } catch {
      // ignore
    }
    try {
      if (createdTenantIds.length > 0) {
        await db.delete(tenants).where(inArray(tenants.id, createdTenantIds));
      }
      await db
        .delete(users)
        .where(inArray(users.email, [STARTER_ADMIN, PRO_ADMIN, ENT_ADMIN, ENT_WAITER]));
    } catch {
      // ignore cleanup failures
    }
  });

  test('Starter and Pro plans receive 403 PLAN_RESTRICTION; waiter role receives 403 even on Enterprise', async () => {
    const starterRes = await fetch(
      `${baseUrl}/api/admin/executive-pulse?tenantId=${starterTenantId}`,
      { headers: { Authorization: `Bearer ${starterToken}` } },
    );
    assert.equal(starterRes.status, 403);
    const starterBody = await starterRes.json();
    assert.equal(starterBody.code, 'PLAN_UPGRADE_REQUIRED');

    const proRes = await fetch(
      `${baseUrl}/api/admin/cash/nightly-summary?tenantId=${proTenantId}`,
      { headers: { Authorization: `Bearer ${proToken}` } },
    );
    assert.equal(proRes.status, 403);
    const proBody = await proRes.json();
    assert.equal(proBody.code, 'PLAN_UPGRADE_REQUIRED');

    const waiterRes = await fetch(
      `${baseUrl}/api/admin/executive-pulse?tenantId=${entTenantId}`,
      { headers: { Authorization: `Bearer ${entWaiterToken}` } },
    );
    assert.equal(waiterRes.status, 403);
  });

  test('Enterprise executive pulse aggregates today vs last week, real cash, antifraud difference, reputation, low stock and WhatsApp summary', async () => {
    const res = await fetch(
      `${baseUrl}/api/admin/executive-pulse?tenantId=${entTenantId}`,
      { headers: { Authorization: `Bearer ${entAdminToken}` } },
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as { snapshot: ExecutivePulseSnapshot };
    const snap = body.snapshot;

    // Global across both branches: $25.000 + $5.000 = $30.000 vs $10.000 last week
    assert.equal(snap.salesComparison.todayRevenueCents, 3000000);
    assert.equal(snap.salesComparison.lastWeekSameDayRevenueCents, 1000000);
    assert.equal(snap.salesComparison.deltaCents, 2000000);
    assert.equal(snap.salesComparison.deltaPercent, 200);

    // Payment breakdown has Cash ($15.000) and Mercado Pago ($10.000)
    const cashBreakdown = snap.paymentBreakdownToday.find((p) => p.method === 'cash');
    const mpBreakdown = snap.paymentBreakdownToday.find((p) => p.method === 'mercadopago');
    assert.equal(cashBreakdown?.totalCents, 1500000);
    assert.equal(mpBreakdown?.totalCents, 1000000);

    // Closed register cash shortage (-$1.500 = -150.000 cents) + antifraud alert
    assert.equal(snap.cashSummary.latestClosedRegister?.id, closedRegisterId);
    assert.equal(snap.cashSummary.latestClosedRegister?.differenceCents, -150000);
    assert.ok(
      snap.antifraudAlerts.some((a) => a.action === 'CASH_REGISTER_CLOSED'),
      'Expected cash difference alert in antifraudAlerts',
    );

    // Reputation 2-star alert
    assert.equal(snap.reputationAlerts.length, 1);
    assert.equal(snap.reputationAlerts[0].rating, 2);
    assert.equal(snap.reputationAlerts[0].tableCode, feedbackTableCode);

    // Stock: Cerveza IPA Lata (0 u) & Agua Mineral (2 u <= 5), Vino Malbec excluded
    assert.equal(snap.lowStockItems[0].productName, 'Cerveza IPA Lata');
    assert.equal(snap.lowStockItems[0].isOutOfStock, true);
    assert.ok(snap.lowStockItems.some((s) => s.productName === 'Agua Mineral'));
    assert.ok(!snap.lowStockItems.some((s) => s.productName === 'Vino Malbec'));

    // Formatted WhatsApp nightly summary text
    assert.match(snap.whatsappSummaryText, /1\. VENTAS DE HOY/);
    assert.match(snap.whatsappSummaryText, /2\. PLATA REAL & MEDIOS DE PAGO/);
    assert.match(snap.whatsappSummaryText, /3\. ALERTAS ANTIFRAUDE Y ARQUEO/);
    assert.match(snap.whatsappSummaryText, /4\. COMPRAR MAÑANA/);
    assert.match(snap.whatsappSummaryText, /Cerveza IPA Lata: AGOTADO/);
  });

  test('Branch filter and nightly-summary endpoint accurately isolate branch metrics and register ID', async () => {
    const b2Res = await fetch(
      `${baseUrl}/api/admin/executive-pulse?tenantId=${entTenantId}&branchId=${branch2Id}`,
      { headers: { Authorization: `Bearer ${entAdminToken}` } },
    );
    assert.equal(b2Res.status, 200);
    const b2Data = (await b2Res.json()) as { snapshot: ExecutivePulseSnapshot };
    assert.equal(b2Data.snapshot.selectedBranchId, branch2Id);
    assert.equal(b2Data.snapshot.salesComparison.todayRevenueCents, 500000);
    assert.equal(b2Data.snapshot.cashSummary.latestClosedRegister, null);

    const nightlyRes = await fetch(
      `${baseUrl}/api/admin/cash/nightly-summary?tenantId=${entTenantId}&registerId=${closedRegisterId}`,
      { headers: { Authorization: `Bearer ${entAdminToken}` } },
    );
    assert.equal(nightlyRes.status, 200);
    const nightly = (await nightlyRes.json()) as {
      registerId: number | null;
      defaultWhatsAppPhone: string;
      summaryText: string;
    };
    assert.equal(nightly.registerId, closedRegisterId);
    assert.equal(nightly.defaultWhatsAppPhone, '5491155667788');
    assert.match(nightly.summaryText, /RESUMEN NOCTURNO SIBERICA/);
  });

  test('PWA manifest and HTML scope rewrite expose standalone /pulso app metadata', () => {
    const pulseManifest = APP_MANIFESTS['/manifest-pulso.webmanifest'];
    assert.ok(pulseManifest);
    assert.equal(pulseManifest.start_url, '/pulso');
    assert.equal(pulseManifest.short_name, 'Pulso Local');

    const baseHtml =
      '<html><head><title>SIBERICA</title><link rel="manifest" href="/manifest.webmanifest" /><meta name="apple-mobile-web-app-title" content="SIBERICA" /></head><body></body></html>';
    const rewrittenPulso = rewriteHtmlForScope(baseHtml, '/pulso', false);
    assert.match(rewrittenPulso, /href="\/manifest-pulso\.webmanifest"/);
    assert.match(rewrittenPulso, /content="SIBERICA Pulso Ejecutivo"/);

    const rewrittenAlias = rewriteHtmlForScope(baseHtml, '/gerencia', false);
    assert.match(rewrittenAlias, /href="\/manifest-pulso\.webmanifest"/);
  });
});
