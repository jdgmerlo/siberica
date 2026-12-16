import { and, asc, eq, sql } from 'drizzle-orm';
import {
  CACHE_KEYS,
  cacheGetJson,
  cacheSetJson,
  invalidateAllTenantsEntitlementsCache,
  invalidateSaasPlansCache,
  invalidateTenantEntitlementsCache,
} from '../../../server/redisCache.ts';
import { db } from '../index.ts';
import {
  aiUsageLogs,
  auditLogs,
  branches,
  memberships,
  orders,
  products,
  saasPlans,
  tables,
  tenants,
  DEFAULT_PLAN_FEATURES_JSON,
  DEFAULT_PLAN_LIMITS_JSON,
  type PlanFeaturesJson,
  type PlanLimitsJson,
} from '../schema.ts';
import type {
  AiMode,
  AiUsageFeature,
  PlanFeatures,
  PlanLimits,
  SaasPlanRecord,
  SubscriptionStatus,
  TenantEntitlements,
  TenantUsageStats,
} from '../../types.ts';
import { getSaasSettings } from './saasSettings.ts';
import {
  PlanRestrictionError,
  getCurrentYearMonth,
  writeAudit,
} from './shared.ts';

const DEFAULT_SAAS_PLANS_SEED: Array<{
  code: string;
  name: string;
  tagline: string;
  targetAudience: string;
  monthlyPriceCents: number;
  annualPriceCents: number;
  trialDays: number;
  isActive: boolean;
  isFeatured: boolean;
  sortOrder: number;
  limitsJson: PlanLimitsJson;
  featuresJson: PlanFeaturesJson;
}> = [
  {
    code: 'Starter',
    name: 'Starter Free',
    tagline: 'Carta Digital QR gratis ($0/mes, sin tarjeta) y presencia en SIBERICA Go (/go)',
    targetAudience: 'Bares, cafeterías y locales que quieren Carta QR gratis + visibilidad en SIBERICA Go',
    monthlyPriceCents: 0,
    annualPriceCents: 0,
    trialDays: 0,
    isActive: true,
    isFeatured: false,
    sortOrder: 1,
    limitsJson: {
      maxBranches: 1,
      maxTables: 5,
      maxProducts: 15,
      maxStaffUsers: 2,
      monthlyAiRequests: 0,
    },
    featuresJson: {
      qrMenu: true,
      tableRequestsQr: false,
      waiterApp: false,
      kitchenKds: false,
      reservations: false,
      cashAndBilling: false,
      digitalPayments: false,
      thermalPrinting: false,
      aiAssistant: false,
      multiBranch: false,
      variantsAndModifiers: false,
      auditAndErrorLogs: true,
      aiMenuImporter: false,
      qrSelfCheckout: false,
      guestFeedbackAndMaps: false,
      publicReservations: false,
      inventoryAndRecipes: false,
      onlineDeliveryStore: false,
      automatedMessaging: false,
      promotionsAndCoupons: false,
      flashOffers: false,
      offlineMenuCache: true,
      staffPinAntifraud: false,
      combosBuilder: false,
      discoveryFeed: true,
      executivePulse: false,
      sibericaBrain: false,
    },
  },
  {
    code: 'Pro',
    name: 'Pro',
    tagline:
      'Salón, mozos, cocina KDS, stock por unidad, ARCA, checkout QR, Ofertas Flash en Vivo, delivery 0% y Mozo IA',
    targetAudience: 'Restaurantes, pizzerías y bistrós con servicio completo en mesas',
    monthlyPriceCents: 5490000,
    annualPriceCents: 54900000,
    trialDays: 14,
    isActive: true,
    isFeatured: true,
    sortOrder: 2,
    limitsJson: {
      maxBranches: 1,
      maxTables: 40,
      maxProducts: 200,
      maxStaffUsers: 12,
      monthlyAiRequests: 1500,
    },
    featuresJson: {
      qrMenu: true,
      tableRequestsQr: true,
      waiterApp: true,
      kitchenKds: true,
      reservations: true,
      cashAndBilling: true,
      digitalPayments: true,
      thermalPrinting: true,
      aiAssistant: true,
      multiBranch: false,
      variantsAndModifiers: true,
      auditAndErrorLogs: true,
      aiMenuImporter: true,
      qrSelfCheckout: true,
      guestFeedbackAndMaps: true,
      publicReservations: true,
      inventoryAndRecipes: true,
      onlineDeliveryStore: true,
      automatedMessaging: true,
      promotionsAndCoupons: true,
      flashOffers: true,
      offlineMenuCache: true,
      staffPinAntifraud: true,
      combosBuilder: true,
      discoveryFeed: true,
      executivePulse: false,
      sibericaBrain: false,
    },
  },
  {
    code: 'Enterprise',
    name: 'Enterprise',
    tagline:
      'SIBERICA Brain (Piloto Automático 4 pilares), Pulso Móvil (/pulso), Cierre WhatsApp ($0 en Caja), Multi-Sucursal (25 sedes) y 15.000 IA/mes',
    targetAudience: 'Grupos gastronómicos, franquicias y locales que buscan piloto automático total',
    monthlyPriceCents: 11490000,
    annualPriceCents: 114900000,
    trialDays: 14,
    isActive: true,
    isFeatured: false,
    sortOrder: 3,
    limitsJson: {
      maxBranches: 25,
      maxTables: 300,
      maxProducts: 2000,
      maxStaffUsers: 100,
      monthlyAiRequests: 15000,
    },
    featuresJson: {
      qrMenu: true,
      tableRequestsQr: true,
      waiterApp: true,
      kitchenKds: true,
      reservations: true,
      cashAndBilling: true,
      digitalPayments: true,
      thermalPrinting: true,
      aiAssistant: true,
      multiBranch: true,
      variantsAndModifiers: true,
      auditAndErrorLogs: true,
      aiMenuImporter: true,
      qrSelfCheckout: true,
      guestFeedbackAndMaps: true,
      publicReservations: true,
      inventoryAndRecipes: true,
      onlineDeliveryStore: true,
      automatedMessaging: true,
      promotionsAndCoupons: true,
      flashOffers: true,
      offlineMenuCache: true,
      staffPinAntifraud: true,
      combosBuilder: true,
      discoveryFeed: true,
      executivePulse: true,
      sibericaBrain: true,
    },
  },
];

