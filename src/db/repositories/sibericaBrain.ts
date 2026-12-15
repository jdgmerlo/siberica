import { and, asc, desc, eq, gt, gte, inArray } from 'drizzle-orm';
import {
  computeProductMargin,
  computeProtectedFlashDiscountPct,
  computeSuggestedPriceCents,
  evaluateKdsLoadState,
  isBrowsingTimedOut,
  isPaidTableReadyForRelease,
} from '../../../server/sibericaBrain.ts';
import {
  invalidateTenantMenuCache,
  invalidateTenantRagCache,
} from '../../../server/redisCache.ts';
import { createPool, db } from '../index.ts';
import { runWithGlobalRls, runWithTenantRls } from '../rls.ts';
import {
  brainConfigs,
  brainDecisions,
  flashOffers,
  ingredients,
  orders,
  productRecipes,
  products,
  qrSessions,
  saasPlans,
  tableRequests,
  tables,
  tenants,
} from '../schema.ts';
import type {
  BrainAntiWasteCandidate,
  BrainAutonomyMode,
  BrainConfigRecord,
  BrainDecisionPillar,
  BrainDecisionRecord,
  BrainDecisionStatus,
  BrainDecisionUndoPayload,
  BrainKdsShieldLevel,
  BrainMarginItem,
  BrainWorkspacePayload,
  TableStatus,
} from '../../types.ts';
import {
  assertTenantFeature,
  getTenantEntitlements,
} from './plansAndEntitlements.ts';
import { writeAudit } from './shared.ts';

const CHANNEL_TABLE_CODES = new Set(['MOSTRADOR', 'DELIVERY', 'RETIRO']);
const ACTIVE_KDS_STATUSES = ['Received', 'Accepted', 'InPreparation'] as const;

