import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import 'dotenv/config';
import { eq, inArray } from 'drizzle-orm';
import {
  computeFlashOfferUnitPricing,
  evaluateCartFlashOffers,
  isFlashOfferCurrentlyLive,
  type EvaluableFlashOffer,
} from '../server/flashOffers.ts';
import {
  computeClientFlashUnitPricing,
  evaluateClientCartFlashOffers,
  isClientFlashOfferLive,
} from '../src/utils/flashOffersClient.ts';
import { createPool, db } from '../src/db/index.ts';
import { runAutoDatabaseMigrations } from '../src/db/migrations.ts';
import { runWithGlobalRls, runWithTenantRls } from '../src/db/rls.ts';
import { flashOffers, tenants, users } from '../src/db/schema.ts';
import {
  createFlashOffer,
  createPublicDeliveryOrder,
  deleteFlashOffer,
  getPublicStorefrontBySlug,
  listTenantFlashOffers,
  stopFlashOffer,
} from '../src/db/blocksRepository.ts';
import {
  PlanRestrictionError,
  createCategory,
  createOrderFromQR,
  createProduct,
  createTable,
  createTenantWithDefaults,
  getPublicDiscoveryVenueDetail,
  getSaasPlanByCode,
  listPublicDiscoveryVenues,
  openOrResumeQRSession,
  updateBranch,
} from '../src/db/repository.ts';
import type { FlashOfferRecord } from '../src/types.ts';

const RUN_ID = crypto.randomUUID().slice(0, 6);
const OWNER_ACTOR = {
  uid: `flash-owner-${RUN_ID}`,
  email: `flash-owner-${RUN_ID}@siberica.test`,
};
const STARTER_ADMIN = {
  uid: `flash-starter-${RUN_ID}`,
  email: `flash-starter-${RUN_ID}@siberica.test`,
};
const PRO_ADMIN = {
  uid: `flash-pro-${RUN_ID}`,
  email: `flash-pro-${RUN_ID}@siberica.test`,
};
const ENT_ADMIN = {
  uid: `flash-ent-${RUN_ID}`,
  email: `flash-ent-${RUN_ID}@siberica.test`,
};

const createdTenantIds: number[] = [];