function normalizePlanFeaturesJson(
  raw: unknown,
  fallback: PlanFeaturesJson = DEFAULT_PLAN_FEATURES_JSON,
): { features: PlanFeaturesJson; migrated: boolean } {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const legacyMap: Partial<Record<keyof PlanFeaturesJson, string>> = {
    publicReservations: 'publicBookingAndWaitlist',
    promotionsAndCoupons: 'crmAndLoyalty',
    combosBuilder: 'combosAndBarcodes',
  };
  let migrated = false;
  const out = {} as PlanFeaturesJson;
  for (const key of Object.keys(DEFAULT_PLAN_FEATURES_JSON) as Array<keyof PlanFeaturesJson>) {
    if (typeof src[key] === 'boolean') {
      out[key] = src[key] as boolean;
    } else {
      const legacyKey = legacyMap[key];
      if (legacyKey && typeof src[legacyKey] === 'boolean') {
        out[key] = src[legacyKey] as boolean;
        migrated = true;
      } else {
        out[key] = fallback[key];
        migrated = true;
      }
    }
  }
  const removedKeys = [
    'aiMenuEngineering',
    'deliveryAggregators',
    'suppliersAndTips',
    'offlineContingencySync',
    'customThemePalette',
    'publicBookingAndWaitlist',
    'crmAndLoyalty',
    'combosAndBarcodes',
  ];
  for (const rk of removedKeys) {
    if (rk in src) migrated = true;
  }
  return { features: out, migrated };
}

function serializeSaasPlan(row: typeof saasPlans.$inferSelect): SaasPlanRecord {
  const seedFallback =
    DEFAULT_SAAS_PLANS_SEED.find((s) => s.code === row.code)?.featuresJson ||
    DEFAULT_PLAN_FEATURES_JSON;
  const { features } = normalizePlanFeaturesJson(row.featuresJson, seedFallback);
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    tagline: row.tagline,
    targetAudience: row.targetAudience,
    monthlyPriceCents: row.monthlyPriceCents,
    annualPriceCents: row.annualPriceCents,
    trialDays: row.trialDays,
    isActive: row.isActive,
    isFeatured: row.isFeatured,
    sortOrder: row.sortOrder,
    limitsJson: { ...DEFAULT_PLAN_LIMITS_JSON, ...(row.limitsJson || {}) },
    featuresJson: features,
    updatedAt: row.updatedAt.toISOString(),
  };
}