function serializeBrainConfig(row: typeof brainConfigs.$inferSelect): BrainConfigRecord {
  const mode: BrainAutonomyMode =
    row.autonomyMode === 'copilot' || row.autonomyMode === 'balanced'
      ? row.autonomyMode
      : 'autopilot';
  const shieldLevel: BrainKdsShieldLevel =
    row.kdsShieldLevel === 'warning' || row.kdsShieldLevel === 'critical'
      ? row.kdsShieldLevel
      : 'normal';
  return {
    id: row.id,
    tenantId: row.tenantId,
    enabled: row.enabled,
    autonomyMode: mode,
    qrAutoOccupancyEnabled: row.qrAutoOccupancyEnabled,
    qrBrowsingTimeoutMinutes: row.qrBrowsingTimeoutMinutes,
    qrAutoReleasePaidMinutes: row.qrAutoReleasePaidMinutes,
    kdsShieldEnabled: row.kdsShieldEnabled,
    kdsWarningThresholdOrders: row.kdsWarningThresholdOrders,
    kdsCriticalThresholdOrders: row.kdsCriticalThresholdOrders,
    kdsWarningExtraMinutes: row.kdsWarningExtraMinutes,
    kdsPauseDeliveryOnCritical: row.kdsPauseDeliveryOnCritical,
    kdsCurrentLoadCount: row.kdsCurrentLoadCount,
    kdsShieldLevel: shieldLevel,
    kdsAppliedExtraMinutes: row.kdsAppliedExtraMinutes,
    kdsAutoPausedDelivery: row.kdsAutoPausedDelivery,
    marginShieldEnabled: row.marginShieldEnabled,
    minTargetMarginPct: row.minTargetMarginPct,
    marginAutoAdjustPrices: row.marginAutoAdjustPrices,
    priceRoundingStepPesos: row.priceRoundingStepPesos,
    autoFlashAntiWasteEnabled: row.autoFlashAntiWasteEnabled,
    autoFlashOccupancyMaxPct: row.autoFlashOccupancyMaxPct,
    autoFlashMinProtectedMarginPct: row.autoFlashMinProtectedMarginPct,
    autoFlashDurationMinutes: row.autoFlashDurationMinutes,
    autoFlashMaxDiscountPct: row.autoFlashMaxDiscountPct,
    lastEvaluatedAt: row.lastEvaluatedAt ? row.lastEvaluatedAt.toISOString() : null,
    updatedByEmail: row.updatedByEmail,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function serializeBrainDecision(row: typeof brainDecisions.$inferSelect): BrainDecisionRecord {
  const status = row.status as BrainDecisionStatus;
  const undoPayload = (row.undoPayloadJson || null) as BrainDecisionUndoPayload | null;
  const canUndo =
    (status === 'executed' || status === 'approved') &&
    Boolean(undoPayload && typeof undoPayload === 'object' && 'kind' in undoPayload);
  return {
    id: row.id,
    tenantId: row.tenantId,
    pillar: row.pillar as BrainDecisionPillar,
    actionType: row.actionType,
    title: row.title,
    reason: row.reason,
    status,
    entityType: row.entityType,
    entityId: row.entityId,
    impactLabel: row.impactLabel,
    undoPayloadJson: undoPayload,
    canUndo,
    revertedByEmail: row.revertedByEmail,
    revertedAt: row.revertedAt ? row.revertedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

async function ensureBrainConfigRow(
  tenantId: number,
): Promise<typeof brainConfigs.$inferSelect> {
  const [existing] = await db
    .select()
    .from(brainConfigs)
    .where(eq(brainConfigs.tenantId, tenantId))
    .limit(1);
  if (existing) return existing;

  const [created] = await db
    .insert(brainConfigs)
    .values({ tenantId })
    .onConflictDoNothing({ target: brainConfigs.tenantId })
    .returning();
  if (created) return created;

  const [retried] = await db
    .select()
    .from(brainConfigs)
    .where(eq(brainConfigs.tenantId, tenantId))
    .limit(1);
  if (!retried) throw new Error('No se pudo inicializar la configuración de SIBERICA Brain.');
  return retried;
}

async function isBrainEntitledAndActive(
  tenantId: number,
): Promise<{
  config: typeof brainConfigs.$inferSelect;
  mode: BrainAutonomyMode;
} | null> {
  const ent = await getTenantEntitlements(tenantId);
  if (ent.isSubscriptionBlocked || !ent.plan.featuresJson.sibericaBrain) {
    return null;
  }
  const [cfg] = await db
    .select()
    .from(brainConfigs)
    .where(eq(brainConfigs.tenantId, tenantId))
    .limit(1);
  if (!cfg || !cfg.enabled) return null;
  const mode: BrainAutonomyMode =
    cfg.autonomyMode === 'copilot' || cfg.autonomyMode === 'balanced'
      ? cfg.autonomyMode
      : 'autopilot';
  return { config: cfg, mode };
}

async function hasOpenPendingDecision(params: {
  tenantId: number;
  pillar: BrainDecisionPillar;
  actionType: string;
  entityId: string;
}): Promise<boolean> {
  const [existing] = await db
    .select({ id: brainDecisions.id })
    .from(brainDecisions)
    .where(
      and(
        eq(brainDecisions.tenantId, params.tenantId),
        eq(brainDecisions.pillar, params.pillar),
        eq(brainDecisions.actionType, params.actionType),
        eq(brainDecisions.entityId, params.entityId),
        eq(brainDecisions.status, 'pending_approval'),
      ),
    )
    .limit(1);
  return Boolean(existing);
}

async function insertBrainDecision(input: {
  tenantId: number;
  pillar: BrainDecisionPillar;
  actionType: string;
  title: string;
  reason: string;
  status: BrainDecisionStatus;
  entityType: string;
  entityId: string;
  impactLabel: string;
  undoPayloadJson: BrainDecisionUndoPayload | null;
}) {
  const [created] = await db
    .insert(brainDecisions)
    .values({
      tenantId: input.tenantId,
      pillar: input.pillar,
      actionType: input.actionType,
      title: input.title.slice(0, 140),
      reason: input.reason.slice(0, 320),
      status: input.status,
      entityType: input.entityType,
      entityId: input.entityId,
      impactLabel: input.impactLabel.slice(0, 100),
      undoPayloadJson: input.undoPayloadJson as Record<string, unknown> | null,
    })
    .returning();
  return created;
}

async function computeProductEffectiveCosts(tenantId: number) {
  const [prodRows, recipeRows, ingRows] = await Promise.all([
    db.select().from(products).where(eq(products.tenantId, tenantId)).orderBy(asc(products.name)),
    db.select().from(productRecipes).where(eq(productRecipes.tenantId, tenantId)),
    db.select().from(ingredients).where(eq(ingredients.tenantId, tenantId)),
  ]);

  const ingMap = new Map(ingRows.map((i) => [i.id, i]));
  const recipesByProd = new Map<number, Array<typeof productRecipes.$inferSelect>>();
  for (const r of recipeRows) {
    const list = recipesByProd.get(r.productId) || [];
    list.push(r);
    recipesByProd.set(r.productId, list);
  }

  return { prodRows, ingMap, recipesByProd };
}

function resolveProductCostInfo(
  prod: typeof products.$inferSelect,
  recipesByProd: Map<number, Array<typeof productRecipes.$inferSelect>>,
  ingMap: Map<number, typeof ingredients.$inferSelect>,
): {
  costCents: number;
  costSource: 'recipe' | 'direct' | 'none';
  unitStockIng: typeof ingredients.$inferSelect | null;
} {
  const recs = recipesByProd.get(prod.id) || [];
  let recipeCostCents = 0;
  let unitStockIng: typeof ingredients.$inferSelect | null = null;

  for (const r of recs) {
    const ing = ingMap.get(r.ingredientId);
    if (!ing) continue;
    if (ing.unit === 'un' && !unitStockIng) {
      unitStockIng = ing;
    }
    if (ing.costPerUnitCents > 0) {
      recipeCostCents += Math.round((ing.costPerUnitCents * r.quantityMilli) / 1000);
    }
  }

  if (recipeCostCents > 0) {
    return { costCents: recipeCostCents, costSource: 'recipe', unitStockIng };
  }
  if ((prod.costCents || 0) > 0) {
    return { costCents: prod.costCents || 0, costSource: 'direct', unitStockIng };
  }
  return { costCents: 0, costSource: 'none', unitStockIng };
}

async function computeSalonMetrics(tenantId: number) {
  const tenantTables = await db
    .select()
    .from(tables)
    .where(eq(tables.tenantId, tenantId))
    .orderBy(asc(tables.code));

  const physicalTables = tenantTables.filter((t) => !CHANNEL_TABLE_CODES.has(t.code));
  const totalTables = physicalTables.length;
  const availableTables = physicalTables.filter((t) => t.status === 'available').length;
  const browsingTables = physicalTables.filter((t) => t.status === 'browsing').length;
  const occupiedTables = physicalTables.filter((t) => t.status === 'occupied').length;
  const attentionTables = physicalTables.filter((t) => t.status === 'attention_needed').length;
  const reservedTables = physicalTables.filter((t) => t.status === 'reserved').length;
  const busyTables = totalTables - availableTables;
  const occupancyPct = totalTables > 0 ? Math.round((busyTables / totalTables) * 100) : 0;

  return {
    physicalTables,
    summary: {
      totalTables,
      availableTables,
      browsingTables,
      occupiedTables,
      attentionTables,
      reservedTables,
      occupancyPct,
    },
  };
}

// ============================================================================
// PILLAR 1: SALÓN + QR INTELIGENTE
// ============================================================================

export async function onQrSessionOpenedForBrain(params: {
  tenantId: number;
  tableId: number;
  tableCode: string;
  currentStatus: TableStatus;
}): Promise<{ statusChanged: boolean; tableStatus: TableStatus }> {
  try {
    if (params.currentStatus !== 'available' || CHANNEL_TABLE_CODES.has(params.tableCode)) {
      return { statusChanged: false, tableStatus: params.currentStatus };
    }
    const active = await isBrainEntitledAndActive(params.tenantId);
    if (!active || !active.config.qrAutoOccupancyEnabled) {
      return { statusChanged: false, tableStatus: params.currentStatus };
    }

    if (active.mode === 'copilot') {
      const pending = await hasOpenPendingDecision({
        tenantId: params.tenantId,
        pillar: 'qr_floor',
        actionType: 'qr_table_browsing',
        entityId: String(params.tableId),
      });
      if (!pending) {
        await insertBrainDecision({
          tenantId: params.tenantId,
          pillar: 'qr_floor',
          actionType: 'qr_table_browsing',
          title: `Mesa ${params.tableCode}: cliente escaneó QR (sugerir "Mirando carta")`,
          reason: `Se abrió sesión QR en Mesa ${params.tableCode} estando Libre. En modo Copiloto requiere confirmación.`,
          status: 'pending_approval',
          entityType: 'Table',
          entityId: String(params.tableId),
          impactLabel: 'Mapa de salón en vivo',
          undoPayloadJson: {
            kind: 'table_status',
            tableId: params.tableId,
            tableCode: params.tableCode,
            previousStatus: 'available',
            targetStatus: 'browsing',
          },
        });
      }
      return { statusChanged: false, tableStatus: params.currentStatus };
    }

    const now = new Date();
    const [updated] = await db
      .update(tables)
      .set({
        status: 'browsing',
        browsingStartedAt: now,
      })
      .where(
        and(
          eq(tables.id, params.tableId),
          eq(tables.tenantId, params.tenantId),
          eq(tables.status, 'available'),
        ),
      )
      .returning();

    if (!updated) {
      return { statusChanged: false, tableStatus: params.currentStatus };
    }

    await insertBrainDecision({
      tenantId: params.tenantId,
      pillar: 'qr_floor',
      actionType: 'qr_table_browsing',
      title: `Mesa ${params.tableCode} marcada "Mirando carta" por escaneo QR`,
      reason: `Escaneo QR detectado sin pedido aún. Auto-liberación programada en ${active.config.qrBrowsingTimeoutMinutes} min si no hay pedido.`,
      status: 'executed',
      entityType: 'Table',
      entityId: String(params.tableId),
      impactLabel: `Auto-timeout ${active.config.qrBrowsingTimeoutMinutes} min`,
      undoPayloadJson: {
        kind: 'table_status',
        tableId: params.tableId,
        tableCode: params.tableCode,
        previousStatus: 'available',
        targetStatus: 'browsing',
      },
    });

    await writeAudit({
      tenantId: params.tenantId,
      actorUid: 'siberica-brain',
      actorEmail: 'SIBERICA Brain',
      actorRole: 'restaurant_admin',
      action: 'BRAIN_QR_TABLE_BROWSING',
      entityType: 'Table',
      entityId: String(params.tableId),
      details: `SIBERICA Brain marcó Mesa ${params.tableCode} como "Mirando carta" tras escaneo QR.`,
    });

    return { statusChanged: true, tableStatus: 'browsing' };
  } catch (err) {
    console.warn('[SIBERICA Brain] Error en onQrSessionOpenedForBrain:', err);
    return { statusChanged: false, tableStatus: params.currentStatus };
  }
}

export async function onTableActivityConfirmedForBrain(params: {
  tenantId: number;
  tableId: number;
  tableCode: string;
  previousStatus: TableStatus;
  nextStatus: TableStatus;
  triggerLabel: string;
}): Promise<void> {
  try {
    await db
      .update(tables)
      .set({ browsingStartedAt: null })
      .where(and(eq(tables.id, params.tableId), eq(tables.tenantId, params.tenantId)));

    if (params.previousStatus !== 'browsing') return;
    const active = await isBrainEntitledAndActive(params.tenantId);
    if (!active || !active.config.qrAutoOccupancyEnabled) return;

    await insertBrainDecision({
      tenantId: params.tenantId,
      pillar: 'qr_floor',
      actionType: 'qr_table_confirmed',
      title: `Mesa ${params.tableCode} confirmada como "${params.nextStatus === 'attention_needed' ? 'Requiere Mozo' : 'Ocupada'}"`,
      reason: `Pasó de "Mirando carta" a ocupación real tras ${params.triggerLabel}.`,
      status: 'executed',
      entityType: 'Table',
      entityId: String(params.tableId),
      impactLabel: 'Ocupación confirmada',
      undoPayloadJson: {
        kind: 'table_status',
        tableId: params.tableId,
        tableCode: params.tableCode,
        previousStatus: 'browsing',
        targetStatus: params.nextStatus,
      },
    });
  } catch (err) {
    console.warn('[SIBERICA Brain] Error en onTableActivityConfirmedForBrain:', err);
  }
}

async function evaluateQrFloorForTenant(
  tenantId: number,
  config: typeof brainConfigs.$inferSelect,
  mode: BrainAutonomyMode,
): Promise<{ changedTables: number; decisionsCreated: number }> {
  if (!config.qrAutoOccupancyEnabled) {
    return { changedTables: 0, decisionsCreated: 0 };
  }

  const now = new Date();
  const [tenantTables, tenantOrders, pendingRequests] = await Promise.all([
    db.select().from(tables).where(eq(tables.tenantId, tenantId)),
    db.select().from(orders).where(eq(orders.tenantId, tenantId)),
    db
      .select()
      .from(tableRequests)
      .where(and(eq(tableRequests.tenantId, tenantId), eq(tableRequests.status, 'pending'))),
  ]);

  let changedTables = 0;
  let decisionsCreated = 0;

  for (const tbl of tenantTables) {
    if (CHANNEL_TABLE_CODES.has(tbl.code) || tbl.mergedIntoTableId) continue;

    const sittingOrders = tenantOrders.filter(
      (o) =>
        o.tableId === tbl.id &&
        new Date(o.createdAt).getTime() >= new Date(tbl.sessionStartedAt).getTime() &&
        o.status !== 'Rejected' &&
        o.status !== 'Cancelled',
    );
    const hasPendingReq = pendingRequests.some((r) => r.tableId === tbl.id);

    // Case A: Stale 'browsing' table without orders
    if (
      tbl.status === 'browsing' &&
      sittingOrders.length === 0 &&
      !hasPendingReq &&
      isBrowsingTimedOut(tbl.browsingStartedAt, now, config.qrBrowsingTimeoutMinutes)
    ) {
      if (mode === 'copilot') {
        const pending = await hasOpenPendingDecision({
          tenantId,
          pillar: 'qr_floor',
          actionType: 'qr_browsing_timeout_released',
          entityId: String(tbl.id),
        });
        if (!pending) {
          await insertBrainDecision({
            tenantId,
            pillar: 'qr_floor',
            actionType: 'qr_browsing_timeout_released',
            title: `Liberar Mesa ${tbl.code} (escaneo QR sin pedido)`,
            reason: `La mesa lleva más de ${config.qrBrowsingTimeoutMinutes} min en "Mirando carta" sin pedidos ni llamados al mozo.`,
            status: 'pending_approval',
            entityType: 'Table',
            entityId: String(tbl.id),
            impactLabel: 'Mesa vuelve a Libre',
            undoPayloadJson: {
              kind: 'table_status',
              tableId: tbl.id,
              tableCode: tbl.code,
              previousStatus: 'browsing',
              targetStatus: 'available',
            },
          });
          decisionsCreated += 1;
        }
      } else {
        await db
          .update(tables)
          .set({ status: 'available', browsingStartedAt: null })
          .where(and(eq(tables.id, tbl.id), eq(tables.tenantId, tenantId)));

        await db
          .update(qrSessions)
          .set({ isClosed: true, expiresAt: now })
          .where(
            and(
              eq(qrSessions.tenantId, tenantId),
              eq(qrSessions.tableId, tbl.id),
              eq(qrSessions.isClosed, false),
            ),
          );

        await insertBrainDecision({
          tenantId,
          pillar: 'qr_floor',
          actionType: 'qr_browsing_timeout_released',
          title: `Mesa ${tbl.code} auto-liberada por timeout de lectura QR`,
          reason: `Superó ${config.qrBrowsingTimeoutMinutes} min en "Mirando carta" sin confirmar pedido ni llamar al mozo.`,
          status: 'executed',
          entityType: 'Table',
          entityId: String(tbl.id),
          impactLabel: 'Browsing -> Libre',
          undoPayloadJson: {
            kind: 'table_status',
            tableId: tbl.id,
            tableCode: tbl.code,
            previousStatus: 'browsing',
            targetStatus: 'available',
          },
        });
        changedTables += 1;
        decisionsCreated += 1;
      }
      continue;
    }

    // Case B: Occupied table where all orders are Delivered + Paid beyond auto-release window
    if (
      tbl.status === 'occupied' &&
      sittingOrders.length > 0 &&
      !hasPendingReq &&
      sittingOrders.every((o) => o.status === 'Delivered' && o.paymentStatus === 'paid')
    ) {
      const latestUpdated = sittingOrders.reduce<Date>(
        (latest, o) =>
          new Date(o.updatedAt).getTime() > latest.getTime() ? new Date(o.updatedAt) : latest,
        new Date(sittingOrders[0].updatedAt),
      );

      if (
        isPaidTableReadyForRelease({
          tableStatus: tbl.status,
          lastPaidOrderUpdatedAt: latestUpdated,
          now,
          autoReleaseMinutes: config.qrAutoReleasePaidMinutes,
        })
      ) {
        if (mode === 'autopilot') {
          await db
            .update(tables)
            .set({ status: 'available', browsingStartedAt: null, sessionStartedAt: now })
            .where(and(eq(tables.id, tbl.id), eq(tables.tenantId, tenantId)));
          await db
            .update(qrSessions)
            .set({ isClosed: true, expiresAt: now })
            .where(
              and(
                eq(qrSessions.tenantId, tenantId),
                eq(qrSessions.tableId, tbl.id),
                eq(qrSessions.isClosed, false),
              ),
            );
          await insertBrainDecision({
            tenantId,
            pillar: 'qr_floor',
            actionType: 'qr_paid_auto_released',
            title: `Mesa ${tbl.code} liberada automáticamente tras cobro completo`,
            reason: `Todos los pedidos fueron entregados y cobrados hace más de ${config.qrAutoReleasePaidMinutes} min sin solicitudes pendientes.`,
            status: 'executed',
            entityType: 'Table',
            entityId: String(tbl.id),
            impactLabel: 'Rotación acelerada',
            undoPayloadJson: {
              kind: 'table_status',
              tableId: tbl.id,
              tableCode: tbl.code,
              previousStatus: 'occupied',
              targetStatus: 'available',
            },
          });
          changedTables += 1;
          decisionsCreated += 1;
        } else {
          const pending = await hasOpenPendingDecision({
            tenantId,
            pillar: 'qr_floor',
            actionType: 'qr_paid_auto_released',
            entityId: String(tbl.id),
          });
          if (!pending) {
            await insertBrainDecision({
              tenantId,
              pillar: 'qr_floor',
              actionType: 'qr_paid_auto_released',
              title: `Sugerencia: liberar Mesa ${tbl.code} (cuenta saldada)`,
              reason: `Cuenta 100% cobrada y pedidos entregados hace > ${config.qrAutoReleasePaidMinutes} min.`,
              status: 'pending_approval',
              entityType: 'Table',
              entityId: String(tbl.id),
              impactLabel: 'Liberar mesa',
              undoPayloadJson: {
                kind: 'table_status',
                tableId: tbl.id,
                tableCode: tbl.code,
                previousStatus: 'occupied',
                targetStatus: 'available',
              },
            });
            decisionsCreated += 1;
          }
        }
      }
    }
  }

  return { changedTables, decisionsCreated };
}

// ============================================================================
// PILLAR 2: ESCUDO ANTI-COLAPSO KDS
// ============================================================================

export async function evaluateKdsShieldForTenant(
  tenantId: number,
  options?: { configOverride?: typeof brainConfigs.$inferSelect; modeOverride?: BrainAutonomyMode },
): Promise<{
  changed: boolean;
  shieldLevel: BrainKdsShieldLevel;
  activeQueueCount: number;
  decisionsCreated: number;
}> {
  try {
    let config = options?.configOverride;
    let mode = options?.modeOverride;
    if (!config || !mode) {
      const active = await isBrainEntitledAndActive(tenantId);
      if (!active) {
        return { changed: false, shieldLevel: 'normal', activeQueueCount: 0, decisionsCreated: 0 };
      }
      config = active.config;
      mode = active.mode;
    }

    if (!config.kdsShieldEnabled) {
      return {
        changed: false,
        shieldLevel: config.kdsShieldLevel as BrainKdsShieldLevel,
        activeQueueCount: config.kdsCurrentLoadCount,
        decisionsCreated: 0,
      };
    }

    const [tenantRow, activeOrders] = await Promise.all([
      db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1).then((r) => r[0]),
      db
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(
            eq(orders.tenantId, tenantId),
            inArray(orders.status, [...ACTIVE_KDS_STATUSES]),
          ),
        ),
    ]);
    if (!tenantRow) {
      return { changed: false, shieldLevel: 'normal', activeQueueCount: 0, decisionsCreated: 0 };
    }

    const activeQueueCount = activeOrders.length;
    const prevLevel = (config.kdsShieldLevel || 'normal') as BrainKdsShieldLevel;
    const targetLevel = evaluateKdsLoadState({
      activeQueueCount,
      warningThreshold: config.kdsWarningThresholdOrders,
      criticalThreshold: config.kdsCriticalThresholdOrders,
    });

    const baseEtaMinutes = Math.max(
      10,
      tenantRow.deliveryEtaMinutes - (config.kdsAppliedExtraMinutes || 0),
    );

    const nextExtraMinutes =
      targetLevel === 'critical'
        ? config.kdsWarningExtraMinutes + 15
        : targetLevel === 'warning'
          ? config.kdsWarningExtraMinutes
          : 0;
    const nextEtaMinutes = Math.min(180, baseEtaMinutes + nextExtraMinutes);

    let nextDeliveryEnabled = tenantRow.deliveryEnabled;
    let nextAutoPausedDelivery = config.kdsAutoPausedDelivery;

    if (targetLevel === 'critical' && config.kdsPauseDeliveryOnCritical) {
      if (tenantRow.deliveryEnabled) {
        nextDeliveryEnabled = false;
        nextAutoPausedDelivery = true;
      }
    } else if (config.kdsAutoPausedDelivery) {
      nextDeliveryEnabled = true;
      nextAutoPausedDelivery = false;
    }

    const etaChanged = nextEtaMinutes !== tenantRow.deliveryEtaMinutes;
    const deliveryChanged = nextDeliveryEnabled !== tenantRow.deliveryEnabled;
    const levelChanged = prevLevel !== targetLevel;

    if (!levelChanged && !etaChanged && !deliveryChanged) {
      if (config.kdsCurrentLoadCount !== activeQueueCount) {
        await db
          .update(brainConfigs)
          .set({ kdsCurrentLoadCount: activeQueueCount })
          .where(eq(brainConfigs.id, config.id));
      }
      return { changed: false, shieldLevel: targetLevel, activeQueueCount, decisionsCreated: 0 };
    }

    if (mode === 'copilot') {
      await db
        .update(brainConfigs)
        .set({ kdsCurrentLoadCount: activeQueueCount })
        .where(eq(brainConfigs.id, config.id));

      if (targetLevel !== 'normal' || config.kdsAppliedExtraMinutes > 0 || config.kdsAutoPausedDelivery) {
        const actionType =
          targetLevel === 'normal'
            ? 'kds_shield_restored'
            : targetLevel === 'critical'
              ? 'kds_shield_critical'
              : 'kds_shield_warning';
        const pending = await hasOpenPendingDecision({
          tenantId,
          pillar: 'kds_shield',
          actionType,
          entityId: String(tenantId),
        });
        if (!pending) {
          await insertBrainDecision({
            tenantId,
            pillar: 'kds_shield',
            actionType,
            title:
              targetLevel === 'normal'
                ? 'Cocina estabilizada: sugerir restaurar demora base'
                : `Cola KDS en ${activeQueueCount} pedidos: sugerir sumar +${nextExtraMinutes} min`,
            reason:
              targetLevel === 'normal'
                ? `La cola bajó a ${activeQueueCount} pedidos activos. Podés volver la demora a ${nextEtaMinutes} min.`
                : `Se superó el umbral KDS (${activeQueueCount} pedidos activos). Se sugiere llevar demora de ${tenantRow.deliveryEtaMinutes} a ${nextEtaMinutes} min${nextDeliveryEnabled !== tenantRow.deliveryEnabled ? ' y pausar delivery temporalmente' : ''}.`,
            status: 'pending_approval',
            entityType: 'Tenant',
            entityId: String(tenantId),
            impactLabel: `Demora ${tenantRow.deliveryEtaMinutes} -> ${nextEtaMinutes} min`,
            undoPayloadJson: {
              kind: 'kds_override',
              previousEtaMinutes: tenantRow.deliveryEtaMinutes,
              newEtaMinutes: nextEtaMinutes,
              previousDeliveryEnabled: tenantRow.deliveryEnabled,
              newDeliveryEnabled: nextDeliveryEnabled,
              previousLevel: prevLevel,
              newLevel: targetLevel,
              appliedExtraMinutes: nextExtraMinutes,
              pausedDelivery: nextAutoPausedDelivery,
            },
          });
          return { changed: false, shieldLevel: prevLevel, activeQueueCount, decisionsCreated: 1 };
        }
      }
      return { changed: false, shieldLevel: prevLevel, activeQueueCount, decisionsCreated: 0 };
    }

    await db.transaction(async (tx) => {
      await tx
        .update(tenants)
        .set({
          deliveryEtaMinutes: nextEtaMinutes,
          deliveryEnabled: nextDeliveryEnabled,
        })
        .where(eq(tenants.id, tenantId));

      await tx
        .update(brainConfigs)
        .set({
          kdsCurrentLoadCount: activeQueueCount,
          kdsShieldLevel: targetLevel,
          kdsAppliedExtraMinutes: nextExtraMinutes,
          kdsAutoPausedDelivery: nextAutoPausedDelivery,
          updatedAt: new Date(),
        })
        .where(eq(brainConfigs.id, config.id));
    });

    await invalidateTenantMenuCache(tenantId, tenantRow.slug);

    const isRestore = targetLevel === 'normal';
    const title = isRestore
      ? `Escudo KDS restaurado: demora vuelve a ${nextEtaMinutes} min`
      : targetLevel === 'critical'
        ? `Escudo KDS Crítico (${activeQueueCount} comandas): demora +${nextExtraMinutes} min${nextAutoPausedDelivery ? ' y delivery pausado' : ''}`
        : `Escudo KDS Alerta (${activeQueueCount} comandas): demora ajustada a ${nextEtaMinutes} min`;

    const reason = isRestore
      ? `La cola activa bajó a ${activeQueueCount} pedidos (< umbral ${config.kdsWarningThresholdOrders}). Se restauró la promesa de entrega original.`
      : `Cola activa alcanzó ${activeQueueCount} comandas en Cocina/Barra. Se protegió el tiempo prometido pasando de ${tenantRow.deliveryEtaMinutes} a ${nextEtaMinutes} min.`;

    const impactLabel = deliveryChanged
      ? nextDeliveryEnabled
        ? `Delivery reactivado · ${nextEtaMinutes}m`
        : `Delivery pausado · ${nextEtaMinutes}m`
      : `ETA ${tenantRow.deliveryEtaMinutes}m -> ${nextEtaMinutes}m`;

    await insertBrainDecision({
      tenantId,
      pillar: 'kds_shield',
      actionType: isRestore
        ? 'kds_shield_restored'
        : targetLevel === 'critical'
          ? 'kds_shield_critical'
          : 'kds_shield_warning',
      title,
      reason,
      status: 'executed',
      entityType: 'Tenant',
      entityId: String(tenantId),
      impactLabel,
      undoPayloadJson: {
        kind: 'kds_override',
        previousEtaMinutes: tenantRow.deliveryEtaMinutes,
        newEtaMinutes: nextEtaMinutes,
        previousDeliveryEnabled: tenantRow.deliveryEnabled,
        newDeliveryEnabled: nextDeliveryEnabled,
        previousLevel: prevLevel,
        newLevel: targetLevel,
        appliedExtraMinutes: nextExtraMinutes,
        pausedDelivery: nextAutoPausedDelivery,
      },
    });

    await writeAudit({
      tenantId,
      actorUid: 'siberica-brain',
      actorEmail: 'SIBERICA Brain',
      actorRole: 'restaurant_admin',
      action: isRestore ? 'BRAIN_KDS_SHIELD_RESTORED' : 'BRAIN_KDS_SHIELD_ACTIVATED',
      entityType: 'Tenant',
      entityId: String(tenantId),
      details: `${title}. ${reason}`,
    });

    return { changed: true, shieldLevel: targetLevel, activeQueueCount, decisionsCreated: 1 };
  } catch (err) {
    console.warn('[SIBERICA Brain] Error en evaluateKdsShieldForTenant:', err);
    return { changed: false, shieldLevel: 'normal', activeQueueCount: 0, decisionsCreated: 0 };
  }
}

// ============================================================================
// PILLAR 3A: ESCUDO DE MÁRGENES POR COSTO DE INSUMOS
// ============================================================================

export async function evaluateMarginShieldForTenant(
  tenantId: number,
  options?: { configOverride?: typeof brainConfigs.$inferSelect; modeOverride?: BrainAutonomyMode },
): Promise<{ adjustedCount: number; alertsCreated: number }> {
  try {
    let config = options?.configOverride;
    let mode = options?.modeOverride;
    if (!config || !mode) {
      const active = await isBrainEntitledAndActive(tenantId);
      if (!active) return { adjustedCount: 0, alertsCreated: 0 };
      config = active.config;
      mode = active.mode;
    }

    if (!config.marginShieldEnabled) {
      return { adjustedCount: 0, alertsCreated: 0 };
    }

    const { prodRows, ingMap, recipesByProd } = await computeProductEffectiveCosts(tenantId);
    let adjustedCount = 0;
    let alertsCreated = 0;

    for (const prod of prodRows) {
      if (!prod.isAvailable) continue;
      const { costCents, costSource } = resolveProductCostInfo(prod, recipesByProd, ingMap);
      if (costCents <= 0) continue;

      const { marginPct } = computeProductMargin(prod.priceCents, costCents);
      if (marginPct === null || marginPct >= config.minTargetMarginPct) continue;

      const suggestedPriceCents = computeSuggestedPriceCents(
        costCents,
        config.minTargetMarginPct,
        config.priceRoundingStepPesos,
      );
      if (suggestedPriceCents <= prod.priceCents) continue;

      const canAutoExecute = mode === 'autopilot' && config.marginAutoAdjustPrices;
      const sourceLabel = costSource === 'recipe' ? 'receta e insumos' : 'costo unitario cargado';

      if (canAutoExecute) {
        await db
          .update(products)
          .set({ priceCents: suggestedPriceCents })
          .where(and(eq(products.id, prod.id), eq(products.tenantId, tenantId)));

        await insertBrainDecision({
          tenantId,
          pillar: 'margin_shield',
          actionType: 'margin_price_adjusted',
          title: `Precio ajustado en "${prod.name}": $${Math.round(prod.priceCents / 100)} -> $${Math.round(suggestedPriceCents / 100)}`,
          reason: `El margen por ${sourceLabel} cayó a ${marginPct}% (objetivo mínimo ${config.minTargetMarginPct}%). Redondeado a múltiplos de $${config.priceRoundingStepPesos}.`,
          status: 'executed',
          entityType: 'Product',
          entityId: String(prod.id),
          impactLabel: `Margen ${marginPct}% -> >=${config.minTargetMarginPct}%`,
          undoPayloadJson: {
            kind: 'product_price',
            productId: prod.id,
            productName: prod.name,
            previousPriceCents: prod.priceCents,
            newPriceCents: suggestedPriceCents,
            costCents,
          },
        });
        adjustedCount += 1;
      } else {
        const pending = await hasOpenPendingDecision({
          tenantId,
          pillar: 'margin_shield',
          actionType: 'margin_price_adjusted',
          entityId: String(prod.id),
        });
        if (!pending) {
          await insertBrainDecision({
            tenantId,
            pillar: 'margin_shield',
            actionType: 'margin_price_adjusted',
            title: `Alerta de margen en "${prod.name}" (${marginPct}%): sugerir $${Math.round(suggestedPriceCents / 100)}`,
            reason: `Costo actual $${Math.round(costCents / 100)} (${sourceLabel}) deja el margen debajo del ${config.minTargetMarginPct}% objetivo.`,
            status: 'pending_approval',
            entityType: 'Product',
            entityId: String(prod.id),
            impactLabel: `+$${Math.round((suggestedPriceCents - prod.priceCents) / 100)} / u.`,
            undoPayloadJson: {
              kind: 'product_price',
              productId: prod.id,
              productName: prod.name,
              previousPriceCents: prod.priceCents,
              newPriceCents: suggestedPriceCents,
              costCents,
            },
          });
          alertsCreated += 1;
        }
      }
    }

    if (adjustedCount > 0) {
      await invalidateTenantMenuCache(tenantId);
      await invalidateTenantRagCache(tenantId);
    }

    return { adjustedCount, alertsCreated };
  } catch (err) {
    console.warn('[SIBERICA Brain] Error en evaluateMarginShieldForTenant:', err);
    return { adjustedCount: 0, alertsCreated: 0 };
  }
}

// ============================================================================
// PILLAR 3B: OFERTAS FLASH AUTÓNOMAS ANTI-MERMA CON MARGEN PROTEGIDO
// ============================================================================

async function computeAntiWasteCandidates(
  tenantId: number,
  config: typeof brainConfigs.$inferSelect,
): Promise<{
  occupancyPct: number;
  eligibleByOccupancy: boolean;
  candidates: BrainAntiWasteCandidate[];
  activeProductOfferIds: Set<number>;
}> {
  const now = new Date();
  const [{ summary }, { prodRows, ingMap, recipesByProd }, liveOffers] = await Promise.all([
    computeSalonMetrics(tenantId),
    computeProductEffectiveCosts(tenantId),
    db
      .select({ productId: flashOffers.productId })
      .from(flashOffers)
      .where(
        and(
          eq(flashOffers.tenantId, tenantId),
          eq(flashOffers.isActive, true),
          gt(flashOffers.endsAt, now),
        ),
      ),
  ]);

  const activeProductOfferIds = new Set<number>(
    liveOffers.map((o) => o.productId).filter((id): id is number => Boolean(id)),
  );

  const eligibleByOccupancy = summary.occupancyPct <= config.autoFlashOccupancyMaxPct;
  const candidates: BrainAntiWasteCandidate[] = [];

  for (const prod of prodRows) {
    if (!prod.isAvailable || activeProductOfferIds.has(prod.id)) continue;
    const { costCents, unitStockIng } = resolveProductCostInfo(prod, recipesByProd, ingMap);
    if (!unitStockIng || costCents <= 0) continue;

    const currentUnits = Math.max(0, Math.round(unitStockIng.currentStockMilli / 1000));
    const minUnits = Math.max(1, Math.round(unitStockIng.minStockMilli / 1000));
    const surplusThreshold = Math.max(4, minUnits * 2);
    if (currentUnits < surplusThreshold) continue;

    const discountCalc = computeProtectedFlashDiscountPct({
      priceCents: prod.priceCents,
      costCents,
      minProtectedMarginPct: config.autoFlashMinProtectedMarginPct,
      maxDiscountPct: config.autoFlashMaxDiscountPct,
    });
    if (!discountCalc.feasible) continue;

    candidates.push({
      productId: prod.id,
      productName: prod.name,
      currentUnits,
      priceCents: prod.priceCents,
      costCents,
      recommendedDiscountPct: discountCalc.discountPercent,
      protectedFlashPriceCents: discountCalc.flashPriceCents,
      protectedMarginPct: discountCalc.resultingMarginPct,
    });
  }

  candidates.sort((a, b) => b.currentUnits - a.currentUnits);
  return {
    occupancyPct: summary.occupancyPct,
    eligibleByOccupancy,
    candidates,
    activeProductOfferIds,
  };
}

async function evaluateAutoFlashAntiWasteForTenant(
  tenantId: number,
  config: typeof brainConfigs.$inferSelect,
  mode: BrainAutonomyMode,
): Promise<{ launchedCount: number; proposedCount: number }> {
  if (!config.autoFlashAntiWasteEnabled) {
    return { launchedCount: 0, proposedCount: 0 };
  }

  const ent = await getTenantEntitlements(tenantId);
  if (!ent.plan.featuresJson.flashOffers) {
    return { launchedCount: 0, proposedCount: 0 };
  }

  const { occupancyPct, eligibleByOccupancy, candidates } = await computeAntiWasteCandidates(
    tenantId,
    config,
  );
  if (!eligibleByOccupancy || candidates.length === 0) {
    return { launchedCount: 0, proposedCount: 0 };
  }

  const topCandidate = candidates[0];
  const flashUnitsQuota = Math.max(2, Math.min(25, Math.ceil(topCandidate.currentUnits * 0.4)));
  const durationMinutes = Math.max(15, Math.min(240, config.autoFlashDurationMinutes));
  const title = `${topCandidate.recommendedDiscountPct}% OFF Flash · ${topCandidate.productName}`.slice(
    0,
    90,
  );

  if (mode === 'autopilot') {
    const startsAt = new Date();
    const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);

    const [createdOffer] = await db
      .insert(flashOffers)
      .values({
        tenantId,
        branchId: null,
        productId: topCandidate.productId,
        title,
        description: `Oferta Flash Anti-Merma automática · Margen protegido ${topCandidate.protectedMarginPct}%`,
        discountType: 'percent',
        discountPercent: topCandidate.recommendedDiscountPct,
        originalPriceCents: topCandidate.priceCents,
        flashPriceCents: topCandidate.protectedFlashPriceCents,
        totalUnits: flashUnitsQuota,
        claimedUnits: 0,
        channel: 'all',
        startsAt,
        endsAt,
        isActive: true,
        createdByEmail: 'siberica-brain@system',
      })
      .returning();

    await invalidateTenantMenuCache(tenantId);

    await insertBrainDecision({
      tenantId,
      pillar: 'flash_anti_waste',
      actionType: 'auto_flash_launched',
      title: `Oferta Flash lanzada: "${title}" (${flashUnitsQuota} u.)`,
      reason: `Ocupación del salón en ${occupancyPct}% (<= ${config.autoFlashOccupancyMaxPct}%) y excedente de ${topCandidate.currentUnits} u. Descuento calculado respetando margen mínimo protegido (${topCandidate.protectedMarginPct}% >= ${config.autoFlashMinProtectedMarginPct}%).`,
      status: 'executed',
      entityType: 'FlashOffer',
      entityId: String(createdOffer.id),
      impactLabel: `Margen ${topCandidate.protectedMarginPct}% protegido`,
      undoPayloadJson: {
        kind: 'flash_offer',
        flashOfferId: createdOffer.id,
        productId: topCandidate.productId,
        productName: topCandidate.productName,
        title,
        discountPercent: topCandidate.recommendedDiscountPct,
        totalUnits: flashUnitsQuota,
        durationMinutes,
      },
    });

    await writeAudit({
      tenantId,
      actorUid: 'siberica-brain',
      actorEmail: 'SIBERICA Brain',
      actorRole: 'restaurant_admin',
      action: 'BRAIN_AUTO_FLASH_LAUNCHED',
      entityType: 'FlashOffer',
      entityId: String(createdOffer.id),
      details: `SIBERICA Brain lanzó Oferta Flash "${title}" (${flashUnitsQuota} u. por ${durationMinutes} min).`,
    });

    return { launchedCount: 1, proposedCount: 0 };
  }

  const pending = await hasOpenPendingDecision({
    tenantId,
    pillar: 'flash_anti_waste',
    actionType: 'auto_flash_launched',
    entityId: String(topCandidate.productId),
  });
  if (pending) {
    return { launchedCount: 0, proposedCount: 0 };
  }

  await insertBrainDecision({
    tenantId,
    pillar: 'flash_anti_waste',
    actionType: 'auto_flash_launched',
    title: `Sugerir Flash Anti-Merma: "${title}"`,
    reason: `Salón al ${occupancyPct}% y ${topCandidate.currentUnits} u. en stock. Con ${topCandidate.recommendedDiscountPct}% OFF mantiene margen protegido de ${topCandidate.protectedMarginPct}%.`,
    status: 'pending_approval',
    entityType: 'Product',
    entityId: String(topCandidate.productId),
    impactLabel: `${flashUnitsQuota} u. · ${durationMinutes} min`,
    undoPayloadJson: {
      kind: 'flash_offer',
      productId: topCandidate.productId,
      productName: topCandidate.productName,
      title,
      discountPercent: topCandidate.recommendedDiscountPct,
      totalUnits: flashUnitsQuota,
      durationMinutes,
    },
  });

  return { launchedCount: 0, proposedCount: 1 };
}

// ============================================================================
// WORKSPACE, CONFIG, EVALUATOR, BITÁCORA ACTIONS & MULTI-TENANT SWEEP
// ============================================================================

export async function getBrainWorkspace(tenantId: number): Promise<BrainWorkspacePayload> {
  await assertTenantFeature(
    tenantId,
    'sibericaBrain',
    'SIBERICA Brain (Piloto Automático Operativo · Enterprise)',
  );

  const cfgRow = await ensureBrainConfigRow(tenantId);
  const config = serializeBrainConfig(cfgRow);

  const [
    [tenantRow],
    salonMetrics,
    activeKdsOrders,
    { prodRows, ingMap, recipesByProd },
    antiWaste,
    decisionRows,
  ] = await Promise.all([
    db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
    computeSalonMetrics(tenantId),
    db
      .select({ id: orders.id, itemsJson: orders.itemsJson })
      .from(orders)
      .where(
        and(eq(orders.tenantId, tenantId), inArray(orders.status, [...ACTIVE_KDS_STATUSES])),
      ),
    computeProductEffectiveCosts(tenantId),
    computeAntiWasteCandidates(tenantId, cfgRow),
    db
      .select()
      .from(brainDecisions)
      .where(eq(brainDecisions.tenantId, tenantId))
      .orderBy(desc(brainDecisions.id))
      .limit(80),
  ]);

  const marginItems: BrainMarginItem[] = [];
  let trackedProductsCount = 0;
  let belowMarginCount = 0;

  for (const prod of prodRows) {
    const { costCents, costSource } = resolveProductCostInfo(prod, recipesByProd, ingMap);
    const { marginPct } = costCents > 0 ? computeProductMargin(prod.priceCents, costCents) : { marginPct: null };
    const suggestedPriceCents =
      costCents > 0
        ? computeSuggestedPriceCents(costCents, config.minTargetMarginPct, config.priceRoundingStepPesos)
        : null;
    const belowTarget =
      marginPct !== null && prod.isAvailable && marginPct < config.minTargetMarginPct;

    if (costCents > 0) trackedProductsCount += 1;
    if (belowTarget) belowMarginCount += 1;

    marginItems.push({
      productId: prod.id,
      productName: prod.name,
      priceCents: prod.priceCents,
      costCents,
      costSource,
      marginPct,
      suggestedPriceCents,
      belowTarget,
      isAvailable: prod.isAvailable,
    });
  }

  marginItems.sort((a, b) => {
    if (a.belowTarget !== b.belowTarget) return a.belowTarget ? -1 : 1;
    return (a.marginPct ?? 999) - (b.marginPct ?? 999);
  });

  const avgPrepMinutes =
    prodRows.length > 0
      ? Math.round(prodRows.reduce((s, p) => s + (p.prepMinutes || 15), 0) / prodRows.length)
      : 15;
  const effectiveEtaMinutes = tenantRow?.deliveryEtaMinutes || 40;
  const baseEtaMinutes = Math.max(10, effectiveEtaMinutes - config.kdsAppliedExtraMinutes);

  return {
    config,
    decisions: decisionRows.map(serializeBrainDecision),
    liveSnapshot: {
      salon: salonMetrics.summary,
      kds: {
        activeQueueCount: activeKdsOrders.length,
        avgPrepMinutes,
        shieldLevel: config.kdsShieldLevel,
        appliedExtraMinutes: config.kdsAppliedExtraMinutes,
        autoPausedDelivery: config.kdsAutoPausedDelivery,
        baseEtaMinutes,
        effectiveEtaMinutes,
        deliveryEnabled: Boolean(tenantRow?.deliveryEnabled),
      },
      margins: {
        trackedProductsCount,
        belowMarginCount,
        items: marginItems,
      },
      antiWaste: {
        currentOccupancyPct: antiWaste.occupancyPct,
        eligibleByOccupancy: antiWaste.eligibleByOccupancy,
        candidates: antiWaste.candidates,
      },
    },
  };
}

export async function updateBrainConfig(
  actor: { uid: string; email: string; tenantId: number },
  input: Partial<{
    enabled: boolean;
    autonomyMode: BrainAutonomyMode;
    qrAutoOccupancyEnabled: boolean;
    qrBrowsingTimeoutMinutes: number;
    qrAutoReleasePaidMinutes: number;
    kdsShieldEnabled: boolean;
    kdsWarningThresholdOrders: number;
    kdsCriticalThresholdOrders: number;
    kdsWarningExtraMinutes: number;
    kdsPauseDeliveryOnCritical: boolean;
    marginShieldEnabled: boolean;
    minTargetMarginPct: number;
    marginAutoAdjustPrices: boolean;
    priceRoundingStepPesos: number;
    autoFlashAntiWasteEnabled: boolean;
    autoFlashOccupancyMaxPct: number;
    autoFlashMinProtectedMarginPct: number;
    autoFlashDurationMinutes: number;
    autoFlashMaxDiscountPct: number;
  }>,
): Promise<BrainConfigRecord> {
  await assertTenantFeature(
    actor.tenantId,
    'sibericaBrain',
    'SIBERICA Brain (Piloto Automático Operativo · Enterprise)',
  );

  const existing = await ensureBrainConfigRow(actor.tenantId);
  const clamp = (val: unknown, fallback: number, min: number, max: number) => {
    if (val === undefined) return fallback;
    const n = Math.round(Number(val));
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  };

  const nextWarning = clamp(input.kdsWarningThresholdOrders, existing.kdsWarningThresholdOrders, 2, 100);
  const nextCritical = Math.max(
    nextWarning + 2,
    clamp(input.kdsCriticalThresholdOrders, existing.kdsCriticalThresholdOrders, 4, 150),
  );
  const nextMode: BrainAutonomyMode =
    input.autonomyMode === 'copilot' ||
    input.autonomyMode === 'balanced' ||
    input.autonomyMode === 'autopilot'
      ? input.autonomyMode
      : (existing.autonomyMode as BrainAutonomyMode);

  const nextEnabled = typeof input.enabled === 'boolean' ? input.enabled : existing.enabled;

  // If pausing Brain while KDS overrides are active, cleanly restore base ETA / delivery
  let resetKdsOverrides = false;
  if (!nextEnabled && (existing.kdsAppliedExtraMinutes > 0 || existing.kdsAutoPausedDelivery)) {
    const [tenantRow] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.id, actor.tenantId))
      .limit(1);
    if (tenantRow) {
      const restoredEta = Math.max(10, tenantRow.deliveryEtaMinutes - existing.kdsAppliedExtraMinutes);
      await db
        .update(tenants)
        .set({
          deliveryEtaMinutes: restoredEta,
          deliveryEnabled: existing.kdsAutoPausedDelivery ? true : tenantRow.deliveryEnabled,
        })
        .where(eq(tenants.id, actor.tenantId));
      await invalidateTenantMenuCache(actor.tenantId, tenantRow.slug);
    }
    resetKdsOverrides = true;
  }

  const [updated] = await db
    .update(brainConfigs)
    .set({
      enabled: nextEnabled,
      autonomyMode: nextMode,
      qrAutoOccupancyEnabled:
        typeof input.qrAutoOccupancyEnabled === 'boolean'
          ? input.qrAutoOccupancyEnabled
          : existing.qrAutoOccupancyEnabled,
      qrBrowsingTimeoutMinutes: clamp(
        input.qrBrowsingTimeoutMinutes,
        existing.qrBrowsingTimeoutMinutes,
        2,
        120,
      ),
      qrAutoReleasePaidMinutes: clamp(
        input.qrAutoReleasePaidMinutes,
        existing.qrAutoReleasePaidMinutes,
        2,
        120,
      ),
      kdsShieldEnabled:
        typeof input.kdsShieldEnabled === 'boolean'
          ? input.kdsShieldEnabled
          : existing.kdsShieldEnabled,
      kdsWarningThresholdOrders: nextWarning,
      kdsCriticalThresholdOrders: nextCritical,
      kdsWarningExtraMinutes: clamp(
        input.kdsWarningExtraMinutes,
        existing.kdsWarningExtraMinutes,
        5,
        90,
      ),
      kdsPauseDeliveryOnCritical:
        typeof input.kdsPauseDeliveryOnCritical === 'boolean'
          ? input.kdsPauseDeliveryOnCritical
          : existing.kdsPauseDeliveryOnCritical,
      ...(resetKdsOverrides
        ? {
            kdsShieldLevel: 'normal',
            kdsAppliedExtraMinutes: 0,
            kdsAutoPausedDelivery: false,
          }
        : {}),
      marginShieldEnabled:
        typeof input.marginShieldEnabled === 'boolean'
          ? input.marginShieldEnabled
          : existing.marginShieldEnabled,
      minTargetMarginPct: clamp(input.minTargetMarginPct, existing.minTargetMarginPct, 10, 80),
      marginAutoAdjustPrices:
        typeof input.marginAutoAdjustPrices === 'boolean'
          ? input.marginAutoAdjustPrices
          : existing.marginAutoAdjustPrices,
      priceRoundingStepPesos: clamp(
        input.priceRoundingStepPesos,
        existing.priceRoundingStepPesos,
        10,
        2000,
      ),
      autoFlashAntiWasteEnabled:
        typeof input.autoFlashAntiWasteEnabled === 'boolean'
          ? input.autoFlashAntiWasteEnabled
          : existing.autoFlashAntiWasteEnabled,
      autoFlashOccupancyMaxPct: clamp(
        input.autoFlashOccupancyMaxPct,
        existing.autoFlashOccupancyMaxPct,
        10,
        85,
      ),
      autoFlashMinProtectedMarginPct: clamp(
        input.autoFlashMinProtectedMarginPct,
        existing.autoFlashMinProtectedMarginPct,
        5,
        75,
      ),
      autoFlashDurationMinutes: clamp(
        input.autoFlashDurationMinutes,
        existing.autoFlashDurationMinutes,
        15,
        240,
      ),
      autoFlashMaxDiscountPct: clamp(
        input.autoFlashMaxDiscountPct,
        existing.autoFlashMaxDiscountPct,
        5,
        70,
      ),
      updatedByEmail: actor.email,
      updatedAt: new Date(),
    })
    .where(eq(brainConfigs.tenantId, actor.tenantId))
    .returning();

  if (existing.enabled !== updated.enabled) {
    await insertBrainDecision({
      tenantId: actor.tenantId,
      pillar: 'system',
      actionType: updated.enabled ? 'brain_resumed' : 'brain_paused',
      title: updated.enabled
        ? `SIBERICA Brain activado (${updated.autonomyMode})`
        : 'SIBERICA Brain pausado manualmente en 1 clic',
      reason: updated.enabled
        ? `Operado por ${actor.email}. Las reglas autónomas están monitoreando el salón, KDS y márgenes.`
        : `Pausado por ${actor.email}. Todas las acciones automáticas quedaron detenidas${resetKdsOverrides ? ' y se restauraron los tiempos base de entrega' : ''}.`,
      status: 'executed',
      entityType: 'BrainConfig',
      entityId: String(updated.id),
      impactLabel: updated.enabled ? 'Activo' : 'Pausado',
      undoPayloadJson: null,
    });
  }

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'BRAIN_CONFIG_UPDATED',
    entityType: 'BrainConfig',
    entityId: String(updated.id),
    details: `SIBERICA Brain ${updated.enabled ? 'ACTIVO' : 'PAUSADO'} · Modo ${updated.autonomyMode}.`,
  });

  return serializeBrainConfig(updated);
}

