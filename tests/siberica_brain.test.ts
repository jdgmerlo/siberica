import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import 'dotenv/config';
import { and, eq, inArray } from 'drizzle-orm';
import {
  computeProductMargin,
  computeProtectedFlashDiscountPct,
  computeSuggestedPriceCents,
  evaluateKdsLoadState,
  isBrowsingTimedOut,
  isPaidTableReadyForRelease,
  roundUpToStepCents,
} from '../server/sibericaBrain.ts';
import { createPool, db } from '../src/db/index.ts';
import { runAutoDatabaseMigrations } from '../src/db/migrations.ts';
import { runWithGlobalRls, runWithTenantRls } from '../src/db/rls.ts';
import {
  brainConfigs,
  brainDecisions,
  flashOffers,
  tables,
  tenants,
  users,
} from '../src/db/schema.ts';
import {
  approveBrainDecision,
  dismissBrainDecision,
  getBrainWorkspace,
  listTenantFlashOffers,
  revertBrainDecision,
  runBrainSweepForTenant,
  updateBrainConfig,
  updateProductDirectCost,
  updateTenantDeliverySettings,
} from '../src/db/blocksRepository.ts';
import {
  PlanRestrictionError,
  createCategory,
  createOrderFromQR,
  createProduct,
  createTable,
  createTenantWithDefaults,
  getSaasPlanByCode,
  getTenantWorkspace,
  openOrResumeQRSession,
  transitionOrderStatus,
  upsertSimpleProductStock,
} from '../src/db/repository.ts';

const RUN_ID = crypto.randomUUID().slice(0, 6);
const OWNER_ACTOR = {
  uid: `brain-owner-${RUN_ID}`,
  email: `brain-owner-${RUN_ID}@siberica.test`,
};
const STARTER_ADMIN = {
  uid: `brain-starter-${RUN_ID}`,
  email: `brain-starter-${RUN_ID}@siberica.test`,
};
const PRO_ADMIN = {
  uid: `brain-pro-${RUN_ID}`,
  email: `brain-pro-${RUN_ID}@siberica.test`,
};
const ENT_ADMIN = {
  uid: `brain-ent-${RUN_ID}`,
  email: `brain-ent-${RUN_ID}@siberica.test`,
  role: 'restaurant_admin' as const,
};
const ENT2_ADMIN = {
  uid: `brain-ent2-${RUN_ID}`,
  email: `brain-ent2-${RUN_ID}@siberica.test`,
};

const createdTenantIds: number[] = [];