let plansSeedPromise: Promise<void> | null = null;

export async function ensureDefaultSaasPlans(): Promise<void> {
  if (!plansSeedPromise) {
    plansSeedPromise = (async () => {
      const existing = await db.select().from(saasPlans);
      const existingByCode = new Map(existing.map((p) => [p.code, p]));
      let anyChanged = false;
      for (const seed of DEFAULT_SAAS_PLANS_SEED) {
        const current = existingByCode.get(seed.code);
        if (!current) {
          await db
            .insert(saasPlans)
            .values(seed)
            .onConflictDoNothing({ target: saasPlans.code });
          anyChanged = true;
        } else {
          const legacyDefaultMonthly: Record<string, number[]> = {
            Starter: [2900000, 2190000],
            Pro: [6900000],
            Enterprise: [14900000],
          };
          const legacyDefaultAnnual: Record<string, number[]> = {
            Starter: [29000000, 21900000],
            Pro: [69000000],
            Enterprise: [149000000],
          };
          const [ownerUpdatedLog] = await db
            .select({ id: auditLogs.id })
            .from(auditLogs)
            .where(
              and(
                eq(auditLogs.action, 'SAAS_PLAN_UPDATED'),
                eq(auditLogs.entityType, 'SaasPlan'),
                eq(auditLogs.entityId, String(current.id)),
              ),
            )
            .limit(1);
          const wasEditedByOwner = Boolean(ownerUpdatedLog);
          const { features: mergedFeat, migrated } = normalizePlanFeaturesJson(
            current.featuresJson,
            seed.featuresJson,
          );
          let changed = migrated;
          const isLegacyUnmigratedStarter =
            seed.code === 'Starter' &&
            current.name === 'Starter' &&
            ((legacyDefaultMonthly.Starter || []).includes(current.monthlyPriceCents) ||
              (current.limitsJson?.maxTables === 12 && current.limitsJson?.maxProducts === 45));
          const allowAutoMigrate = !wasEditedByOwner || isLegacyUnmigratedStarter;

          const shouldMigrateMonthly =
            allowAutoMigrate &&
            (legacyDefaultMonthly[seed.code] || []).includes(current.monthlyPriceCents);
          const shouldMigrateAnnual =
            allowAutoMigrate &&
            (legacyDefaultAnnual[seed.code] || []).includes(current.annualPriceCents);
          let shouldMigrateTagline = false;
          let shouldMigrateName = false;
          let shouldMigrateTrial = false;
          let migratedLimits: PlanLimitsJson | null = null;

          if (seed.code === 'Pro' && !wasEditedByOwner) {
            if (!mergedFeat.flashOffers) {
              mergedFeat.flashOffers = true;
              changed = true;
            }
            if (!mergedFeat.discoveryFeed) {
              mergedFeat.discoveryFeed = true;
              changed = true;
            }
            if (current.tagline !== seed.tagline || current.targetAudience !== seed.targetAudience) {
              shouldMigrateTagline = true;
            }
          }
          if (seed.code === 'Enterprise' && !wasEditedByOwner) {
            for (const entKey of [
              'flashOffers',
              'executivePulse',
              'sibericaBrain',
              'multiBranch',
              'discoveryFeed',
            ] as const) {
              if (!mergedFeat[entKey]) {
                mergedFeat[entKey] = true;
                changed = true;
              }
            }
            if (current.tagline !== seed.tagline || current.targetAudience !== seed.targetAudience) {
              shouldMigrateTagline = true;
            }
          }

          if (seed.code === 'Starter') {
            if (!mergedFeat.waiterApp && mergedFeat.tableRequestsQr) {
              mergedFeat.tableRequestsQr = false;
              changed = true;
            }
            if ((current.limitsJson?.monthlyAiRequests ?? 0) === 0 && mergedFeat.aiMenuImporter) {
              mergedFeat.aiMenuImporter = false;
              changed = true;
            }
            if (allowAutoMigrate) {
              if (!mergedFeat.discoveryFeed) {
                mergedFeat.discoveryFeed = true;
                changed = true;
              }
              if (current.name === 'Starter') {
                shouldMigrateName = true;
              }
              if (current.trialDays !== 0 && (current.monthlyPriceCents > 0 || isLegacyUnmigratedStarter)) {
                shouldMigrateTrial = true;
              } else if (current.trialDays === 14 && shouldMigrateMonthly) {
                shouldMigrateTrial = true;
              }
              if (
                current.limitsJson?.maxTables === 12 ||
                current.limitsJson?.maxProducts === 45
              ) {
                migratedLimits = {
                  ...DEFAULT_PLAN_LIMITS_JSON,
                  ...(current.limitsJson || {}),
                  maxTables: seed.limitsJson.maxTables,
                  maxProducts: seed.limitsJson.maxProducts,
                };
              }
              if (
                current.tagline === 'Carta QR, pedidos en salón e importador de carta con IA' ||
                current.tagline === 'Carta Digital QR en mesa, pedidos desde el celular y auditoría operativa' ||
                current.name === 'Starter'
              ) {
                shouldMigrateTagline = true;
              }
            }
          }
          if (
            changed ||
            shouldMigrateMonthly ||
            shouldMigrateAnnual ||
            shouldMigrateTagline ||
            shouldMigrateName ||
            shouldMigrateTrial ||
            migratedLimits
          ) {
            await db
              .update(saasPlans)
              .set({
                featuresJson: mergedFeat as unknown as PlanFeaturesJson,
                ...(shouldMigrateName ? { name: seed.name } : {}),
                ...(shouldMigrateMonthly ? { monthlyPriceCents: seed.monthlyPriceCents } : {}),
                ...(shouldMigrateAnnual ? { annualPriceCents: seed.annualPriceCents } : {}),
                ...(shouldMigrateTrial ? { trialDays: seed.trialDays } : {}),
                ...(migratedLimits ? { limitsJson: migratedLimits } : {}),
                ...(shouldMigrateTagline
                  ? { tagline: seed.tagline, targetAudience: seed.targetAudience }
                  : {}),
                updatedAt: new Date(),
              })
              .where(eq(saasPlans.id, current.id));
            anyChanged = true;
          }
        }
      }
      if (anyChanged) {
        await invalidateSaasPlansCache();
        await invalidateAllTenantsEntitlementsCache();
      }
    })().catch((err) => {
      plansSeedPromise = null;
      throw err;
    });
  }
  await plansSeedPromise;
}