export async function updateProductDirectCost(
  actor: { uid: string; email: string; tenantId: number },
  productId: number,
  costPesos: number,
) {
  await assertTenantFeature(
    actor.tenantId,
    'sibericaBrain',
    'SIBERICA Brain (Piloto Automático Operativo · Enterprise)',
  );

  const parsedCost = Number(costPesos);
  if (!Number.isFinite(parsedCost) || parsedCost < 0) {
    throw new Error('Ingresá un costo unitario válido mayor o igual a $0.');
  }
  const costCents = Math.round(parsedCost * 100);

  const [updated] = await db
    .update(products)
    .set({ costCents })
    .where(and(eq(products.id, productId), eq(products.tenantId, actor.tenantId)))
    .returning();
  if (!updated) throw new Error('Plato no encontrado en este restaurante.');

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'PRODUCT_COST_UPDATED',
    entityType: 'Product',
    entityId: String(updated.id),
    details: `Costo directo de "${updated.name}" actualizado a $${Math.round(costCents / 100)}.`,
  });

  const active = await isBrainEntitledAndActive(actor.tenantId);
  if (active) {
    await evaluateMarginShieldForTenant(actor.tenantId, {
      configOverride: active.config,
      modeOverride: active.mode,
    });
  }

  return updated;
}