describe('SIBERICA Brain (Enterprise Only) — 4 Pillars, Plan Gating, Undo & RLS', () => {
  let starterTenantId = 0;
  let proTenantId = 0;
  let entTenantId = 0;
  let ent2TenantId = 0;
  let entRoomId = 0;
  let entBurgerId = 0;
  let entPastaId = 0;

  before(async () => {
    await runAutoDatabaseMigrations();

    const starterCreated = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Brain Starter ${RUN_ID}`,
      city: 'Córdoba',
      plan: 'Starter',
      adminEmail: STARTER_ADMIN.email,
      adminPassword: 'BrainPassword_123!',
    });
    starterTenantId = starterCreated.tenant.id;
    createdTenantIds.push(starterTenantId);

    const proCreated = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Brain Pro ${RUN_ID}`,
      city: 'Córdoba',
      plan: 'Pro',
      adminEmail: PRO_ADMIN.email,
      adminPassword: 'BrainPassword_123!',
    });
    proTenantId = proCreated.tenant.id;
    createdTenantIds.push(proTenantId);

    const entCreated = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Brain Ent ${RUN_ID}`,
      city: 'Mendoza',
      plan: 'Enterprise',
      adminEmail: ENT_ADMIN.email,
      adminPassword: 'BrainPassword_123!',
    });
    entTenantId = entCreated.tenant.id;
    entRoomId = entCreated.room.id;
    createdTenantIds.push(entTenantId);

    const ent2Created = await createTenantWithDefaults(OWNER_ACTOR, {
      name: `Brain Ent2 ${RUN_ID}`,
      city: 'Rosario',
      plan: 'Enterprise',
      adminEmail: ENT2_ADMIN.email,
      adminPassword: 'BrainPassword_123!',
    });
    ent2TenantId = ent2Created.tenant.id;
    createdTenantIds.push(ent2TenantId);

    await runWithTenantRls(createPool(), entTenantId, async () => {
      const actor = { ...ENT_ADMIN, tenantId: entTenantId };
      const cat = await createCategory(actor, 'Platos Principales Brain');
      const burger = await createProduct(actor, {
        categoryId: cat.id,
        name: `Burger Brain ${RUN_ID}`,
        description: 'Doble carne con queso',
        pricePesos: 10000,
        costPesos: 4000,
        ingredients: ['Carne'],
        allergens: [],
        prepMinutes: 12,
      });
      const pasta = await createProduct(actor, {
        categoryId: cat.id,
        name: `Sorrentinos Anti-Merma ${RUN_ID}`,
        description: 'Pasta fresca del día',
        pricePesos: 12000,
        costPesos: 5000,
        ingredients: ['Harina'],
        allergens: ['Gluten'],
        prepMinutes: 14,
      });
      entBurgerId = burger.id;
      entPastaId = pasta.id;

      // Enable delivery so KDS Shield can adjust deliveryEtaMinutes & deliveryEnabled
      await updateTenantDeliverySettings(actor, {
        deliveryEnabled: true,
        pickupEnabled: true,
        deliveryEtaMinutes: 30,
      });

      // Add extra mesas for low occupancy testing
      for (let i = 1; i <= 4; i += 1) {
        await createTable(actor, {
          diningRoomId: entRoomId,
          code: `BR-${i}`,
          seats: 4,
        });
      }
    });
  });

  after(async () => {
    await runWithGlobalRls(createPool(), async () => {
      if (createdTenantIds.length > 0) {
        await db.delete(tenants).where(inArray(tenants.id, createdTenantIds));
      }
      await db
        .delete(users)
        .where(
          inArray(users.email, [
            STARTER_ADMIN.email,
            PRO_ADMIN.email,
            ENT_ADMIN.email,
            ENT2_ADMIN.email,
          ]),
        );
    });
  });

  test('Pure SIBERICA Brain math helpers compute margins, rounding, Flash limits, KDS state, and timeouts', () => {
    assert.equal(roundUpToStepCents(1025000, 100), 1030000); // $10.250 -> $10.300
    assert.equal(roundUpToStepCents(1000000, 500), 1000000);

    // Price $10.000, Cost $7.000 -> Margin 30%
    assert.deepEqual(computeProductMargin(1000000, 700000), {
      marginCents: 300000,
      marginPct: 30,
    });
    // Cost $7.000 with 50% target margin -> $14.000
    assert.equal(computeSuggestedPriceCents(700000, 50, 100), 1400000);

    // Price $10.000, Cost $5.000 (50% margin), floor 25%, max discount 40%
    // Floor price = 5000 / 0.75 = 6667 => max disc = 33%
    const flashRes = computeProtectedFlashDiscountPct({
      priceCents: 1000000,
      costCents: 500000,
      minProtectedMarginPct: 25,
      maxDiscountPct: 40,
    });
    assert.equal(flashRes.feasible, true);
    assert.equal(flashRes.discountPercent, 33);

    assert.equal(
      evaluateKdsLoadState({ activeQueueCount: 5, warningThreshold: 8, criticalThreshold: 14 }),
      'normal',
    );
    assert.equal(
      evaluateKdsLoadState({ activeQueueCount: 8, warningThreshold: 8, criticalThreshold: 14 }),
      'warning',
    );
    assert.equal(
      evaluateKdsLoadState({ activeQueueCount: 14, warningThreshold: 8, criticalThreshold: 14 }),
      'critical',
    );

    const now = new Date('2026-12-15T12:20:00.000Z');
    const oldScan = new Date('2026-12-15T12:00:00.000Z');
    const freshScan = new Date('2026-12-15T12:15:00.000Z');
    assert.equal(isBrowsingTimedOut(oldScan, now, 12), true);
    assert.equal(isBrowsingTimedOut(freshScan, now, 12), false);

    assert.equal(
      isPaidTableReadyForRelease({
        tableStatus: 'occupied',
        lastPaidOrderUpdatedAt: oldScan,
        now,
        autoReleaseMinutes: 15,
      }),
      true,
    );
    assert.equal(
      isPaidTableReadyForRelease({
        tableStatus: 'occupied',
        lastPaidOrderUpdatedAt: freshScan,
        now,
        autoReleaseMinutes: 15,
      }),
      false,
    );
  });

  test('Enterprise-only plan gating blocks Starter and Pro while allowing Enterprise', async () => {
    const [starterPlan, proPlan, entPlan] = await Promise.all([
      getSaasPlanByCode('Starter'),
      getSaasPlanByCode('Pro'),
      getSaasPlanByCode('Enterprise'),
    ]);
    assert.ok(starterPlan && proPlan && entPlan);
    assert.equal(starterPlan.featuresJson.sibericaBrain, false);
    assert.equal(proPlan.featuresJson.sibericaBrain, false);
    assert.equal(entPlan.featuresJson.sibericaBrain, true);

    const is403 = (err: unknown) =>
      err instanceof PlanRestrictionError && err.httpStatus === 403;

    await assert.rejects(
      () => runWithTenantRls(createPool(), starterTenantId, () => getBrainWorkspace(starterTenantId)),
      is403,
    );
    await assert.rejects(
      () =>
        runWithTenantRls(createPool(), proTenantId, () =>
          updateBrainConfig(
            { uid: PRO_ADMIN.uid, email: PRO_ADMIN.email, tenantId: proTenantId },
            { enabled: true },
          ),
        ),
      is403,
    );
    await assert.rejects(
      () =>
        runWithTenantRls(createPool(), proTenantId, () =>
          runBrainSweepForTenant(proTenantId, { requireEnterpriseFeature: true }),
        ),
      is403,
    );

    const entWs = await runWithTenantRls(createPool(), entTenantId, () =>
      getBrainWorkspace(entTenantId),
    );
    assert.equal(entWs.config.tenantId, entTenantId);
    assert.equal(entWs.config.enabled, false);
  });

  test('Pillar 1 (Salón + QR Inteligente) marks browsing, upgrades on order, auto-releases timeout, and supports 1-click undo', async () => {
    const actor = { ...ENT_ADMIN, tenantId: entTenantId };
    await runWithTenantRls(createPool(), entTenantId, () =>
      updateBrainConfig(actor, {
        enabled: true,
        autonomyMode: 'autopilot',
        qrAutoOccupancyEnabled: true,
        qrBrowsingTimeoutMinutes: 10,
        kdsShieldEnabled: false,
        marginShieldEnabled: false,
        autoFlashAntiWasteEnabled: false,
      }),
    );

    const tbl = await runWithTenantRls(createPool(), entTenantId, () =>
      createTable(actor, { diningRoomId: entRoomId, code: `QRB-${RUN_ID}`, seats: 4 }),
    );
    assert.equal(tbl.status, 'available');

    // 1. Scan QR -> table transitions to 'browsing'
    const qrOpened = await runWithGlobalRls(createPool(), () => openOrResumeQRSession(tbl.qrToken));
    assert.equal(qrOpened.table.status, 'browsing');

    // 2. Backdate browsingStartedAt past 10 minutes -> sweep releases table to 'available'
    await runWithTenantRls(createPool(), entTenantId, async () => {
      await db
        .update(tables)
        .set({ browsingStartedAt: new Date(Date.now() - 20 * 60_000) })
        .where(eq(tables.id, tbl.id));

      const sweep = await runBrainSweepForTenant(entTenantId);
      assert.ok(sweep.changedTables >= 1);

      const wsAfterRelease = await getBrainWorkspace(entTenantId);
      const releaseDecision = wsAfterRelease.decisions.find(
        (d) => d.actionType === 'qr_browsing_timeout_released' && d.entityId === String(tbl.id),
      );
      assert.ok(releaseDecision, 'Bitácora should log qr_browsing_timeout_released');
      assert.equal(releaseDecision.canUndo, true);

      const [tblAfterRelease] = await db
        .select()
        .from(tables)
        .where(eq(tables.id, tbl.id))
        .limit(1);
      assert.equal(tblAfterRelease.status, 'available');

      // Undo release in 1 click -> back to browsing
      const reverted = await revertBrainDecision(actor, releaseDecision.id);
      assert.equal(reverted.decision.status, 'reverted');
      const [tblAfterUndo] = await db
        .select()
        .from(tables)
        .where(eq(tables.id, tbl.id))
        .limit(1);
      assert.equal(tblAfterUndo.status, 'browsing');
    });

    // 3. Re-scan and confirm order -> upgrades table to 'occupied' + logs qr_table_confirmed
    const qrReopened = await runWithGlobalRls(createPool(), () => openOrResumeQRSession(tbl.qrToken));
    const ordered = await runWithGlobalRls(createPool(), () =>
      createOrderFromQR(
        qrReopened.session.id,
        `brain-ord-${RUN_ID}`,
        [{ productId: entBurgerId, quantity: 1 }],
        '',
      ),
    );
    assert.equal(ordered.table?.status, 'occupied');

    const wsAfterOrder = await runWithTenantRls(createPool(), entTenantId, () =>
      getBrainWorkspace(entTenantId),
    );
    assert.ok(
      wsAfterOrder.decisions.some(
        (d) => d.actionType === 'qr_table_confirmed' && d.entityId === String(tbl.id),
      ),
    );

    // Mark order delivered so KDS queue stays clean for next test
    await runWithTenantRls(createPool(), entTenantId, async () => {
      await transitionOrderStatus(actor, ordered.order.id, 'Accepted');
      await transitionOrderStatus(actor, ordered.order.id, 'InPreparation');
      await transitionOrderStatus(actor, ordered.order.id, 'Ready');
      await transitionOrderStatus(actor, ordered.order.id, 'Delivered');
    });
  });

  test('Pillar 2 (Escudo Anti-Colapso KDS) raises ETA on warning, pauses delivery on critical, and reverts or recovers', async () => {
    const actor = { ...ENT_ADMIN, tenantId: entTenantId };
    await runWithTenantRls(createPool(), entTenantId, () =>
      updateBrainConfig(actor, {
        enabled: true,
        autonomyMode: 'autopilot',
        qrAutoOccupancyEnabled: false,
        kdsShieldEnabled: true,
        kdsWarningThresholdOrders: 2,
        kdsCriticalThresholdOrders: 4,
        kdsWarningExtraMinutes: 15,
        kdsPauseDeliveryOnCritical: true,
        marginShieldEnabled: false,
        autoFlashAntiWasteEnabled: false,
      }),
    );

    const kdsTbl = await runWithTenantRls(createPool(), entTenantId, () =>
      createTable(actor, { diningRoomId: entRoomId, code: `KDS-${RUN_ID}`, seats: 2 }),
    );
    const qrSess = await runWithGlobalRls(createPool(), () => openOrResumeQRSession(kdsTbl.qrToken));

    // Create 2 orders -> warning (+15 min ETA -> 45 min)
    const ordIds: number[] = [];
    for (let i = 1; i <= 2; i += 1) {
      const o = await runWithGlobalRls(createPool(), () =>
        createOrderFromQR(
          qrSess.session.id,
          `kds-w-${RUN_ID}-${i}`,
          [{ productId: entBurgerId, quantity: 1 }],
          '',
        ),
      );
      ordIds.push(o.order.id);
    }

    const wsWarn = await runWithTenantRls(createPool(), entTenantId, () =>
      getBrainWorkspace(entTenantId),
    );
    assert.equal(wsWarn.liveSnapshot.kds.shieldLevel, 'warning');
    assert.equal(wsWarn.liveSnapshot.kds.effectiveEtaMinutes, 45);
    assert.equal(wsWarn.liveSnapshot.kds.deliveryEnabled, true);

    // Create 2 more orders (total 4) -> critical (delivery paused)
    for (let i = 3; i <= 4; i += 1) {
      const o = await runWithGlobalRls(createPool(), () =>
        createOrderFromQR(
          qrSess.session.id,
          `kds-c-${RUN_ID}-${i}`,
          [{ productId: entBurgerId, quantity: 1 }],
          '',
        ),
      );
      ordIds.push(o.order.id);
    }

    const wsCrit = await runWithTenantRls(createPool(), entTenantId, () =>
      getBrainWorkspace(entTenantId),
    );
    assert.equal(wsCrit.liveSnapshot.kds.shieldLevel, 'critical');
    assert.equal(wsCrit.liveSnapshot.kds.deliveryEnabled, false);
    assert.equal(wsCrit.liveSnapshot.kds.autoPausedDelivery, true);

    // Complete all 4 orders -> KDS Shield automatically restores normal ETA (30m) and re-enables delivery
    await runWithTenantRls(createPool(), entTenantId, async () => {
      for (const id of ordIds) {
        await transitionOrderStatus(actor, id, 'Accepted');
        await transitionOrderStatus(actor, id, 'InPreparation');
        await transitionOrderStatus(actor, id, 'Ready');
        await transitionOrderStatus(actor, id, 'Delivered');
      }
    });

    const wsNorm = await runWithTenantRls(createPool(), entTenantId, () =>
      getBrainWorkspace(entTenantId),
    );
    assert.equal(wsNorm.liveSnapshot.kds.shieldLevel, 'normal');
    assert.equal(wsNorm.liveSnapshot.kds.effectiveEtaMinutes, 30);
    assert.equal(wsNorm.liveSnapshot.kds.deliveryEnabled, true);
  });

  test('Pillar 3 (Margin Shield + Auto-Flash Anti-Waste) adjusts price on cost rise, launches protected Flash, and supports 1-click undo', async () => {
    const actor = { ...ENT_ADMIN, tenantId: entTenantId };

    // Free tables so occupancy <= 40%
    await runWithTenantRls(createPool(), entTenantId, async () => {
      await db
        .update(tables)
        .set({ status: 'available', browsingStartedAt: null })
        .where(eq(tables.tenantId, entTenantId));

      // Stock surplus >= 4 units on Sorrentinos Anti-Merma
      await upsertSimpleProductStock(actor, {
        productId: entPastaId,
        tracked: true,
        currentUnits: 12,
        minUnits: 2,
      });

      await updateBrainConfig(actor, {
        enabled: true,
        autonomyMode: 'autopilot',
        qrAutoOccupancyEnabled: false,
        kdsShieldEnabled: false,
        marginShieldEnabled: true,
        minTargetMarginPct: 50,
        marginAutoAdjustPrices: true,
        priceRoundingStepPesos: 100,
        autoFlashAntiWasteEnabled: true,
        autoFlashOccupancyMaxPct: 60,
        autoFlashMinProtectedMarginPct: 25,
        autoFlashDurationMinutes: 90,
        autoFlashMaxDiscountPct: 35,
      });

      // Increase direct cost on Burger from $4.000 to $7.000 -> current margin drops to 30% (< 50%), target price = $14.000
      await updateProductDirectCost(actor, entBurgerId, 7000);

      const sweep = await runBrainSweepForTenant(entTenantId);
      assert.ok(sweep.ran);

      const ws = await getBrainWorkspace(entTenantId);
      const burgerMargin = ws.liveSnapshot.margins.items.find((m) => m.productId === entBurgerId);
      assert.equal(burgerMargin?.priceCents, 1400000);

      const priceDecision = ws.decisions.find(
        (d) => d.actionType === 'margin_price_adjusted' && d.entityId === String(entBurgerId),
      );
      assert.ok(priceDecision, 'Should log automatic price adjustment');
      assert.equal(priceDecision.canUndo, true);

      // Revert price adjustment in 1 click -> back to $10.000
      await revertBrainDecision(actor, priceDecision.id);
      const wsAfterUndoPrice = await getTenantWorkspace(entTenantId);
      const burgerReverted = wsAfterUndoPrice.products.find((p) => p.id === entBurgerId);
      assert.equal(burgerReverted?.priceCents, 1000000);

      // Verify Auto-Flash Anti-Waste launched protected Flash Offer on Sorrentinos
      const offers = await listTenantFlashOffers(entTenantId);
      const brainFlash = offers.find((o) => o.productId === entPastaId && o.isLiveNow);
      assert.ok(brainFlash, 'Anti-Waste Flash Offer should be active');
      assert.ok(
        brainFlash.discountPercent <= 35,
        'Flash discount must respect max discount cap',
      );
      // Cost is $5.000 -> protected margin floor 25% means flashPrice >= cost / 0.75 = $6.667
      assert.ok(brainFlash.flashPriceCents >= 666700);

      const flashDecision = ws.decisions.find(
        (d) => d.actionType === 'auto_flash_launched' && d.entityId === String(brainFlash.id),
      );
      assert.ok(flashDecision);

      // Undo Flash Offer in 1 click -> stops live offer
      await revertBrainDecision(actor, flashDecision.id);
      const [stoppedOffer] = await db
        .select()
        .from(flashOffers)
        .where(eq(flashOffers.id, brainFlash.id))
        .limit(1);
      assert.equal(stoppedOffer.isActive, false);
    });
  });

  test('Pillar 4 (Copilot approval, dismissal & Cross-Tenant RLS isolation)', async () => {
    const actor = { ...ENT_ADMIN, tenantId: entTenantId };
    await runWithTenantRls(createPool(), entTenantId, async () => {
      await db
        .update(tables)
        .set({ status: 'available', browsingStartedAt: null })
        .where(eq(tables.tenantId, entTenantId));

      // Switch to Copilot mode & restore burger price to $10.000 (with $7.000 cost, below 50% margin)
      await updateBrainConfig(actor, {
        enabled: true,
        autonomyMode: 'copilot',
        qrAutoOccupancyEnabled: true,
        marginShieldEnabled: true,
        minTargetMarginPct: 50,
        marginAutoAdjustPrices: true,
        autoFlashAntiWasteEnabled: false,
      });
    });

    // Clear previous pending decisions if any, then run sweep -> creates pending_approval margin proposal
    const tblCop = await runWithTenantRls(createPool(), entTenantId, () =>
      createTable(actor, { diningRoomId: entRoomId, code: `COP-${RUN_ID}`, seats: 2 }),
    );
    await runWithGlobalRls(createPool(), () => openOrResumeQRSession(tblCop.qrToken));

    await runWithTenantRls(createPool(), entTenantId, async () => {
      await runBrainSweepForTenant(entTenantId);
      const ws = await getBrainWorkspace(entTenantId);
      const pendingProposal = ws.decisions.find(
        (d) => d.status === 'pending_approval' && d.pillar === 'qr_floor',
      );
      assert.ok(pendingProposal, 'Copilot mode should queue QR floor proposal');

      const approved = await approveBrainDecision(actor, pendingProposal.id);
      assert.equal(approved.decision.status, 'approved');

      const [updatedTbl] = await db
        .select()
        .from(tables)
        .where(and(eq(tables.id, tblCop.id), eq(tables.tenantId, entTenantId)))
        .limit(1);
      assert.equal(updatedTbl.status, 'browsing');

      const pendingMargin = ws.decisions.find(
        (d) => d.status === 'pending_approval' && d.pillar === 'margin_shield',
      );
      if (pendingMargin) {
        const dismissed = await dismissBrainDecision(actor, pendingMargin.id);
        assert.equal(dismissed.status, 'dismissed');
      }
    });

    // Cross-tenant RLS isolation: Tenant 2 cannot see Tenant 1's brain_configs or brain_decisions
    await runWithTenantRls(createPool(), ent2TenantId, async () => {
      const foreignConfigs = await db
        .select()
        .from(brainConfigs)
        .where(eq(brainConfigs.tenantId, entTenantId));
      const foreignDecisions = await db
        .select()
        .from(brainDecisions)
        .where(eq(brainDecisions.tenantId, entTenantId));
      assert.equal(foreignConfigs.length, 0);
      assert.equal(foreignDecisions.length, 0);
    });
  });
});