export async function listSaasPlans(onlyActive = false): Promise<SaasPlanRecord[]> {
  await ensureDefaultSaasPlans();
  let allPlans = await cacheGetJson<SaasPlanRecord[]>(CACHE_KEYS.saasPlans);
  if (!allPlans) {
    const rows = await db
      .select()
      .from(saasPlans)
      .orderBy(asc(saasPlans.sortOrder), asc(saasPlans.id));
    allPlans = rows.map(serializeSaasPlan);
    await cacheSetJson(CACHE_KEYS.saasPlans, allPlans, 120);
  }
  return onlyActive ? allPlans.filter((r) => r.isActive) : allPlans;
}

export async function getSaasPlanByCode(code: string): Promise<SaasPlanRecord> {
  const all = await listSaasPlans(false);
  const exact = all.find((p) => p.code.toLowerCase() === String(code || '').trim().toLowerCase());
  if (exact) return exact;
  return all.find((p) => p.code === 'Pro') || all[0];
}

export async function updateSaasPlan(
  actor: { uid: string; email: string },
  planId: number,
  input: {
    name?: string;
    tagline?: string;
    targetAudience?: string;
    monthlyPricePesos?: number;
    annualPricePesos?: number;
    monthlyPriceCents?: number;
    annualPriceCents?: number;
    trialDays?: number;
    isActive?: boolean;
    isFeatured?: boolean;
    sortOrder?: number;
    limitsJson?: Partial<PlanLimits>;
    featuresJson?: Partial<PlanFeatures>;
  },
): Promise<SaasPlanRecord> {
  await ensureDefaultSaasPlans();
  const [existing] = await db
    .select()
    .from(saasPlans)
    .where(eq(saasPlans.id, planId))
    .limit(1);
  if (!existing) throw new Error('Plan SaaS no encontrado.');

  const clamp = (val: unknown, fallback: number, min: number, max: number) => {
    const num = Math.round(Number(val));
    return Number.isFinite(num) ? Math.max(min, Math.min(max, num)) : fallback;
  };

  const nextName =
    input.name !== undefined ? String(input.name).trim().slice(0, 60) || existing.name : existing.name;
  const nextTagline =
    input.tagline !== undefined
      ? String(input.tagline).trim().slice(0, 180)
      : existing.tagline;
  const nextAudience =
    input.targetAudience !== undefined
      ? String(input.targetAudience).trim().slice(0, 220)
      : existing.targetAudience;

  const nextMonthlyCents =
    input.monthlyPriceCents !== undefined
      ? clamp(input.monthlyPriceCents, existing.monthlyPriceCents, 0, 500_000_000)
      : input.monthlyPricePesos !== undefined
        ? clamp(Number(input.monthlyPricePesos) * 100, existing.monthlyPriceCents, 0, 500_000_000)
        : existing.monthlyPriceCents;

  const nextAnnualCents =
    input.annualPriceCents !== undefined
      ? clamp(input.annualPriceCents, existing.annualPriceCents, 0, 5_000_000_000)
      : input.annualPricePesos !== undefined
        ? clamp(Number(input.annualPricePesos) * 100, existing.annualPriceCents, 0, 5_000_000_000)
        : existing.annualPriceCents;

  const nextTrialDays = clamp(input.trialDays, existing.trialDays, 0, 90);
  const nextSortOrder = clamp(input.sortOrder, existing.sortOrder, 1, 99);
  const nextIsActive = typeof input.isActive === 'boolean' ? input.isActive : existing.isActive;
  const nextIsFeatured =
    typeof input.isFeatured === 'boolean' ? input.isFeatured : existing.isFeatured;

  const prevLimits = { ...DEFAULT_PLAN_LIMITS_JSON, ...(existing.limitsJson || {}) };
  const inLimits = input.limitsJson || {};
  const nextLimits: PlanLimitsJson = {
    maxBranches: clamp(inLimits.maxBranches, prevLimits.maxBranches, 1, 500),
    maxTables: clamp(inLimits.maxTables, prevLimits.maxTables, 1, 5000),
    maxProducts: clamp(inLimits.maxProducts, prevLimits.maxProducts, 1, 10000),
    maxStaffUsers: clamp(inLimits.maxStaffUsers, prevLimits.maxStaffUsers, 1, 1000),
    monthlyAiRequests: clamp(inLimits.monthlyAiRequests, prevLimits.monthlyAiRequests, 0, 500000),
  };

  const { features: prevFeatures } = normalizePlanFeaturesJson(
    existing.featuresJson,
    DEFAULT_PLAN_FEATURES_JSON,
  );
  const inFeatures = (input.featuresJson || {}) as Record<string, unknown>;
  const pickFeat = (k: keyof PlanFeaturesJson) =>
    typeof inFeatures[k] === 'boolean' ? (inFeatures[k] as boolean) : prevFeatures[k];
  const nextFeatures: PlanFeaturesJson = {
    qrMenu: pickFeat('qrMenu'),
    tableRequestsQr: pickFeat('tableRequestsQr'),
    waiterApp: pickFeat('waiterApp'),
    kitchenKds: pickFeat('kitchenKds'),
    reservations: pickFeat('reservations'),
    cashAndBilling: pickFeat('cashAndBilling'),
    digitalPayments: pickFeat('digitalPayments'),
    thermalPrinting: pickFeat('thermalPrinting'),
    aiAssistant: pickFeat('aiAssistant'),
    multiBranch: pickFeat('multiBranch'),
    variantsAndModifiers: pickFeat('variantsAndModifiers'),
    auditAndErrorLogs: pickFeat('auditAndErrorLogs'),
    aiMenuImporter: pickFeat('aiMenuImporter'),
    qrSelfCheckout: pickFeat('qrSelfCheckout'),
    guestFeedbackAndMaps: pickFeat('guestFeedbackAndMaps'),
    publicReservations: pickFeat('publicReservations'),
    inventoryAndRecipes: pickFeat('inventoryAndRecipes'),
    onlineDeliveryStore: pickFeat('onlineDeliveryStore'),
    automatedMessaging: pickFeat('automatedMessaging'),
    promotionsAndCoupons: pickFeat('promotionsAndCoupons'),
    flashOffers: pickFeat('flashOffers'),
    offlineMenuCache: pickFeat('offlineMenuCache'),
    staffPinAntifraud: pickFeat('staffPinAntifraud'),
    combosBuilder: pickFeat('combosBuilder'),
    discoveryFeed: pickFeat('discoveryFeed'),
    executivePulse: pickFeat('executivePulse'),
    sibericaBrain: pickFeat('sibericaBrain'),
  };

  const [updated] = await db
    .update(saasPlans)
    .set({
      name: nextName,
      tagline: nextTagline,
      targetAudience: nextAudience,
      monthlyPriceCents: nextMonthlyCents,
      annualPriceCents: nextAnnualCents,
      trialDays: nextTrialDays,
      isActive: nextIsActive,
      isFeatured: nextIsFeatured,
      sortOrder: nextSortOrder,
      limitsJson: nextLimits,
      featuresJson: nextFeatures,
      updatedAt: new Date(),
    })
    .where(eq(saasPlans.id, planId))
    .returning();

  await writeAudit({
    tenantId: null,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'owner',
    action: 'SAAS_PLAN_UPDATED',
    entityType: 'SaasPlan',
    entityId: String(updated.id),
    details: `Plan ${updated.code} actualizado ($${Math.round(updated.monthlyPriceCents / 100)}/mes · ${nextLimits.maxTables} mesas · ${nextLimits.maxProducts} platos).`,
  });

  await invalidateSaasPlansCache();

  return serializeSaasPlan(updated);
}