export async function runBrainSweepForTenant(
  tenantId: number,
  options?: { forceIfDisabled?: boolean; requireEnterpriseFeature?: boolean },
): Promise<{
  ran: boolean;
  changedTables: number;
  kdsChanged: boolean;
  marginsAdjusted: number;
  flashLaunched: number;
  decisionsCreated: number;
}> {
  if (options?.requireEnterpriseFeature) {
    await assertTenantFeature(
      tenantId,
      'sibericaBrain',
      'SIBERICA Brain (Piloto Automático Operativo · Enterprise)',
    );
  } else {
    const ent = await getTenantEntitlements(tenantId);
    if (ent.isSubscriptionBlocked || !ent.plan.featuresJson.sibericaBrain) {
      return {
        ran: false,
        changedTables: 0,
        kdsChanged: false,
        marginsAdjusted: 0,
        flashLaunched: 0,
        decisionsCreated: 0,
      };
    }
  }

  const cfg = await ensureBrainConfigRow(tenantId);
  if (!cfg.enabled && !options?.forceIfDisabled) {
    return {
      ran: false,
      changedTables: 0,
      kdsChanged: false,
      marginsAdjusted: 0,
      flashLaunched: 0,
      decisionsCreated: 0,
    };
  }

  const mode: BrainAutonomyMode =
    cfg.autonomyMode === 'copilot' || cfg.autonomyMode === 'balanced'
      ? cfg.autonomyMode
      : 'autopilot';

  const qrRes = await evaluateQrFloorForTenant(tenantId, cfg, mode);
  const kdsRes = await evaluateKdsShieldForTenant(tenantId, {
    configOverride: cfg,
    modeOverride: mode,
  });
  const marginRes = await evaluateMarginShieldForTenant(tenantId, {
    configOverride: cfg,
    modeOverride: mode,
  });
  const flashRes = await evaluateAutoFlashAntiWasteForTenant(tenantId, cfg, mode);

  await db
    .update(brainConfigs)
    .set({ lastEvaluatedAt: new Date() })
    .where(eq(brainConfigs.id, cfg.id));

  return {
    ran: true,
    changedTables: qrRes.changedTables,
    kdsChanged: kdsRes.changed,
    marginsAdjusted: marginRes.adjustedCount,
    flashLaunched: flashRes.launchedCount,
    decisionsCreated:
      qrRes.decisionsCreated +
      kdsRes.decisionsCreated +
      marginRes.alertsCreated +
      marginRes.adjustedCount +
      flashRes.launchedCount +
      flashRes.proposedCount,
  };
}

