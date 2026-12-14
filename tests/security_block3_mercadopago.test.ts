import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { eq } from 'drizzle-orm';
import { createServerContainer } from '../server/container.ts';
import { createWebhooksRouter } from '../server/routes/webhooksRoutes.ts';
import { db } from '../src/db/index.ts';
import { runAutoDatabaseMigrations } from '../src/db/migrations.ts';
import {
  checkoutTenantSubscription,
  createCategory,
  createDiningRoom,
  createOrderFromQR,
  createProduct,
  createQrPaymentIntent,
  createTable,
  createTenantWithDefaults,
  deleteTenantPermanently,
  getSaasPlanByCode,
  openOrResumeQRSession,
  processMercadoPagoWebhook,
  processSaasMpWebhook,
  updateSaasSettings,
  updateTenantPaymentSettings,
} from '../src/db/repository.ts';
import { qrPaymentIntents, saasSettings, tenants } from '../src/db/schema.ts';

const RUN_ID = `b3_${Date.now().toString(36)}`;
const OWNER_ACTOR = { uid: `owner-${RUN_ID}`, email: `owner-${RUN_ID}@restia.test` };

function signMpWebhook(secret: string, dataId: string, requestId: string, tsSeconds: number): string {
  const manifest = `id:${dataId};request-id:${requestId};ts:${tsSeconds};`;
  const v1 = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
  return `ts=${tsSeconds},v1=${v1}`;
}