function computeSubscriptionBlockState(
  tenant: typeof tenants.$inferSelect,
  plan?: SaasPlanRecord,
): {
  isSubscriptionBlocked: boolean;
  blockReason: string | null;
  daysLeftInTrial: number | null;
} {
  if (tenant.status !== 'active') {
    return {
      isSubscriptionBlocked: true,
      blockReason: 'Este restaurante se encuentra suspendido.',
      daysLeftInTrial: null,
    };
  }

  const nowMs = Date.now();
  const subStatus = (tenant.subscriptionStatus || 'active') as SubscriptionStatus;

  if (subStatus === 'cancelled') {
    return {
      isSubscriptionBlocked: true,
      blockReason: 'La suscripción fue cancelada. Reactivá tu plan en "Mi Plan & Suscripción".',
      daysLeftInTrial: null,
    };
  }

  const isFreePlan = Boolean(plan && plan.monthlyPriceCents === 0 && plan.annualPriceCents === 0);
  if (isFreePlan) {
    return {
      isSubscriptionBlocked: false,
      blockReason: null,
      daysLeftInTrial: null,
    };
  }

  if (subStatus === 'past_due') {
    return {
      isSubscriptionBlocked: true,
      blockReason: 'Tu suscripción tiene un pago pendiente. Regularizá el cobro para operar.',
      daysLeftInTrial: null,
    };
  }
  if (subStatus === 'trialing') {
    if (tenant.trialEndsAt) {
      const diffMs = new Date(tenant.trialEndsAt).getTime() - nowMs;
      const daysLeft = Math.max(0, Math.ceil(diffMs / (24 * 60 * 60_000)));
      if (diffMs <= 0) {
        return {
          isSubscriptionBlocked: true,
          blockReason: 'Tu período de prueba gratuita finalizó. Elegí un medio de pago en "Mi Plan & Suscripción".',
          daysLeftInTrial: 0,
        };
      }
      return {
        isSubscriptionBlocked: false,
        blockReason: null,
        daysLeftInTrial: daysLeft,
      };
    }
    return { isSubscriptionBlocked: false, blockReason: null, daysLeftInTrial: 14 };
  }

  if (
    subStatus === 'active' &&
    tenant.currentPeriodEnd &&
    !tenant.autoRenew &&
    new Date(tenant.currentPeriodEnd).getTime() <= nowMs
  ) {
    return {
      isSubscriptionBlocked: true,
      blockReason: 'El período contratado venció y la renovación automática está desactivada.',
      daysLeftInTrial: null,
    };
  }

  return { isSubscriptionBlocked: false, blockReason: null, daysLeftInTrial: null };
}