export async function revertBrainDecision(
  actor: { uid: string; email: string; tenantId: number },
  decisionId: number,
): Promise<{ decision: BrainDecisionRecord; affectedArea: string }> {
  await assertTenantFeature(
    actor.tenantId,
    'sibericaBrain',
    'SIBERICA Brain (Piloto Automático Operativo · Enterprise)',
  );

  const [decision] = await db
    .select()
    .from(brainDecisions)
    .where(and(eq(brainDecisions.id, decisionId), eq(brainDecisions.tenantId, actor.tenantId)))
    .limit(1);
  if (!decision) throw new Error('Decisión no encontrada en la Bitácora.');
  if (decision.status !== 'executed' && decision.status !== 'approved') {
    throw new Error('Solo se pueden deshacer decisiones que fueron ejecutadas.');
  }

  const undo = (decision.undoPayloadJson || null) as BrainDecisionUndoPayload | null;
  if (!undo || !undo.kind) {
    throw new Error('Esta entrada de bitácora es informativa y no tiene acción reversible.');
  }

  let affectedArea = 'brain';
  if (undo.kind === 'table_status') {
    await db
      .update(tables)
      .set({
        status: undo.previousStatus,
        browsingStartedAt: undo.previousStatus === 'browsing' ? new Date() : null,
      })
      .where(and(eq(tables.id, undo.tableId), eq(tables.tenantId, actor.tenantId)));
    affectedArea = 'tables';
  } else if (undo.kind === 'kds_override') {
    await db
      .update(tenants)
      .set({
        deliveryEtaMinutes: undo.previousEtaMinutes,
        deliveryEnabled: undo.previousDeliveryEnabled,
      })
      .where(eq(tenants.id, actor.tenantId));
    await db
      .update(brainConfigs)
      .set({
        kdsShieldLevel: undo.previousLevel,
        kdsAppliedExtraMinutes: 0,
        kdsAutoPausedDelivery: false,
      })
      .where(eq(brainConfigs.tenantId, actor.tenantId));
    await invalidateTenantMenuCache(actor.tenantId);
    affectedArea = 'tenant';
  } else if (undo.kind === 'product_price') {
    await db
      .update(products)
      .set({ priceCents: undo.previousPriceCents })
      .where(and(eq(products.id, undo.productId), eq(products.tenantId, actor.tenantId)));
    await invalidateTenantMenuCache(actor.tenantId);
    await invalidateTenantRagCache(actor.tenantId);
    affectedArea = 'menu';
  } else if (undo.kind === 'flash_offer') {
    if (undo.flashOfferId) {
      await db
        .update(flashOffers)
        .set({ isActive: false })
        .where(and(eq(flashOffers.id, undo.flashOfferId), eq(flashOffers.tenantId, actor.tenantId)));
      await invalidateTenantMenuCache(actor.tenantId);
    }
    affectedArea = 'flash_offers';
  }

  const [updated] = await db
    .update(brainDecisions)
    .set({
      status: 'reverted',
      revertedByEmail: actor.email,
      revertedAt: new Date(),
    })
    .where(and(eq(brainDecisions.id, decision.id), eq(brainDecisions.tenantId, actor.tenantId)))
    .returning();

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'BRAIN_DECISION_REVERTED',
    entityType: 'BrainDecision',
    entityId: String(updated.id),
    details: `Decisión de SIBERICA Brain #${updated.id} revertida en 1 clic: ${updated.title}.`,
  });

  return { decision: serializeBrainDecision(updated), affectedArea };
}