describe('Bloque 3 Security Tests: Mercado Pago Signature, Amount & Currency Validation', () => {
  let tenantId = 0;
  let branchId = 0;
  let adminActor: { uid: string; email: string; role: 'restaurant_admin'; tenantId: number };
  let origSaasRow: typeof saasSettings.$inferSelect | undefined;
  let qrSessionId = '';
  let originalFetch: typeof globalThis.fetch;

  before(async () => {
    await runAutoDatabaseMigrations();
    originalFetch = globalThis.fetch;
    const [sRow] = await db.select().from(saasSettings).limit(1);
    origSaasRow = sRow;

    const adminEmail = `admin-${RUN_ID}@restia.test`;
    const created = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `MP Security Resto ${RUN_ID}`,
      city: 'Córdoba',
      plan: 'Enterprise',
      adminEmail,
      adminPassword: 'PasswordSeguro123!',
    });
    tenantId = created.tenant.id;
    branchId = created.branch.id;
    adminActor = {
      uid: `adm-${RUN_ID}`,
      email: adminEmail,
      role: 'restaurant_admin',
      tenantId,
    };

    const cat = await createCategory(adminActor, 'Carnes');
    const prod = await createProduct(adminActor, {
      categoryId: cat.id,
      name: 'Bife de Chorizo',
      description: '400g',
      pricePesos: 10000,
      ingredients: ['Carne'],
      allergens: [],
      prepMinutes: 10,
      station: 'kitchen',
    });
    const room = await createDiningRoom(adminActor, branchId, 'Principal');
    const tbl = await createTable(adminActor, { diningRoomId: room.id, code: 'MP-01', seats: 4 });
    const sessionRes = await openOrResumeQRSession(tbl.qrToken);
    qrSessionId = sessionRes.session.id;
    await createOrderFromQR(qrSessionId, `ord-${RUN_ID}`, [{ productId: prod.id, quantity: 1 }], '');
  });

  after(async () => {
    globalThis.fetch = originalFetch;
    if (origSaasRow) {
      await db
        .update(saasSettings)
        .set({
          saasMpAccessToken: origSaasRow.saasMpAccessToken,
          saasMpWebhookSecret: origSaasRow.saasMpWebhookSecret,
        })
        .where(eq(saasSettings.id, origSaasRow.id))
        .catch(() => {});
    }
    if (tenantId) {
      await deleteTenantPermanently(OWNER_ACTOR, tenantId).catch(() => {});
    }
  });

  test('3.1 Rejects unsigned webhooks when webhookSecret is missing and rejects >15min replay', async () => {
    await updateTenantPaymentSettings(adminActor, {
      mercadoPagoEnabled: true,
      mercadoPagoAccount: 'mp.test.sec',
      mercadoPagoAccessToken: 'APP_USR-fake-token-only',
      mercadoPagoWebhookSecret: '',
    });

    await assert.rejects(
      () =>
        processMercadoPagoWebhook({
          tenantId,
          queryDataId: 'pay-unsigned-1',
          body: { data: { id: 'pay-unsigned-1' } },
        }),
      /secreta|firma|no configurado/i,
    );

    const mpSecret = `whsec-replay-${RUN_ID}`;
    await updateTenantPaymentSettings(adminActor, {
      mercadoPagoEnabled: true,
      mercadoPagoAccount: 'mp.test.sec',
      mercadoPagoAccessToken: '',
      mercadoPagoWebhookSecret: mpSecret,
    });
    const stale20m = Math.floor(Date.now() / 1000) - 20 * 60;
    const reqId = `req-20m-${RUN_ID}`;
    await assert.rejects(
      () =>
        processMercadoPagoWebhook({
          tenantId,
          queryDataId: 'pay-replay-20m',
          xRequestId: reqId,
          xSignature: signMpWebhook(mpSecret, 'pay-replay-20m', reqId, stale20m),
          body: { data: { id: 'pay-replay-20m' }, status: 'approved' },
        }),
      /expirada|inválida/i,
    );

    await updateSaasSettings(OWNER_ACTOR, {
      saasMpAccessToken: 'APP_USR-saas-only',
      saasMpWebhookSecret: '',
    });
    await assert.rejects(
      () =>
        processSaasMpWebhook({
          body: { data: { id: 'pre-unsigned-1' } },
        }),
      /secreta|firma|sin credenciales/i,
    );
  });

  test('3.2 Rejects underpaid or wrong-currency MP payment via API and only approves exact amount + currency', async () => {
    const mpSecret = `whsec-api-${RUN_ID}`;
    const mpToken = `APP_USR-live-mock-${RUN_ID}`;
    await updateTenantPaymentSettings(adminActor, {
      mercadoPagoEnabled: true,
      mercadoPagoAccount: 'mp.test.api',
      mercadoPagoAccessToken: mpToken,
      mercadoPagoWebhookSecret: mpSecret,
    });

    // Mock preference creation when creating QR intent
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/checkout/preferences')) {
        return new Response(
          JSON.stringify({
            id: `pref-${RUN_ID}`,
            init_point: 'https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=test',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected fetch during intent setup: ${url}`);
    }) as typeof fetch;

    const intentRes = await createQrPaymentIntent({
      qrSessionId,
      mode: 'full',
      tipPesos: 0,
      idempotencyKey: `mp-amt-${RUN_ID}`,
    });
    const intentId = intentRes.intent.id;
    assert.equal(intentRes.intent.totalCents, 1000000); // $10.000 ARS

    const reqId = `req-amt-${RUN_ID}`;
    const nowTs = Math.floor(Date.now() / 1000);

    // Case A: Underpayment ($1 ARS instead of $10.000 ARS)
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/v1/payments/pay-underpaid')) {
        return new Response(
          JSON.stringify({
            id: 'pay-underpaid',
            status: 'approved',
            external_reference: `restia:${tenantId}:${intentId}`,
            transaction_amount: 1,
            currency_id: 'ARS',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return originalFetch(input);
    }) as typeof fetch;

    await assert.rejects(
      () =>
        processMercadoPagoWebhook({
          tenantId,
          queryDataId: 'pay-underpaid',
          xRequestId: reqId,
          xSignature: signMpWebhook(mpSecret, 'pay-underpaid', reqId, nowTs),
          body: { data: { id: 'pay-underpaid' } },
        }),
      /importe|monto|coincide/i,
    );

    const [afterUnderpaid] = await db
      .select()
      .from(qrPaymentIntents)
      .where(eq(qrPaymentIntents.id, intentId))
      .limit(1);
    assert.equal(afterUnderpaid?.status, 'pending');

    // Case B: Wrong currency (CLP instead of ARS)
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/v1/payments/pay-clp')) {
        return new Response(
          JSON.stringify({
            id: 'pay-clp',
            status: 'approved',
            external_reference: `restia:${tenantId}:${intentId}`,
            transaction_amount: 10000,
            currency_id: 'CLP',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return originalFetch(input);
    }) as typeof fetch;

    await assert.rejects(
      () =>
        processMercadoPagoWebhook({
          tenantId,
          queryDataId: 'pay-clp',
          xRequestId: reqId,
          xSignature: signMpWebhook(mpSecret, 'pay-clp', reqId, nowTs),
          body: { data: { id: 'pay-clp' } },
        }),
      /moneda/i,
    );

    // Case C: Exact match ($10.000 ARS)
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/v1/payments/pay-exact')) {
        return new Response(
          JSON.stringify({
            id: 'pay-exact',
            status: 'approved',
            external_reference: `restia:${tenantId}:${intentId}`,
            transaction_amount: 10000,
            currency_id: 'ARS',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return originalFetch(input);
    }) as typeof fetch;

    const okRes = await processMercadoPagoWebhook({
      tenantId,
      queryDataId: 'pay-exact',
      xRequestId: reqId,
      xSignature: signMpWebhook(mpSecret, 'pay-exact', reqId, nowTs),
      body: { data: { id: 'pay-exact' } },
    });
    assert.equal(okRes.status, 'approved');
    assert.equal(okRes.reconciled?.intent.status, 'approved');
  });

  test('3.3 Validates amount, currency & query data.id on SaaS B2B MP webhook and HTTP router', async () => {
    const saasSecret = `saas-whsec-${RUN_ID}`;
    const saasToken = `APP_USR-saas-token-${RUN_ID}`;
    await updateSaasSettings(OWNER_ACTOR, {
      saasMpAccessToken: saasToken,
      saasMpWebhookSecret: saasSecret,
    });

    const proPlan = await getSaasPlanByCode('Pro');
    const proMonthlyPesos = Math.round(proPlan.monthlyPriceCents / 100);
    assert.ok(proMonthlyPesos > 0);

    // Downgrade tenant temporarily to Starter to test webhook activation
    await db.update(tenants).set({ plan: 'Starter' }).where(eq(tenants.id, tenantId));

    const reqId = `req-saas-${RUN_ID}`;
    const nowTs = Math.floor(Date.now() / 1000);

    // Underpaid preapproval ($1 instead of Pro price)
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/preapproval/pre-under')) {
        return new Response(
          JSON.stringify({
            id: 'pre-under',
            status: 'authorized',
            external_reference: `saas-tenant:${tenantId}:Pro:monthly`,
            auto_recurring: {
              transaction_amount: 1,
              currency_id: 'ARS',
              frequency: 1,
              frequency_type: 'months',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return originalFetch(input);
    }) as typeof fetch;

    await assert.rejects(
      () =>
        processSaasMpWebhook({
          queryDataId: 'pre-under',
          xRequestId: reqId,
          xSignature: signMpWebhook(saasSecret, 'pre-under', reqId, nowTs),
          body: {},
        }),
      /importe|monto|coincide/i,
    );

    const [stillStarter] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    assert.equal(stillStarter?.plan, 'Starter');

    // Wrong currency (USD)
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/preapproval/pre-usd')) {
        return new Response(
          JSON.stringify({
            id: 'pre-usd',
            status: 'authorized',
            external_reference: `saas-tenant:${tenantId}:Pro:monthly`,
            auto_recurring: {
              transaction_amount: proMonthlyPesos,
              currency_id: 'USD',
              frequency: 1,
              frequency_type: 'months',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return originalFetch(input);
    }) as typeof fetch;

    await assert.rejects(
      () =>
        processSaasMpWebhook({
          queryDataId: 'pre-usd',
          xRequestId: reqId,
          xSignature: signMpWebhook(saasSecret, 'pre-usd', reqId, nowTs),
          body: {},
        }),
      /moneda/i,
    );

    // Valid HTTP POST /api/webhooks/saas/mercadopago?data.id=pre-ok-http
    const container = createServerContainer();
    const app = express();
    app.use(express.json());
    app.use(createWebhooksRouter(container.webhooksRouterDeps));
    const srv = app.listen(0);
    const addr = srv.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      globalThis.fetch = (async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes('/preapproval/pre-ok-http')) {
          return new Response(
            JSON.stringify({
              id: 'pre-ok-http',
              status: 'authorized',
              external_reference: `saas-tenant:${tenantId}:Pro:monthly`,
              auto_recurring: {
                transaction_amount: proMonthlyPesos,
                currency_id: 'ARS',
                frequency: 1,
                frequency_type: 'months',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return originalFetch(input);
      }) as typeof fetch;

      const resp = await originalFetch(`${baseUrl}/api/webhooks/saas/mercadopago?data.id=pre-ok-http`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-request-id': reqId,
          'x-signature': signMpWebhook(saasSecret, 'pre-ok-http', reqId, nowTs),
        },
        body: JSON.stringify({ type: 'subscription_preapproval' }),
      });
      assert.equal(resp.status, 200);
      const data = (await resp.json()) as { ok?: boolean; status?: string; planCode?: string };
      assert.equal(data.ok, true);
      assert.equal(data.planCode, 'Pro');
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  test('3.4 Fails closed on checkoutTenantSubscription MP failure instead of activating paid plan for free', async () => {
    const saasToken = `APP_USR-saas-fail-${RUN_ID}`;
    await updateSaasSettings(OWNER_ACTOR, {
      saasMpAccessToken: saasToken,
    });

    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/preapproval')) {
        return new Response(JSON.stringify({ message: 'invalid_token' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return originalFetch(input);
    }) as typeof fetch;

    const [beforeTenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    await assert.rejects(
      () =>
        checkoutTenantSubscription(adminActor, {
          planCode: beforeTenant!.plan,
          billingCycle: 'monthly',
          paymentGateway: 'mercadopago_saas',
          billingEmail: adminActor.email,
          autoRenew: true,
        }),
      /Mercado Pago|suscripción/i,
    );
  });
});