export async function getTenantEntitlements(tenantId: number): Promise<TenantEntitlements> {
  const cacheKey = CACHE_KEYS.tenantEntitlements(tenantId);
  const cached = await cacheGetJson<TenantEntitlements>(cacheKey);
  if (cached) {
    return cached;
  }

  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!tenant) throw new Error('Restaurante no encontrado.');

  const [settings, plan, tBranches, tTables, tProducts, tStaff, tOrders] = await Promise.all([
    getSaasSettings(),
    getSaasPlanByCode(tenant.plan),
    db.select({ id: branches.id }).from(branches).where(eq(branches.tenantId, tenantId)),
    db.select({ id: tables.id, code: tables.code }).from(tables).where(eq(tables.tenantId, tenantId)),
    db.select({ id: products.id }).from(products).where(eq(products.tenantId, tenantId)),
    db
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.tenantId, tenantId), eq(memberships.isActive, true))),
    db.select({ id: orders.id }).from(orders).where(eq(orders.tenantId, tenantId)).limit(1),
  ]);

  const physicalTablesCount = tTables.filter((t) => t.code !== 'MOSTRADOR').length;
  const ym = getCurrentYearMonth();
  const effectiveAiCount = tenant.aiUsageMonth === ym ? tenant.aiUsageCount : 0;

  const usage: TenantUsageStats = {
    branchesCount: tBranches.length,
    tablesCount: physicalTablesCount,
    productsCount: tProducts.length,
    staffUsersCount: tStaff.length,
    aiUsageMonth: ym,
    aiUsageCount: effectiveAiCount,
  };

  const blockState = computeSubscriptionBlockState(tenant, plan);

  const entitlements: TenantEntitlements = {
    plan,
    subscriptionStatus: (tenant.subscriptionStatus || 'active') as SubscriptionStatus,
    billingCycle: tenant.billingCycle === 'annual' ? 'annual' : 'monthly',
    isSubscriptionBlocked: blockState.isSubscriptionBlocked,
    blockReason: blockState.blockReason,
    daysLeftInTrial: blockState.daysLeftInTrial,
    trialEndsAt: tenant.trialEndsAt ? tenant.trialEndsAt.toISOString() : null,
    currentPeriodEnd: tenant.currentPeriodEnd ? tenant.currentPeriodEnd.toISOString() : null,
    autoRenew: tenant.autoRenew ?? true,
    paymentMethodLabel: tenant.paymentMethodLabel || '',
    billingEmail: tenant.billingEmail || '',
    usage,
    onboardingStep: tenant.onboardingStep || 1,
    onboardingCompleted: Boolean(tenant.onboardingCompleted),
    onboardingChecks: {
      hasMenuItems: tProducts.length > 0,
      hasQrTables: physicalTablesCount > 0,
      hasTestedQrOrder: tOrders.length > 0,
    },
    appVersion: tenant.appVersion || '1.0.0',
    systemVersion: settings.systemVersion || '1.0.0',
    systemVersionNotes: settings.systemVersionNotes || '',
    systemVersionUpdatedAt: settings.systemVersionUpdatedAt,
  };

  await cacheSetJson(cacheKey, entitlements, 30);
  return entitlements;
}