export async function approveBrainDecision(
  actor: { uid: string; email: string; tenantId: number },
  decisionId: number,
): Promise<{ decision: BrainDecisionRecord; affectedArea: string }> {
  await assertTenantFeature(
    actor.tenantId,
    'sibericaBrain',
    'SIBERICA Brain (Piloto Automático Operativo · Enterprise)',
  );

  const [decision] = await db
    .select()
    .from(brainDecisions)
    .where(and(eq(brainDecisions.id, decisionId), eq(brainDecisions.tenantId, actor.tenantId)))
    .limit(1);
  if (!decision) throw new Error('Propuesta no encontrada en la Bitácora.');
  if (decision.status !== 'pending_approval') {
    throw new Error('Esta decisión ya fue resuelta anteriormente.');
  }

  const payload = (decision.undoPayloadJson || null) as BrainDecisionUndoPayload | null;
  let nextUndoPayload = payload;
  let affectedArea = 'brain';

  if (payload?.kind === 'table_status') {
    const now = new Date();
    await db
      .update(tables)
      .set({
        status: payload.targetStatus,
        browsingStartedAt: payload.targetStatus === 'browsing' ? now : null,
      })
      .where(and(eq(tables.id, payload.tableId), eq(tables.tenantId, actor.tenantId)));
    if (payload.targetStatus === 'available') {
      await db
        .update(qrSessions)
        .set({ isClosed: true, expiresAt: now })
        .where(
          and(
            eq(qrSessions.tenantId, actor.tenantId),
            eq(qrSessions.tableId, payload.tableId),
            eq(qrSessions.isClosed, false),
          ),
        );
    }
    affectedArea = 'tables';
  } else if (payload?.kind === 'kds_override') {
    await db
      .update(tenants)
      .set({
        deliveryEtaMinutes: payload.newEtaMinutes,
        deliveryEnabled: payload.newDeliveryEnabled,
      })
      .where(eq(tenants.id, actor.tenantId));
    await db
      .update(brainConfigs)
      .set({
        kdsShieldLevel: payload.newLevel,
        kdsAppliedExtraMinutes: payload.appliedExtraMinutes,
        kdsAutoPausedDelivery: payload.pausedDelivery,
      })
      .where(eq(brainConfigs.tenantId, actor.tenantId));
    await invalidateTenantMenuCache(actor.tenantId);
    affectedArea = 'tenant';
  } else if (payload?.kind === 'product_price') {
    await db
      .update(products)
      .set({ priceCents: payload.newPriceCents })
      .where(and(eq(products.id, payload.productId), eq(products.tenantId, actor.tenantId)));
    await invalidateTenantMenuCache(actor.tenantId);
    await invalidateTenantRagCache(actor.tenantId);
    affectedArea = 'menu';
  } else if (payload?.kind === 'flash_offer') {
    const [prod] = await db
      .select()
      .from(products)
      .where(and(eq(products.id, payload.productId), eq(products.tenantId, actor.tenantId)))
      .limit(1);
    const originalPriceCents = prod?.priceCents || 0;
    const flashPriceCents =
      originalPriceCents > 0
        ? Math.max(
            100,
            originalPriceCents - Math.round((originalPriceCents * payload.discountPercent) / 100),
          )
        : 0;
    const startsAt = new Date();
    const endsAt = new Date(startsAt.getTime() + payload.durationMinutes * 60_000);
    const [createdOffer] = await db
      .insert(flashOffers)
      .values({
        tenantId: actor.tenantId,
        branchId: null,
        productId: payload.productId,
        title: payload.title,
        description: 'Oferta Flash Anti-Merma aprobada desde Bitácora SIBERICA Brain',
        discountType: 'percent',
        discountPercent: payload.discountPercent,
        originalPriceCents,
        flashPriceCents,
        totalUnits: payload.totalUnits,
        claimedUnits: 0,
        channel: 'all',
        startsAt,
        endsAt,
        isActive: true,
        createdByEmail: actor.email,
      })
      .returning();
    nextUndoPayload = {
      ...payload,
      flashOfferId: createdOffer.id,
    };
    await invalidateTenantMenuCache(actor.tenantId);
    affectedArea = 'flash_offers';
  }

  const [updated] = await db
    .update(brainDecisions)
    .set({
      status: 'approved',
      undoPayloadJson: nextUndoPayload as Record<string, unknown> | null,
    })
    .where(and(eq(brainDecisions.id, decision.id), eq(brainDecisions.tenantId, actor.tenantId)))
    .returning();

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'BRAIN_DECISION_APPROVED',
    entityType: 'BrainDecision',
    entityId: String(updated.id),
    details: `Propuesta #${updated.id} aprobada y ejecutada: ${updated.title}.`,
  });

  return { decision: serializeBrainDecision(updated), affectedArea };
}