describe('Ofertas Flash en Vivo — Engine, Entitlements, Checkout Atomicity & RLS', () => {
  let starterTenantId = 0;
  let proTenantId = 0;
  let proBranchId = 0;
  let proSlug = '';
  let proBurgerId = 0;
  let proDrinkId = 0;
  let proTableToken = '';
  let entTenantId = 0;

  before(async () => {
    await runAutoDatabaseMigrations();

    const starterCreated = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Café Starter Flash ${RUN_ID}`,
      city: 'Córdoba',
      plan: 'Starter',
      adminEmail: STARTER_ADMIN.email,
      adminPassword: 'FlashPassword_123!',
    });
    starterTenantId = starterCreated.tenant.id;
    createdTenantIds.push(starterTenantId);

    const proCreated = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Parrilla Pro Flash ${RUN_ID}`,
      city: 'Córdoba',
      plan: 'Pro',
      adminEmail: PRO_ADMIN.email,
      adminPassword: 'FlashPassword_123!',
    });
    proTenantId = proCreated.tenant.id;
    proBranchId = proCreated.branch.id;
    proSlug = proCreated.tenant.slug;
    createdTenantIds.push(proTenantId);

    const entCreated = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Resto Ent Flash ${RUN_ID}`,
      city: 'Mendoza',
      plan: 'Enterprise',
      adminEmail: ENT_ADMIN.email,
      adminPassword: 'FlashPassword_123!',
    });
    entTenantId = entCreated.tenant.id;
    createdTenantIds.push(entTenantId);

    await runWithTenantRls(createPool(), proTenantId, async () => {
      const actor = { ...PRO_ADMIN, tenantId: proTenantId };
      const cat = await createCategory(actor, 'Hamburguesas & Bebidas');
      const burger = await createProduct(actor, {
        categoryId: cat.id,
        name: `Burger Flash ${RUN_ID}`,
        description: 'Medallón doble smash con cheddar',
        pricePesos: 10000, // $10.000
        ingredients: ['Carne', 'Cheddar'],
        allergens: [],
        prepMinutes: 15,
      });
      const drink = await createProduct(actor, {
        categoryId: cat.id,
        name: `Birra Artesanal ${RUN_ID}`,
        description: 'Pinta IPA helada',
        pricePesos: 4000, // $4.000
        ingredients: ['Cebada'],
        allergens: [],
        prepMinutes: 5,
      });
      proBurgerId = burger.id;
      proDrinkId = drink.id;

      const table = await createTable(actor, {
        diningRoomId: proCreated.room.id,
        code: `FL-${RUN_ID}`,
        seats: 4,
      });
      proTableToken = table.qrToken;
      await updateBranch(actor, proBranchId, { isOpenNow: true });
    });
  });

  after(async () => {
    await runWithGlobalRls(createPool(), async () => {
      if (createdTenantIds.length > 0) {
        await db.delete(tenants).where(inArray(tenants.id, createdTenantIds));
      }
      await db
        .delete(users)
        .where(inArray(users.email, [STARTER_ADMIN.email, PRO_ADMIN.email, ENT_ADMIN.email]));
    });
  });

  test('Plan definitions enable flashOffers on Pro and Enterprise while gating Starter', async () => {
    const [starter, pro, enterprise] = await Promise.all([
      getSaasPlanByCode('Starter'),
      getSaasPlanByCode('Pro'),
      getSaasPlanByCode('Enterprise'),
    ]);

    assert.ok(starter && pro && enterprise);
    assert.equal(starter.featuresJson.flashOffers, false);
    assert.equal(pro.featuresJson.flashOffers, true);
    assert.equal(enterprise.featuresJson.flashOffers, true);
  });

  test('Pure pricing & client parity engine handles percent, fixed_price, 2x1, caps, and expiry', () => {
    const now = new Date('2026-12-14T20:00:00.000Z');
    const soon = new Date('2026-12-14T21:00:00.000Z');
    const past = new Date('2026-12-14T19:30:00.000Z');

    const percentOffer: EvaluableFlashOffer = {
      id: 1,
      tenantId: 1,
      branchId: null,
      productId: 10,
      title: 'Anti-Merma 40%',
      discountType: 'percent',
      discountPercent: 40,
      originalPriceCents: 1000000,
      flashPriceCents: 600000,
      totalUnits: 3,
      claimedUnits: 2, // only 1 left!
      channel: 'all',
      startsAt: past,
      endsAt: soon,
      isActive: true,
    };

    const fixedOffer: EvaluableFlashOffer = {
      id: 2,
      tenantId: 1,
      branchId: 5,
      productId: 11,
      title: 'Birra $2.500',
      discountType: 'fixed_price',
      discountPercent: 0,
      originalPriceCents: 400000,
      flashPriceCents: 250000,
      totalUnits: 10,
      claimedUnits: 0,
      channel: 'dine_in',
      startsAt: past,
      endsAt: soon,
      isActive: true,
    };

    const expiredOffer: EvaluableFlashOffer = {
      ...fixedOffer,
      id: 3,
      endsAt: past,
    };

    assert.equal(isFlashOfferCurrentlyLive(percentOffer, { channel: 'delivery', now }), true);
    assert.equal(isFlashOfferCurrentlyLive(fixedOffer, { channel: 'delivery', now }), false);
    assert.equal(
      isFlashOfferCurrentlyLive(fixedOffer, { channel: 'dine_in', branchId: 99, now }),
      false,
    );
    assert.equal(isFlashOfferCurrentlyLive(expiredOffer, { channel: 'dine_in', now }), false);

    assert.deepEqual(computeFlashOfferUnitPricing(percentOffer, 1000000), {
      flashUnitPriceCents: 600000,
      discountPerUnitCents: 400000,
    });
    assert.deepEqual(computeFlashOfferUnitPricing(fixedOffer, 400000), {
      flashUnitPriceCents: 250000,
      discountPerUnitCents: 150000,
    });
    assert.deepEqual(
      computeFlashOfferUnitPricing(
        { discountType: 'two_for_one', discountPercent: 50, originalPriceCents: 500000, flashPriceCents: 0 },
        500000,
      ),
      { flashUnitPriceCents: 250000, discountPerUnitCents: 250000 },
    );

    // Qty 2 on product 10, but remaining quota is 1 -> discount applies to 1 unit only!
    const serverEval = evaluateCartFlashOffers({
      activeFlashOffers: [percentOffer, fixedOffer, expiredOffer],
      items: [
        { productId: 10, unitPriceCents: 1000000, quantity: 2 },
        { productId: 11, unitPriceCents: 400000, quantity: 2 },
      ],
      channel: 'dine_in',
      branchId: 5,
      now,
    });
    assert.equal(serverEval.totalFlashDiscountCents, 400000 + 300000); // 1*4000 + 2*1500
    assert.deepEqual(
      serverEval.appliedOffers.map((a) => ({ id: a.offerId, units: a.unitsClaimed })),
      [
        { id: 1, units: 1 },
        { id: 2, units: 2 },
      ],
    );

    // Client utility must produce identical unit & cart discount calculations
    const clientOffer1: FlashOfferRecord = {
      ...percentOffer,
      discountType: 'percent',
      channel: 'all',
      startsAt: past.toISOString(),
      endsAt: soon.toISOString(),
      remainingUnits: 1,
      isLiveNow: true,
      description: '',
      createdAt: past.toISOString(),
    };
    const clientOffer2: FlashOfferRecord = {
      ...fixedOffer,
      discountType: 'fixed_price',
      channel: 'dine_in',
      startsAt: past.toISOString(),
      endsAt: soon.toISOString(),
      remainingUnits: 10,
      isLiveNow: true,
      description: '',
      createdAt: past.toISOString(),
    };
    assert.equal(
      isClientFlashOfferLive(clientOffer2, { channel: 'delivery', nowMs: now.getTime() }),
      false,
    );
    assert.deepEqual(computeClientFlashUnitPricing(clientOffer2, 400000), {
      flashUnitPriceCents: 250000,
      discountPerUnitCents: 150000,
    });
    const clientEval = evaluateClientCartFlashOffers({
      flashOffers: [clientOffer1, clientOffer2],
      items: [
        { productId: 10, unitPriceCents: 1000000, quantity: 2 },
        { productId: 11, unitPriceCents: 400000, quantity: 2 },
      ],
      channel: 'dine_in',
      branchId: 5,
      nowMs: now.getTime(),
    });
    assert.equal(clientEval.totalFlashDiscountCents, serverEval.totalFlashDiscountCents);
  });

  test('Starter plan is blocked from creating or listing Flash Offers while Pro and Enterprise succeed', async () => {
    await assert.rejects(
      () =>
        runWithTenantRls(createPool(), starterTenantId, () =>
          listTenantFlashOffers(starterTenantId),
        ),
      (err: unknown) => err instanceof PlanRestrictionError,
    );

    await assert.rejects(
      () =>
        runWithTenantRls(createPool(), starterTenantId, () =>
          createFlashOffer(
            { uid: STARTER_ADMIN.uid, email: STARTER_ADMIN.email, tenantId: starterTenantId },
            {
              title: 'No permitido en Starter',
              discountType: 'percent',
              discountPercent: 20,
              durationMinutes: 60,
            },
          ),
        ),
      (err: unknown) => err instanceof PlanRestrictionError,
    );

    const entOffer = await runWithTenantRls(createPool(), entTenantId, () =>
      createFlashOffer(
        { uid: ENT_ADMIN.uid, email: ENT_ADMIN.email, tenantId: entTenantId },
        {
          title: 'Flash Enterprise 2x1',
          discountType: 'two_for_one',
          durationMinutes: 90,
        },
      ),
    );
    assert.equal(entOffer.isLiveNow, true);
    assert.equal(entOffer.discountType, 'two_for_one');

    await runWithTenantRls(createPool(), entTenantId, async () => {
      await stopFlashOffer(
        { uid: ENT_ADMIN.uid, email: ENT_ADMIN.email, tenantId: entTenantId },
        entOffer.id,
      );
      await deleteFlashOffer(
        { uid: ENT_ADMIN.uid, email: ENT_ADMIN.email, tenantId: entTenantId },
        entOffer.id,
      );
    });
  });

  test('End-to-end Pro Flash Offer appears in QR, Storefront & Go, claims quota atomically, and enforces RLS', async () => {
    const createdOffer = await runWithTenantRls(createPool(), proTenantId, () =>
      createFlashOffer(
        { uid: PRO_ADMIN.uid, email: PRO_ADMIN.email, tenantId: proTenantId },
        {
          title: 'Burger Anti-Merma 30% OFF',
          description: 'Últimas 2 unidades recién salidas',
          branchId: proBranchId,
          productId: proBurgerId,
          discountType: 'percent',
          discountPercent: 30,
          totalUnits: 2,
          durationMinutes: 60,
          channel: 'all',
        },
      ),
    );
    assert.equal(createdOffer.isLiveNow, true);
    assert.equal(createdOffer.remainingUnits, 2);
    assert.equal(createdOffer.flashPriceCents, 700000);

    // 1. Cross-tenant RLS isolation: Enterprise tenant cannot read Pro's flash_offers row
    await runWithTenantRls(createPool(), entTenantId, async () => {
      const foreignRows = await db
        .select({ id: flashOffers.id })
        .from(flashOffers)
        .where(eq(flashOffers.id, createdOffer.id));
      assert.equal(foreignRows.length, 0);
    });

    // 2. Visible in Carta QR, Tienda Online, and SIBERICA Go feed + venue detail
    const qrPayload = await runWithGlobalRls(createPool(), () =>
      openOrResumeQRSession(proTableToken),
    );
    assert.ok(qrPayload.flashOffers.some((f) => f.id === createdOffer.id));

    const storefrontPayload = await runWithGlobalRls(createPool(), () =>
      getPublicStorefrontBySlug(proSlug),
    );
    assert.ok(storefrontPayload.flashOffers.some((f) => f.id === createdOffer.id));

    const goVenues = await runWithGlobalRls(createPool(), () =>
      listPublicDiscoveryVenues({ onlyOffers: true, q: `Parrilla Pro Flash ${RUN_ID}` }),
    );
    const goVenue = goVenues.find((v) => v.tenantId === proTenantId);
    assert.ok(goVenue, 'Pro venue with live Flash Offer should appear in SIBERICA Go onlyOffers');
    assert.ok(goVenue.activeFlashOffers?.some((f) => f.id === createdOffer.id));
    assert.ok(goVenue.activeOffers.some((o) => o.isFlashOffer && o.flashOfferId === createdOffer.id));

    const goDetail = await runWithGlobalRls(createPool(), () =>
      getPublicDiscoveryVenueDetail(proSlug, proBranchId),
    );
    assert.ok(goDetail.activeFlashOffers?.some((f) => f.id === createdOffer.id));

    // 3. QR order for 2 burgers claims the entire 2-unit quota & pays 2 * $7.000 = $14.000
    const qrOrderRes = await runWithGlobalRls(createPool(), () =>
      createOrderFromQR(
        qrPayload.session.id,
        `flash-qr-${RUN_ID}-1`,
        [{ productId: proBurgerId, quantity: 2 }],
        'Sin cebolla',
      ),
    );
    assert.equal(qrOrderRes.order.totalCents, 1400000);
    assert.equal(qrOrderRes.order.discountCents, 600000);
    assert.match(qrOrderRes.order.promoCode || '', /^FLASH:/);

    // 4. Exhausted offer must NOT appear in storefront/QR anymore and must NOT discount a subsequent order
    const qrAfterExhaust = await runWithGlobalRls(createPool(), () =>
      openOrResumeQRSession(proTableToken),
    );
    assert.equal(qrAfterExhaust.flashOffers.some((f) => f.id === createdOffer.id), false);

    const storefrontAfterExhaust = await runWithGlobalRls(createPool(), () =>
      getPublicStorefrontBySlug(proSlug),
    );
    assert.equal(storefrontAfterExhaust.flashOffers.some((f) => f.id === createdOffer.id), false);

    const deliveryRes = await runWithGlobalRls(createPool(), () =>
      createPublicDeliveryOrder(proSlug, {
        mode: 'pickup',
        branchId: proBranchId,
        customerName: 'Sofía Prueba',
        customerPhone: '+5493515551234',
        items: [{ productId: proBurgerId, quantity: 1 }],
      }),
    );
    // No remaining flash quota -> full regular price $10.000
    assert.equal(deliveryRes.order.totalCents, 1000000);
    assert.equal(deliveryRes.order.discountCents, 0);

    // Verify stored row reports 2/2 claimed
    const listedAfter = await runWithTenantRls(createPool(), proTenantId, () =>
      listTenantFlashOffers(proTenantId),
    );
    const updatedRow = listedAfter.find((f) => f.id === createdOffer.id);
    assert.ok(updatedRow);
    assert.equal(updatedRow.claimedUnits, 2);
    assert.equal(updatedRow.remainingUnits, 0);
    assert.equal(updatedRow.isLiveNow, false);

    // Cleanly allow second drink offer + stop/delete lifecycle
    const drinkOffer = await runWithTenantRls(createPool(), proTenantId, () =>
      createFlashOffer(
        { uid: PRO_ADMIN.uid, email: PRO_ADMIN.email, tenantId: proTenantId },
        {
          title: 'Birra Happy Flash',
          branchId: proBranchId,
          productId: proDrinkId,
          discountType: 'fixed_price',
          flashPricePesos: 2500,
          durationMinutes: 45,
        },
      ),
    );
    assert.equal(drinkOffer.flashPriceCents, 250000);
    const stopped = await runWithTenantRls(createPool(), proTenantId, () =>
      stopFlashOffer(
        { uid: PRO_ADMIN.uid, email: PRO_ADMIN.email, tenantId: proTenantId },
        drinkOffer.id,
      ),
    );
    assert.equal(stopped.isActive, false);
    assert.equal(stopped.isLiveNow, false);
  });
});