export async function assertTenantFeature(
  tenantId: number,
  featureKey: keyof PlanFeatures,
  featureLabel: string,
): Promise<TenantEntitlements> {
  const ent = await getTenantEntitlements(tenantId);
  if (ent.isSubscriptionBlocked) {
    throw new PlanRestrictionError(
      ent.blockReason || 'Tu suscripción no está activa.',
      'SUBSCRIPTION_EXPIRED',
      402,
    );
  }
  if (!ent.plan.featuresJson[featureKey]) {
    throw new PlanRestrictionError(
      `La función "${featureLabel}" no está incluida en tu plan actual (${ent.plan.name}). Actualizá al plan Pro o Enterprise desde "Mi Plan & Suscripción".`,
      'PLAN_UPGRADE_REQUIRED',
      403,
    );
  }
  return ent;
}

export async function assertTenantResourceLimit(
  tenantId: number,
  limitKey: keyof PlanLimits,
  currentCount: number,
  resourceLabel: string,
): Promise<TenantEntitlements> {
  const ent = await getTenantEntitlements(tenantId);
  if (ent.isSubscriptionBlocked) {
    throw new PlanRestrictionError(
      ent.blockReason || 'Tu suscripción no está activa.',
      'SUBSCRIPTION_EXPIRED',
      402,
    );
  }
  const limit = ent.plan.limitsJson[limitKey];
  if (limit === 0 || currentCount >= limit) {
    throw new PlanRestrictionError(
      `Alcanzaste el límite de ${limit} ${resourceLabel} de tu plan ${ent.plan.name} (uso actual: ${currentCount}/${limit}). Actualizá tu plan desde "Mi Plan & Suscripción".`,
      'PLAN_LIMIT_REACHED',
      403,
    );
  }
  return ent;
}