export async function dismissBrainDecision(
  actor: { uid: string; email: string; tenantId: number },
  decisionId: number,
): Promise<BrainDecisionRecord> {
  await assertTenantFeature(
    actor.tenantId,
    'sibericaBrain',
    'SIBERICA Brain (Piloto Automático Operativo · Enterprise)',
  );

  const [updated] = await db
    .update(brainDecisions)
    .set({ status: 'dismissed' })
    .where(
      and(
        eq(brainDecisions.id, decisionId),
        eq(brainDecisions.tenantId, actor.tenantId),
        eq(brainDecisions.status, 'pending_approval'),
      ),
    )
    .returning();

  if (!updated) throw new Error('Propuesta no encontrada o ya resuelta.');
  return serializeBrainDecision(updated);
}

export async function runBrainSweepForAllActiveTenants(): Promise<{
  checkedTenants: number;
  executedTenants: number;
}> {
  const pool = createPool();
  const candidates = await runWithGlobalRls(pool, async () => {
    const [activePlans, activeTenants, enabledConfigs] = await Promise.all([
      db.select({ code: saasPlans.code, featuresJson: saasPlans.featuresJson }).from(saasPlans),
      db
        .select({ id: tenants.id, plan: tenants.plan, status: tenants.status })
        .from(tenants)
        .where(eq(tenants.status, 'active')),
      db
        .select({ tenantId: brainConfigs.tenantId })
        .from(brainConfigs)
        .where(eq(brainConfigs.enabled, true)),
    ]);

    const brainPlans = new Set(
      activePlans.filter((p) => Boolean(p.featuresJson?.sibericaBrain)).map((p) => p.code),
    );
    const enabledTenantIds = new Set(enabledConfigs.map((c) => c.tenantId));

    return activeTenants
      .filter((t) => brainPlans.has(t.plan) && enabledTenantIds.has(t.id))
      .map((t) => t.id);
  });

  let executedTenants = 0;
  for (const tenantId of candidates) {
    try {
      const res = await runWithTenantRls(pool, tenantId, () => runBrainSweepForTenant(tenantId));
      if (res.ran) executedTenants += 1;
    } catch (err) {
      console.warn(`[SIBERICA Brain] Error en sweep tenant #${tenantId}:`, err);
    }
  }

  return {
    checkedTenants: candidates.length,
    executedTenants,
  };
}