export async function consumeTenantAiQuota(tenantId: number): Promise<void> {
  const ent = await assertTenantFeature(tenantId, 'aiAssistant', 'Mozo IA y Consultor Admin');
  const limit = ent.plan.limitsJson.monthlyAiRequests;
  const ym = getCurrentYearMonth();

  const [tenantRow] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!tenantRow) throw new Error('Restaurante no encontrado.');

  const currentCount = tenantRow.aiUsageMonth === ym ? tenantRow.aiUsageCount : 0;
  if (limit <= 0 || currentCount >= limit) {
    throw new PlanRestrictionError(
      `Alcanzaste el cupo mensual de ${limit} consultas IA de tu plan ${ent.plan.name}.`,
      'PLAN_LIMIT_REACHED',
      403,
    );
  }

  await db
    .update(tenants)
    .set({
      aiUsageMonth: ym,
      aiUsageCount: currentCount + 1,
    })
    .where(eq(tenants.id, tenantId));

  await invalidateTenantEntitlementsCache(tenantId);
}

export async function consumeTenantAiImporterQuota(tenantId: number): Promise<void> {
  const ent = await assertTenantFeature(tenantId, 'aiMenuImporter', 'Importador de Carta con IA');
  const planMonthlyLimit = ent.plan.limitsJson.monthlyAiRequests;
  const ym = getCurrentYearMonth();

  const [tenantRow] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!tenantRow) throw new Error('Restaurante no encontrado.');

  const currentCount = tenantRow.aiUsageMonth === ym ? tenantRow.aiUsageCount : 0;
  if (planMonthlyLimit <= 0 || currentCount >= planMonthlyLimit) {
    throw new PlanRestrictionError(
      planMonthlyLimit > 0
        ? `Alcanzaste el cupo mensual de ${planMonthlyLimit} solicitudes IA de tu plan ${ent.plan.name}.`
        : `Tu plan actual (${ent.plan.name}) no incluye cupo mensual de IA para el Importador de Carta.`,
      'PLAN_LIMIT_REACHED',
      403,
    );
  }

  await db
    .update(tenants)
    .set({
      aiUsageMonth: ym,
      aiUsageCount: currentCount + 1,
    })
    .where(eq(tenants.id, tenantId));

  await invalidateTenantEntitlementsCache(tenantId);
}

export async function recordTenantAiTokenUsage(params: {
  tenantId: number;
  feature: AiUsageFeature;
  mode: AiMode;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens?: number;
}): Promise<void> {
  const promptTokens = Math.max(0, Math.round(Number(params.promptTokens) || 0));
  const completionTokens = Math.max(0, Math.round(Number(params.completionTokens) || 0));
  const totalTokens = Math.max(
    promptTokens + completionTokens,
    Math.round(Number(params.totalTokens) || 0),
  );
  if (totalTokens <= 0) return;

  try {
    await db.insert(aiUsageLogs).values({
      tenantId: params.tenantId,
      feature: params.feature,
      mode: params.mode,
      model: String(params.model || '').slice(0, 120),
      promptTokens,
      completionTokens,
      totalTokens,
    });
    await db
      .update(tenants)
      .set({
        aiInputTokens: sql`${tenants.aiInputTokens} + ${promptTokens}`,
        aiOutputTokens: sql`${tenants.aiOutputTokens} + ${completionTokens}`,
        aiTotalTokens: sql`${tenants.aiTotalTokens} + ${totalTokens}`,
      })
      .where(eq(tenants.id, params.tenantId));
  } catch (err) {
    console.warn('[SIBERICA AI Telemetry] No se pudo registrar consumo de tokens:', err);
  }
}
