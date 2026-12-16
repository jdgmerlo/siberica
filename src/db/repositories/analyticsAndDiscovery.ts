import { and, asc, desc, eq, gte, inArray, or } from 'drizzle-orm';
import { formatFlashOfferBadgeLabel } from '../../../server/flashOffers.ts';
import { isPromotionActiveAtTime } from '../../../server/promotions.ts';
import { createPool, db } from '../index.ts';
import { runWithGlobalRls } from '../rls.ts';
import {
  auditLogs,
  branches,
  cashMovements,
  cashRegisters,
  categories,
  guestFeedbacks,
  ingredients,
  invoices,
  orders,
  productRecipes,
  products,
  promotions,
  reservations,
  tableRequests,
  tables,
  tenants,
} from '../schema.ts';
import {
  PAYMENT_METHOD_LABELS,
  type AdminAnalyticsSnapshot,
  type DishPerformanceStat,
  type ExecutivePulseAlertItem,
  type ExecutivePulseSnapshot,
  type FlashOfferRecord,
  type OrderStatus,
  type PaymentMethod,
  type PromotionType,
  type PublicDiscoveryFlashHappyHour,
  type PublicDiscoveryOffer,
  type PublicDiscoveryVenue,
  type SaasPlanRecord,
} from '../../types.ts';
import {
  listActivePublicFlashOffersByTenantIds,
  listActivePublicFlashOffersForTenant,
} from './flashOffers.ts';
import { assertTenantFeature, listSaasPlans } from './plansAndEntitlements.ts';

export async function getAdminAnalyticsSnapshot(
  tenantId: number,
): Promise<AdminAnalyticsSnapshot> {
  const [
    [tenant],
    tenantTables,
    tenantCategories,
    tenantProducts,
    tenantOrders,
    pendingRequests,
    tenantReservations,
    tenantRegisters,
    tenantInvoices,
  ] = await Promise.all([
    db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
    db.select().from(tables).where(eq(tables.tenantId, tenantId)),
    db.select().from(categories).where(eq(categories.tenantId, tenantId)),
    db.select().from(products).where(eq(products.tenantId, tenantId)),
    db.select().from(orders).where(eq(orders.tenantId, tenantId)).orderBy(desc(orders.id)),
    db
      .select()
      .from(tableRequests)
      .where(and(eq(tableRequests.tenantId, tenantId), eq(tableRequests.status, 'pending'))),
    db.select().from(reservations).where(eq(reservations.tenantId, tenantId)),
    db
      .select()
      .from(cashRegisters)
      .where(eq(cashRegisters.tenantId, tenantId))
      .orderBy(desc(cashRegisters.id)),
    db.select().from(invoices).where(eq(invoices.tenantId, tenantId)),
  ]);

  if (!tenant) {
    throw new Error('Restaurante no encontrado.');
  }

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const validOrders = tenantOrders.filter(
    (o) => o.status !== 'Rejected' && o.status !== 'Cancelled',
  );
  const cancelledOrRejectedOrders = tenantOrders.length - validOrders.length;
  const todayValidOrders = validOrders.filter((o) => new Date(o.createdAt) >= startOfToday);

  const totalRevenueCents = validOrders.reduce((acc, o) => acc + o.totalCents, 0);
  const todayRevenueCents = todayValidOrders.reduce((acc, o) => acc + o.totalCents, 0);
  const averageTicketCents =
    validOrders.length > 0 ? Math.round(totalRevenueCents / validOrders.length) : 0;
  const unpaidOrdersCount = validOrders.filter((o) => o.paymentStatus === 'unpaid').length;

  const totalTables = tenantTables.length;
  const browsingTables = tenantTables.filter((t) => t.status === 'browsing').length;
  const occupiedTables = tenantTables.filter((t) => t.status === 'occupied').length;
  const reservedTables = tenantTables.filter((t) => t.status === 'reserved').length;
  const attentionTables = tenantTables.filter((t) => t.status === 'attention_needed').length;
  const availableTables = tenantTables.filter((t) => t.status === 'available').length;
  const busyTables = occupiedTables + browsingTables + attentionTables + reservedTables;
  const occupancyRatePct = totalTables > 0 ? Math.round((busyTables / totalTables) * 100) : 0;

  const activeKitchenOrders = validOrders.filter((o) =>
    ['Received', 'Accepted', 'InPreparation', 'Ready'].includes(o.status),
  ).length;

  const confirmedRes = tenantReservations.filter((r) => r.status === 'confirmed');
  const confirmedReservationsGuests = confirmedRes.reduce((acc, r) => acc + r.partySize, 0);
  const pausedProductsCount = tenantProducts.filter((p) => !p.isAvailable).length;

  const openReg = tenantRegisters.find((r) => r.status === 'open') || null;
  const issuedInvoices = tenantInvoices.filter(
    (inv) => !inv.invoiceType.startsWith('Nota de Crédito'),
  );
  const openRegisterSalesCents = openReg
    ? issuedInvoices
        .filter((inv) => inv.registerId === openReg.id)
        .reduce((acc, inv) => acc + inv.totalCents, 0)
    : issuedInvoices
        .filter((inv) => new Date(inv.createdAt) >= startOfToday)
        .reduce((acc, inv) => acc + inv.totalCents, 0);

  const categoryNameById = new Map(tenantCategories.map((c) => [c.id, c.name]));
  const dishMap = new Map<number, DishPerformanceStat>();
  for (const prod of tenantProducts) {
    dishMap.set(prod.id, {
      productId: prod.id,
      name: prod.name,
      categoryName: categoryNameById.get(prod.categoryId) || 'Carta',
      priceCents: prod.priceCents,
      isAvailable: prod.isAvailable,
      unitsSold: 0,
      revenueCents: 0,
    });
  }

  const categoryMap = new Map<string, { name: string; unitsSold: number; revenueCents: number }>();
  const hourBuckets = new Map<number, number>();

  for (const ord of validOrders) {
    const h = new Date(ord.createdAt).getHours();
    hourBuckets.set(h, (hourBuckets.get(h) || 0) + 1);

    for (const item of ord.itemsJson || []) {
      const existingDish = dishMap.get(item.productId);
      const catName = existingDish?.categoryName || 'Carta';
      if (existingDish) {
        existingDish.unitsSold += item.quantity;
        existingDish.revenueCents += item.lineTotalCents;
      } else {
        dishMap.set(item.productId, {
          productId: item.productId,
          name: item.productName,
          categoryName: catName,
          priceCents: item.unitPriceCents,
          isAvailable: true,
          unitsSold: item.quantity,
          revenueCents: item.lineTotalCents,
        });
      }

      const catEntry = categoryMap.get(catName) || {
        name: catName,
        unitsSold: 0,
        revenueCents: 0,
      };
      catEntry.unitsSold += item.quantity;
      catEntry.revenueCents += item.lineTotalCents;
      categoryMap.set(catName, catEntry);
    }
  }

  const allDishes = Array.from(dishMap.values());
  const topDishes = allDishes
    .filter((d) => d.unitsSold > 0)
    .sort((a, b) => b.unitsSold - a.unitsSold || b.revenueCents - a.revenueCents)
    .slice(0, 6);

  const lowRotationDishes = allDishes
    .filter((d) => d.isAvailable)
    .sort((a, b) => a.unitsSold - b.unitsSold || a.revenueCents - b.revenueCents)
    .slice(0, 6);

  const categoryDemand = Array.from(categoryMap.values()).sort(
    (a, b) => b.revenueCents - a.revenueCents,
  );

  const paymentMap = new Map<string, { method: string; totalCents: number; count: number }>();
  for (const inv of issuedInvoices) {
    const parts =
      Array.isArray(inv.paymentsJson) && inv.paymentsJson.length > 0
        ? inv.paymentsJson
        : [{ method: inv.paymentMethod, amountCents: inv.totalCents }];
    for (const part of parts) {
      const key = part.method || 'cash';
      const label = PAYMENT_METHOD_LABELS[key as keyof typeof PAYMENT_METHOD_LABELS] || key;
      const prev = paymentMap.get(key) || { method: label, totalCents: 0, count: 0 };
      prev.totalCents += part.amountCents;
      prev.count += 1;
      paymentMap.set(key, prev);
    }
  }

  const paymentBreakdown = Array.from(paymentMap.values()).sort(
    (a, b) => b.totalCents - a.totalCents,
  );

  const peakHours = Array.from(hourBuckets.entries())
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, 6)
    .map(([hour, count]) => ({
      hourLabel: `${String(hour).padStart(2, '0')}:00 hs`,
      ordersCount: count,
    }));

  return {
    tenantName: tenant.name,
    city: tenant.city,
    generatedAt: now.toISOString(),
    totalOrders: validOrders.length,
    todayOrders: todayValidOrders.length,
    cancelledOrRejectedOrders,
    unpaidOrdersCount,
    totalRevenueCents,
    todayRevenueCents,
    averageTicketCents,
    totalTables,
    occupiedTables,
    reservedTables,
    attentionTables,
    availableTables,
    occupancyRatePct,
    pendingTableRequests: pendingRequests.length,
    activeKitchenOrders,
    confirmedReservationsCount: confirmedRes.length,
    confirmedReservationsGuests,
    totalProducts: tenantProducts.length,
    pausedProductsCount,
    openRegisterStatus: openReg ? 'open' : 'closed',
    openRegisterSalesCents,
    topDishes,
    lowRotationDishes,
    categoryDemand,
    paymentBreakdown,
    peakHours,
  };
}

// --- BLOCK 5: APP PÚBLICA "QUIERO COMER!" (GEOLOCALIZACIÓN & FEED SOCIAL PRO/ENTERPRISE) ---

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

function formatOfferLabel(promo: typeof promotions.$inferSelect): string {
  if (promo.type === 'happy_hour_2x1') {
    return `Happy Hour 2x1 · ${String(promo.startHour).padStart(2, '0')}–${String(promo.endHour).padStart(2, '0')}h`;
  }
  if (promo.type === 'percent_discount') {
    return `${promo.value}% OFF${promo.code ? ` (${promo.code})` : ''}`;
  }
  if (promo.type === 'fixed_discount') {
    return `$${Number(promo.value || 0).toLocaleString('es-AR')} OFF${promo.code ? ` (${promo.code})` : ''}`;
  }
  if (promo.type === 'free_delivery') {
    return `Envío sin cargo${promo.code ? ` (${promo.code})` : ''}`;
  }
  return promo.name;
}

function isTenantSubscriptionEligibleForDiscovery(
  tenant: typeof tenants.$inferSelect,
  planRecord: SaasPlanRecord | undefined,
): boolean {
  if (tenant.status !== 'active') return false;
  if (!planRecord || !planRecord.featuresJson.discoveryFeed) return false;
  const subStatus = String(tenant.subscriptionStatus || 'active');
  if (subStatus === 'cancelled' || subStatus === 'past_due') return false;
  if (subStatus === 'trialing' && tenant.trialEndsAt) {
    const expired = tenant.trialEndsAt.getTime() < Date.now();
    const paidExtension =
      tenant.currentPeriodEnd && tenant.currentPeriodEnd.getTime() >= Date.now();
    if (expired && !paidExtension) return false;
  }
  return true;
}

export async function listPublicDiscoveryVenues(params?: {
  lat?: number;
  lng?: number;
  radiusKm?: number;
  geoOnly?: boolean;
  onlyOffers?: boolean;
  onlyAvailableTables?: boolean;
  q?: string;
  cuisine?: string;
}): Promise<PublicDiscoveryVenue[]> {
  return runWithGlobalRls(createPool(), async () => {
    const allPlans = await listSaasPlans(false);
    const planByCode = new Map(allPlans.map((p) => [p.code.toLowerCase(), p]));

    const activeTenants = await db
      .select()
      .from(tenants)
      .where(eq(tenants.status, 'active'));

    const eligibleTenants = activeTenants.filter((t) =>
      isTenantSubscriptionEligibleForDiscovery(t, planByCode.get(String(t.plan || '').toLowerCase())),
    );
    if (eligibleTenants.length === 0) return [];

    const tenantIds = eligibleTenants.map((t) => t.id);
    const tenantById = new Map(eligibleTenants.map((t) => [t.id, t]));

    const now = new Date();
    const [openBranches, allTables, allPromotions, allProducts, allFeedbacks, flashOffersByTenant] =
      await Promise.all([
        db
          .select()
          .from(branches)
          .where(
            and(
              inArray(branches.tenantId, tenantIds),
              eq(branches.isActive, true),
              eq(branches.isOpenNow, true),
            ),
          )
          .orderBy(asc(branches.id)),
        db.select().from(tables).where(inArray(tables.tenantId, tenantIds)),
        db
          .select()
          .from(promotions)
          .where(and(inArray(promotions.tenantId, tenantIds), eq(promotions.isActive, true)))
          .orderBy(desc(promotions.id)),
        db
          .select()
          .from(products)
          .where(and(inArray(products.tenantId, tenantIds), eq(products.isAvailable, true)))
          .orderBy(desc(products.isCombo), desc(products.isAiPromoted), asc(products.id)),
        db
          .select({ tenantId: guestFeedbacks.tenantId, rating: guestFeedbacks.rating })
          .from(guestFeedbacks)
          .where(inArray(guestFeedbacks.tenantId, tenantIds)),
        listActivePublicFlashOffersByTenantIds(tenantIds, now),
      ]);

    if (openBranches.length === 0) return [];

    const tablesByBranch = new Map<number, Array<typeof tables.$inferSelect>>();
    for (const tbl of allTables) {
      if (tbl.code === 'MOSTRADOR') continue;
      const list = tablesByBranch.get(tbl.branchId) || [];
      list.push(tbl);
      tablesByBranch.set(tbl.branchId, list);
    }
    const offersByTenant = new Map<number, PublicDiscoveryOffer[]>();
    for (const promo of allPromotions) {
      const activeDineIn = isPromotionActiveAtTime(promo, 'dine_in', now);
      const activeDelivery = isPromotionActiveAtTime(promo, 'delivery', now);
      if (!activeDineIn && !activeDelivery) continue;
      const list = offersByTenant.get(promo.tenantId) || [];
      list.push({
        id: promo.id,
        name: promo.name,
        code: promo.code,
        type: promo.type as PromotionType,
        value: promo.value,
        startHour: promo.startHour,
        endHour: promo.endHour,
        label: formatOfferLabel(promo),
        isActiveNow: true,
      });
      offersByTenant.set(promo.tenantId, list);
    }

    const productsByTenant = new Map<number, Array<typeof products.$inferSelect>>();
    const combosCountByTenant = new Map<number, number>();
    for (const prod of allProducts) {
      if (prod.isCombo) {
        combosCountByTenant.set(prod.tenantId, (combosCountByTenant.get(prod.tenantId) || 0) + 1);
      }
      const list = productsByTenant.get(prod.tenantId) || [];
      if (list.length < 6) {
        list.push(prod);
        productsByTenant.set(prod.tenantId, list);
      }
    }

    const ratingsByTenant = new Map<number, { sum: number; count: number }>();
    for (const fb of allFeedbacks) {
      const prev = ratingsByTenant.get(fb.tenantId) || { sum: 0, count: 0 };
      prev.sum += Number(fb.rating) || 0;
      prev.count += 1;
      ratingsByTenant.set(fb.tenantId, prev);
    }

    const hasUserCoords =
      typeof params?.lat === 'number' &&
      Number.isFinite(params.lat) &&
      typeof params?.lng === 'number' &&
      Number.isFinite(params.lng);

    const searchQ = String(params?.q || '').trim().toLowerCase();
    const cuisineFilter = String(params?.cuisine || '').trim().toLowerCase();
    const radiusKm =
      typeof params?.radiusKm === 'number' && Number.isFinite(params.radiusKm) && params.radiusKm > 0
        ? params.radiusKm
        : null;

    const venues: PublicDiscoveryVenue[] = [];
    for (const br of openBranches) {
      const tenant = tenantById.get(br.tenantId);
      if (!tenant) continue;

      const planRecord = planByCode.get(String(tenant.plan || '').toLowerCase());
      const isFreeTier = (planRecord?.monthlyPriceCents ?? 1) === 0;
      const canFlashOffers = Boolean(planRecord?.featuresJson.flashOffers);
      const canFlash = Boolean(
        planRecord?.featuresJson.flashOffers || planRecord?.featuresJson.promotionsAndCoupons,
      );

      const branchTables = tablesByBranch.get(br.id) || [];
      const totalTablesCount = branchTables.length;
      const availableTablesCount = branchTables.filter((t) => t.status === 'available').length;
      const occupancyPct =
        totalTablesCount > 0
          ? Math.round(((totalTablesCount - availableTablesCount) / totalTablesCount) * 100)
          : 100;

      const flashThreshold = Math.max(10, Math.min(90, br.flashOccupancyThresholdPct ?? 40));
      const flashDurationHours = Math.max(1, Math.min(8, br.flashDurationHours ?? 2));
      const flashOfferLabel = (br.flashOfferLabel || '2x1 en pintas').trim();
      const isFlashActive =
        canFlash &&
        Boolean(br.flashHappyHourEnabled) &&
        totalTablesCount > 0 &&
        availableTablesCount > 0 &&
        occupancyPct <= flashThreshold;

      const flashHappyHour: PublicDiscoveryFlashHappyHour | null = isFlashActive
        ? {
            active: true,
            offerLabel: flashOfferLabel,
            durationHours: flashDurationHours,
            occupancyPct,
            thresholdPct: flashThreshold,
            availableTablesCount,
            headline: `${flashOfferLabel} las próximas ${flashDurationHours} ${flashDurationHours === 1 ? 'hora' : 'horas'} · ${availableTablesCount} ${availableTablesCount === 1 ? 'mesa libre ahora' : 'mesas libres ahora'}`,
          }
        : null;

      const branchFlashOffers: FlashOfferRecord[] = canFlashOffers
        ? (flashOffersByTenant.get(tenant.id) || []).filter(
            (fo) => fo.branchId === null || fo.branchId === br.id,
          )
        : [];

      const activeOffers: PublicDiscoveryOffer[] = [...(offersByTenant.get(tenant.id) || [])];
      if (isFlashActive) {
        activeOffers.unshift({
          id: -br.id,
          name: `Flash Happy Hour · ${availableTablesCount} ${availableTablesCount === 1 ? 'mesa libre' : 'mesas libres'}`,
          code: 'FLASH-AHORA',
          type: 'happy_hour_2x1',
          value: 50,
          startHour: now.getHours(),
          endHour: (now.getHours() + flashDurationHours) % 24,
          label: flashOfferLabel,
          isActiveNow: true,
          isFlashAuto: true,
        });
      }
      for (let i = branchFlashOffers.length - 1; i >= 0; i -= 1) {
        const fo = branchFlashOffers[i];
        activeOffers.unshift({
          id: -100000 - fo.id,
          name: fo.title,
          code: 'FLASH',
          type: fo.discountType === 'two_for_one' ? 'happy_hour_2x1' : 'percent_discount',
          value: fo.discountPercent,
          startHour: new Date(fo.startsAt).getHours(),
          endHour: new Date(fo.endsAt).getHours(),
          label: formatFlashOfferBadgeLabel(fo),
          isActiveNow: true,
          isFlashOffer: true,
          flashOfferId: fo.id,
          endsAt: fo.endsAt,
          remainingUnits: fo.remainingUnits,
          totalUnits: fo.totalUnits,
          productId: fo.productId,
          productName: fo.productName,
          originalPriceCents: fo.originalPriceCents,
          flashPriceCents: fo.flashPriceCents,
          channel: fo.channel,
        });
      }

      const tenantProds = productsByTenant.get(tenant.id) || [];
      const combosCount = combosCountByTenant.get(tenant.id) || 0;
      const ratingStats = ratingsByTenant.get(tenant.id);
      const ratingAvg =
        ratingStats && ratingStats.count > 0
          ? Math.round((ratingStats.sum / ratingStats.count) * 10) / 10
          : null;

      let distanceKm: number | null = null;
      let walkingMinutes: number | null = null;
      if (
        hasUserCoords &&
        typeof br.latitude === 'number' &&
        Number.isFinite(br.latitude) &&
        typeof br.longitude === 'number' &&
        Number.isFinite(br.longitude)
      ) {
        distanceKm = haversineDistanceKm(params!.lat!, params!.lng!, br.latitude, br.longitude);
        walkingMinutes = Math.max(1, Math.round((distanceKm / 4.8) * 60));
      }

      if (params?.geoOnly) {
        if (distanceKm === null) continue;
        if (radiusKm !== null && distanceKm > radiusKm) continue;
      } else if (hasUserCoords && radiusKm !== null && distanceKm !== null && distanceKm > radiusKm) {
        continue;
      }

      if (params?.onlyOffers && activeOffers.length === 0 && combosCount === 0) {
        continue;
      }
      if (params?.onlyAvailableTables && availableTablesCount <= 0) {
        continue;
      }

      const cleanCuisine = (br.cuisineTag || 'Restaurante').trim();
      if (cuisineFilter && cuisineFilter !== 'todos' && cleanCuisine.toLowerCase() !== cuisineFilter) {
        continue;
      }

      if (searchQ) {
        const haystack = [
          tenant.name,
          br.name,
          tenant.city,
          br.address,
          cleanCuisine,
          br.discoveryBio || '',
          flashHappyHour?.headline || '',
          ...activeOffers.map((o) => `${o.name} ${o.label} ${o.code}`),
          ...tenantProds.map((p) => p.name),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(searchQ)) continue;
      }

      const fallbackImg = tenantProds.find((p) => p.imageUrl)?.imageUrl || '';

      venues.push({
        branchId: br.id,
        tenantId: tenant.id,
        slug: tenant.slug,
        restaurantName: tenant.name,
        branchName: br.name,
        city: tenant.city,
        address: br.address,
        phone: br.phone,
        plan: tenant.plan,
        isFreeTier,
        cuisineTag: cleanCuisine,
        discoveryBio: br.discoveryBio || '',
        coverImageUrl: br.coverImageUrl || fallbackImg,
        isOpenNow: br.isOpenNow,
        latitude: br.latitude ?? null,
        longitude: br.longitude ?? null,
        distanceKm,
        walkingMinutes,
        availableTablesCount,
        totalTablesCount,
        occupancyPct,
        flashHappyHour,
        activeFlashOffers: branchFlashOffers,
        ratingAvg,
        ratingCount: ratingStats?.count || 0,
        publicBookingEnabled: Boolean(tenant.publicBookingEnabled),
        deliveryEnabled: Boolean(tenant.deliveryEnabled),
        pickupEnabled: Boolean(tenant.pickupEnabled),
        themeAccentHex: '#0066E6',
        activeOffers,
        featuredProducts: tenantProds.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          priceCents: p.priceCents,
          imageUrl: p.imageUrl,
          isCombo: Boolean(p.isCombo),
        })),
        combosCount,
      });
    }

    venues.sort((a, b) => {
      if (a.distanceKm !== null && b.distanceKm !== null) {
        if (a.distanceKm !== b.distanceKm) return a.distanceKm - b.distanceKm;
      } else if (a.distanceKm !== null) {
        return -1;
      } else if (b.distanceKm !== null) {
        return 1;
      }
      const flashCountA = a.activeFlashOffers?.length || 0;
      const flashCountB = b.activeFlashOffers?.length || 0;
      if (flashCountA !== flashCountB) return flashCountB - flashCountA;
      const offerScoreA = a.activeOffers.length + (a.combosCount > 0 ? 1 : 0);
      const offerScoreB = b.activeOffers.length + (b.combosCount > 0 ? 1 : 0);
      if (offerScoreA !== offerScoreB) return offerScoreB - offerScoreA;
      if (a.availableTablesCount !== b.availableTablesCount) {
        return b.availableTablesCount - a.availableTablesCount;
      }
      return (b.ratingAvg || 0) - (a.ratingAvg || 0);
    });

    return venues;
  });
}

export async function getPublicDiscoveryVenueDetail(slug: string, branchId?: number) {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  if (!cleanSlug) throw new Error('Restaurante no encontrado.');

  return runWithGlobalRls(createPool(), async () => {
    const [tenant] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.slug, cleanSlug))
      .limit(1);
    if (!tenant || tenant.status !== 'active') {
      throw new Error('Restaurante no encontrado.');
    }
    const plans = await listSaasPlans(false);
    const planRecord = plans.find((p) => p.code.toLowerCase() === String(tenant.plan || '').toLowerCase());
    if (!isTenantSubscriptionEligibleForDiscovery(tenant, planRecord)) {
      throw new Error('Este local no está disponible actualmente en SIBERICA Go.');
    }

    const openBranches = await db
      .select()
      .from(branches)
      .where(
        and(
          eq(branches.tenantId, tenant.id),
          eq(branches.isActive, true),
          eq(branches.isOpenNow, true),
        ),
      )
      .orderBy(asc(branches.id));

    const targetBranch = branchId
      ? openBranches.find((b) => b.id === branchId)
      : openBranches[0];
    if (!targetBranch) {
      throw new Error('Este local se encuentra cerrado en este momento.');
    }

    const now = new Date();
    const canFlashOffers = Boolean(planRecord?.featuresJson.flashOffers);
    const [tenantCategories, tenantProducts, tenantPromotions, branchTables, branchFlashOffers] =
      await Promise.all([
        db
          .select()
          .from(categories)
          .where(eq(categories.tenantId, tenant.id))
          .orderBy(asc(categories.sortOrder), asc(categories.id)),
        db
          .select()
          .from(products)
          .where(and(eq(products.tenantId, tenant.id), eq(products.isAvailable, true)))
          .orderBy(desc(products.isCombo), asc(products.id)),
        db
          .select()
          .from(promotions)
          .where(and(eq(promotions.tenantId, tenant.id), eq(promotions.isActive, true)))
          .orderBy(desc(promotions.id)),
        db
          .select()
          .from(tables)
          .where(and(eq(tables.tenantId, tenant.id), eq(tables.branchId, targetBranch.id))),
        canFlashOffers
          ? listActivePublicFlashOffersForTenant(tenant.id, { branchId: targetBranch.id, now })
          : Promise.resolve([]),
      ]);

    const activeOffers: PublicDiscoveryOffer[] = tenantPromotions
      .filter((p) => isPromotionActiveAtTime(p, 'dine_in', now) || isPromotionActiveAtTime(p, 'delivery', now))
      .map((promo) => ({
        id: promo.id,
        name: promo.name,
        code: promo.code,
        type: promo.type as PromotionType,
        value: promo.value,
        startHour: promo.startHour,
        endHour: promo.endHour,
        label: formatOfferLabel(promo),
        isActiveNow: true,
      }));

    const physicalTables = branchTables.filter((t) => t.code !== 'MOSTRADOR');
    const totalTablesCount = physicalTables.length;
    const availableTablesCount = physicalTables.filter((t) => t.status === 'available').length;
    const occupancyPct =
      totalTablesCount > 0
        ? Math.round(((totalTablesCount - availableTablesCount) / totalTablesCount) * 100)
        : 100;

    const canFlash = Boolean(
      planRecord?.featuresJson.flashOffers || planRecord?.featuresJson.promotionsAndCoupons,
    );
    const flashThreshold = Math.max(10, Math.min(90, targetBranch.flashOccupancyThresholdPct ?? 40));
    const flashDurationHours = Math.max(1, Math.min(8, targetBranch.flashDurationHours ?? 2));
    const flashOfferLabel = (targetBranch.flashOfferLabel || '2x1 en pintas').trim();
    const isFlashActive =
      canFlash &&
      Boolean(targetBranch.flashHappyHourEnabled) &&
      totalTablesCount > 0 &&
      availableTablesCount > 0 &&
      occupancyPct <= flashThreshold;

    const flashHappyHour: PublicDiscoveryFlashHappyHour | null = isFlashActive
      ? {
          active: true,
          offerLabel: flashOfferLabel,
          durationHours: flashDurationHours,
          occupancyPct,
          thresholdPct: flashThreshold,
          availableTablesCount,
          headline: `${flashOfferLabel} las próximas ${flashDurationHours} ${flashDurationHours === 1 ? 'hora' : 'horas'} · ${availableTablesCount} ${availableTablesCount === 1 ? 'mesa libre ahora' : 'mesas libres ahora'}`,
        }
      : null;

    if (isFlashActive) {
      activeOffers.unshift({
        id: -targetBranch.id,
        name: `Flash Happy Hour · ${availableTablesCount} ${availableTablesCount === 1 ? 'mesa libre' : 'mesas libres'}`,
        code: 'FLASH-AHORA',
        type: 'happy_hour_2x1',
        value: 50,
        startHour: now.getHours(),
        endHour: (now.getHours() + flashDurationHours) % 24,
        label: flashOfferLabel,
        isActiveNow: true,
        isFlashAuto: true,
      });
    }

    for (let i = branchFlashOffers.length - 1; i >= 0; i -= 1) {
      const fo = branchFlashOffers[i];
      activeOffers.unshift({
        id: -100000 - fo.id,
        name: fo.title,
        code: 'FLASH',
        type: fo.discountType === 'two_for_one' ? 'happy_hour_2x1' : 'percent_discount',
        value: fo.discountPercent,
        startHour: new Date(fo.startsAt).getHours(),
        endHour: new Date(fo.endsAt).getHours(),
        label: formatFlashOfferBadgeLabel(fo),
        isActiveNow: true,
        isFlashOffer: true,
        flashOfferId: fo.id,
        endsAt: fo.endsAt,
        remainingUnits: fo.remainingUnits,
        totalUnits: fo.totalUnits,
        productId: fo.productId,
        productName: fo.productName,
        originalPriceCents: fo.originalPriceCents,
        flashPriceCents: fo.flashPriceCents,
        channel: fo.channel,
      });
    }

    const isFreeTier = planRecord
      ? planRecord.monthlyPriceCents === 0
      : String(tenant.plan || '').toLowerCase() === 'starter';

    return {
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        city: tenant.city,
        isFreeTier,
        publicBookingEnabled: Boolean(tenant.publicBookingEnabled),
        deliveryEnabled: Boolean(tenant.deliveryEnabled),
        pickupEnabled: Boolean(tenant.pickupEnabled),
      },
      branch: {
        id: targetBranch.id,
        name: targetBranch.name,
        address: targetBranch.address,
        phone: targetBranch.phone,
        cuisineTag: targetBranch.cuisineTag || 'Restaurante',
        discoveryBio: targetBranch.discoveryBio || '',
        coverImageUrl: targetBranch.coverImageUrl || '',
        latitude: targetBranch.latitude ?? null,
        longitude: targetBranch.longitude ?? null,
        availableTablesCount,
        totalTablesCount,
        occupancyPct,
        flashHappyHour,
      },
      activeOffers,
      activeFlashOffers: branchFlashOffers,
      categories: tenantCategories,
      products: tenantProducts,
    };
  });
}

function getArgentinaDayWindow(now: Date): {
  startOfToday: Date;
  startOfLastWeekDay: Date;
  endOfLastWeekDay: Date;
  lastWeekDayLabel: string;
  todayFormatted: string;
} {
  const arOffsetMs = 3 * 60 * 60 * 1000;
  const arNow = new Date(now.getTime() - arOffsetMs);
  const y = arNow.getUTCFullYear();
  const m = arNow.getUTCMonth();
  const d = arNow.getUTCDate();
  const startOfToday = new Date(Date.UTC(y, m, d, 3, 0, 0, 0));
  const startOfLastWeekDay = new Date(startOfToday.getTime() - 7 * 24 * 60 * 60 * 1000);
  const endOfLastWeekDay = new Date(startOfLastWeekDay.getTime() + 24 * 60 * 60 * 1000);
  const weekdayNames = [
    'domingo',
    'lunes',
    'martes',
    'miércoles',
    'jueves',
    'viernes',
    'sábado',
  ];
  const lastWeekDayLabel = `${weekdayNames[arNow.getUTCDay()]} pasado`;
  const todayFormatted = `${String(d).padStart(2, '0')}/${String(m + 1).padStart(2, '0')}/${y}`;
  return {
    startOfToday,
    startOfLastWeekDay,
    endOfLastWeekDay,
    lastWeekDayLabel,
    todayFormatted,
  };
}

function formatArsPlain(cents: number): string {
  const rounded = Math.round(cents / 100);
  return `$${rounded.toLocaleString('es-AR')}`;
}

function isAntifraudLogAction(action: string): boolean {
  const upper = action.toUpperCase();
  return (
    upper.includes('ANTIFRAUD') ||
    upper.includes('CREDIT_NOTE') ||
    upper.includes('DISCOUNT') ||
    upper.includes('CANCEL') ||
    upper.includes('VOID') ||
    upper.includes('CASH_REGISTER_CLOSED')
  );
}

export async function getExecutivePulseSnapshot(
  tenantId: number,
  options?: { branchId?: number | null; registerId?: number | null },
): Promise<ExecutivePulseSnapshot> {
  await assertTenantFeature(
    tenantId,
    'executivePulse',
    'Pulso Móvil Ejecutivo (/pulso)',
  );

  const now = new Date();
  const { startOfToday, startOfLastWeekDay, endOfLastWeekDay, lastWeekDayLabel, todayFormatted } =
    getArgentinaDayWindow(now);
  const tenDaysAgo = new Date(startOfToday.getTime() - 10 * 24 * 60 * 60 * 1000);
  const twoDaysAgo = new Date(now.getTime() - 48 * 60 * 60 * 1000);

  const [
    [tenant],
    tenantBranches,
    tenantTables,
    tenantOrders,
    pendingRequests,
    tenantRegisters,
    tenantMovements,
    tenantInvoices,
    recentAuditRows,
    privateFeedbacks,
    catRows,
    prodRows,
    ingRows,
    recipeRows,
  ] = await Promise.all([
    db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
    db
      .select()
      .from(branches)
      .where(eq(branches.tenantId, tenantId))
      .orderBy(asc(branches.id)),
    db.select().from(tables).where(eq(tables.tenantId, tenantId)),
    db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.tenantId, tenantId),
          or(
            gte(orders.createdAt, tenDaysAgo),
            eq(orders.paymentStatus, 'unpaid'),
            inArray(orders.status, ['Received', 'Accepted', 'InPreparation', 'Ready']),
          ),
        ),
      )
      .orderBy(desc(orders.id)),
    db
      .select()
      .from(tableRequests)
      .where(and(eq(tableRequests.tenantId, tenantId), eq(tableRequests.status, 'pending'))),
    db
      .select()
      .from(cashRegisters)
      .where(eq(cashRegisters.tenantId, tenantId))
      .orderBy(desc(cashRegisters.id))
      .limit(40),
    db
      .select()
      .from(cashMovements)
      .where(and(eq(cashMovements.tenantId, tenantId), gte(cashMovements.createdAt, tenDaysAgo)))
      .orderBy(desc(cashMovements.id))
      .limit(600),
    db
      .select()
      .from(invoices)
      .where(and(eq(invoices.tenantId, tenantId), gte(invoices.createdAt, tenDaysAgo)))
      .orderBy(desc(invoices.id))
      .limit(600),
    db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.tenantId, tenantId))
      .orderBy(desc(auditLogs.id))
      .limit(120),
    db
      .select()
      .from(guestFeedbacks)
      .where(
        and(
          eq(guestFeedbacks.tenantId, tenantId),
          eq(guestFeedbacks.routedTo, 'private_alert'),
          gte(guestFeedbacks.createdAt, twoDaysAgo),
        ),
      )
      .orderBy(desc(guestFeedbacks.id))
      .limit(20),
    db.select().from(categories).where(eq(categories.tenantId, tenantId)),
    db.select().from(products).where(eq(products.tenantId, tenantId)).orderBy(asc(products.id)),
    db.select().from(ingredients).where(eq(ingredients.tenantId, tenantId)),
    db.select().from(productRecipes).where(eq(productRecipes.tenantId, tenantId)),
  ]);

  if (!tenant) {
    throw new Error('Restaurante no encontrado.');
  }

  const branchNameById = new Map(tenantBranches.map((b) => [b.id, b.name]));
  const requestedBranchId =
    options?.branchId && Number.isInteger(options.branchId) && branchNameById.has(options.branchId)
      ? options.branchId
      : null;

  const filteredTables = requestedBranchId
    ? tenantTables.filter((t) => t.branchId === requestedBranchId)
    : tenantTables;
  const physicalTables = filteredTables.filter((t) => t.code !== 'MOSTRADOR');
  const totalTables = physicalTables.length;
  const browsingTables = physicalTables.filter((t) => t.status === 'browsing').length;
  const occupiedTables = physicalTables.filter((t) => t.status === 'occupied').length;
  const reservedTables = physicalTables.filter((t) => t.status === 'reserved').length;
  const attentionTables = physicalTables.filter((t) => t.status === 'attention_needed').length;
  const availableTables = physicalTables.filter((t) => t.status === 'available').length;
  const occupancyRatePct =
    totalTables > 0
      ? Math.round(((occupiedTables + browsingTables + reservedTables + attentionTables) / totalTables) * 100)
      : 0;

  const filteredRequests = requestedBranchId
    ? pendingRequests.filter((r) => r.branchId === requestedBranchId)
    : pendingRequests;

  const filteredOrders = requestedBranchId
    ? tenantOrders.filter((o) => o.branchId === requestedBranchId)
    : tenantOrders;

  const validOrders = filteredOrders.filter(
    (o) => o.status !== 'Rejected' && o.status !== 'Cancelled',
  );

  const kitchenQueuedCount = validOrders.filter((o) =>
    ['Received', 'Accepted'].includes(o.status),
  ).length;
  const kitchenInPrepCount = validOrders.filter((o) => o.status === 'InPreparation').length;
  const kitchenReadyCount = validOrders.filter((o) => o.status === 'Ready').length;
  const delayedCutoffMs = now.getTime() - 20 * 60 * 1000;
  const delayedOrdersCount = validOrders.filter(
    (o) =>
      ['Received', 'Accepted', 'InPreparation'].includes(o.status) &&
      new Date(o.createdAt).getTime() < delayedCutoffMs,
  ).length;

  const unpaidOrders = validOrders.filter((o) => o.paymentStatus === 'unpaid');
  const unpaidOrdersCount = unpaidOrders.length;
  const unpaidTotalCents = unpaidOrders.reduce((acc, o) => acc + o.totalCents, 0);

  const todayValidOrders = validOrders.filter((o) => new Date(o.createdAt) >= startOfToday);
  const lastWeekOrders = validOrders.filter((o) => {
    const dt = new Date(o.createdAt);
    return dt >= startOfLastWeekDay && dt < endOfLastWeekDay;
  });

  const todayRevenueCents = todayValidOrders.reduce((acc, o) => acc + o.totalCents, 0);
  const todayOrdersCount = todayValidOrders.length;
  const todayAverageTicketCents =
    todayOrdersCount > 0 ? Math.round(todayRevenueCents / todayOrdersCount) : 0;

  const lastWeekSameDayRevenueCents = lastWeekOrders.reduce((acc, o) => acc + o.totalCents, 0);
  const lastWeekSameDayOrdersCount = lastWeekOrders.length;
  const deltaCents = todayRevenueCents - lastWeekSameDayRevenueCents;
  const deltaPercent =
    lastWeekSameDayRevenueCents > 0
      ? Math.round((deltaCents / lastWeekSameDayRevenueCents) * 100)
      : null;

  const filteredRegisters = requestedBranchId
    ? tenantRegisters.filter((r) => r.branchId === requestedBranchId)
    : tenantRegisters;
  const registerBranchById = new Map(tenantRegisters.map((r) => [r.id, r.branchId]));

  const filteredInvoices = requestedBranchId
    ? tenantInvoices.filter((inv) => {
        if (!inv.registerId) return true;
        return registerBranchById.get(inv.registerId) === requestedBranchId;
      })
    : tenantInvoices;
  const filteredMovements = requestedBranchId
    ? tenantMovements.filter((m) => registerBranchById.get(m.registerId) === requestedBranchId)
    : tenantMovements;

  const todayIssuedInvoices = filteredInvoices.filter(
    (inv) =>
      !inv.invoiceType.startsWith('Nota de Crédito') &&
      new Date(inv.createdAt) >= startOfToday,
  );

  const paymentMap = new Map<PaymentMethod, { method: PaymentMethod; label: string; totalCents: number; count: number }>();
  for (const inv of todayIssuedInvoices) {
    const parts =
      Array.isArray(inv.paymentsJson) && inv.paymentsJson.length > 0
        ? inv.paymentsJson
        : [{ method: (inv.paymentMethod || 'cash') as PaymentMethod, amountCents: inv.totalCents }];
    for (const part of parts) {
      const method = (part.method || 'cash') as PaymentMethod;
      const label = PAYMENT_METHOD_LABELS[method] || method;
      const prev = paymentMap.get(method) || { method, label, totalCents: 0, count: 0 };
      prev.totalCents += part.amountCents;
      prev.count += 1;
      paymentMap.set(method, prev);
    }
  }
  const paymentBreakdownToday = Array.from(paymentMap.values()).sort(
    (a, b) => b.totalCents - a.totalCents,
  );

  const openRegistersRaw = filteredRegisters.filter((r) => r.status === 'open');
  const openRegisters = openRegistersRaw.map((reg) => {
    const regMovs = filteredMovements.filter((m) => m.registerId === reg.id);
    const regInvs = filteredInvoices.filter(
      (i) => i.registerId === reg.id && !i.invoiceType.startsWith('Nota de Crédito'),
    );
    const sumBy = (type: 'income' | 'expense', method?: PaymentMethod) =>
      regMovs
        .filter((m) => m.type === type && (!method || m.paymentMethod === method))
        .reduce((acc, m) => acc + m.amountCents, 0);

    const cashInCents = sumBy('income', 'cash');
    const cashExpenseCents = sumBy('expense', 'cash');
    const cardInCents = sumBy('income', 'card');
    const transferInCents = sumBy('income', 'transfer');
    const mercadoPagoInCents = sumBy('income', 'mercadopago');
    const otherInCents = sumBy('income', 'other');
    const expectedCashCents = reg.openingAmountCents + cashInCents - cashExpenseCents;

    return {
      id: reg.id,
      branchId: reg.branchId,
      branchName: branchNameById.get(reg.branchId) || 'Casa Central',
      shiftName: reg.shiftName,
      openedByEmail: reg.openedByEmail,
      openedAt: reg.openedAt.toISOString(),
      openingAmountCents: reg.openingAmountCents,
      expectedCashCents,
      cashInCents,
      cashExpenseCents,
      cardInCents,
      transferInCents,
      mercadoPagoInCents,
      otherInCents,
      tipsTotalCents: regInvs.reduce((acc, i) => acc + i.tipCents, 0),
      discountsTotalCents: regInvs.reduce((acc, i) => acc + i.discountCents, 0),
      blindDrop: reg.blindDrop,
    };
  });

  const targetClosedRaw =
    (options?.registerId
      ? filteredRegisters.find((r) => r.id === options.registerId && r.status === 'closed')
      : undefined) ||
    filteredRegisters.find((r) => r.status === 'closed') ||
    null;

  const latestClosedRegister = targetClosedRaw
    ? {
        id: targetClosedRaw.id,
        branchId: targetClosedRaw.branchId,
        branchName: branchNameById.get(targetClosedRaw.branchId) || 'Casa Central',
        shiftName: targetClosedRaw.shiftName,
        closedByEmail: targetClosedRaw.closedByEmail || targetClosedRaw.openedByEmail,
        closedAt: (targetClosedRaw.closedAt || targetClosedRaw.openedAt).toISOString(),
        openingAmountCents: targetClosedRaw.openingAmountCents,
        expectedCashCents: targetClosedRaw.expectedCashCents,
        declaredCashCents: targetClosedRaw.declaredCashCents ?? targetClosedRaw.expectedCashCents,
        differenceCents: targetClosedRaw.differenceCents ?? 0,
        cardTotalCents: targetClosedRaw.cardTotalCents,
        digitalTotalCents: targetClosedRaw.digitalTotalCents,
        tipsTotalCents: targetClosedRaw.tipsTotalCents,
        discountsTotalCents: targetClosedRaw.discountsTotalCents,
      }
    : null;

  const todayMovs = filteredMovements.filter((m) => new Date(m.createdAt) >= startOfToday);
  const todayCashIncomeCents = todayMovs
    .filter((m) => m.type === 'income' && m.paymentMethod === 'cash')
    .reduce((acc, m) => acc + m.amountCents, 0);
  const todayCashExpenseCents = todayMovs
    .filter((m) => m.type === 'expense' && m.paymentMethod === 'cash')
    .reduce((acc, m) => acc + m.amountCents, 0);
  const todayNetCashCents = todayCashIncomeCents - todayCashExpenseCents;

  const antifraudAlerts: ExecutivePulseAlertItem[] = [];
  for (const log of recentAuditRows) {
    if (new Date(log.timestamp) < twoDaysAgo) continue;
    if (!isAntifraudLogAction(log.action)) continue;
    const upper = log.action.toUpperCase();
    if (upper === 'CASH_REGISTER_CLOSED' && !log.details.includes('dif $-') && !/dif \$[1-9]/.test(log.details)) {
      continue;
    }
    const isHigh =
      upper.includes('ANTIFRAUD') ||
      upper.includes('CREDIT_NOTE') ||
      upper.includes('CANCEL') ||
      upper.includes('CASH_REGISTER_CLOSED');
    antifraudAlerts.push({
      id: `audit-${log.id}`,
      timestamp: log.timestamp.toISOString(),
      action: log.action,
      actorEmail: log.actorEmail,
      details: log.details,
      severity: isHigh ? 'high' : 'medium',
    });
    if (antifraudAlerts.length >= 15) break;
  }

  const reputationAlerts = privateFeedbacks
    .filter((f) => f.status !== 'resolved')
    .map((f) => ({
      id: f.id,
      rating: f.rating,
      comment: f.comment,
      tableCode: f.tableCode,
      createdAt: f.createdAt.toISOString(),
    }));

  const catNameById = new Map(catRows.map((c) => [c.id, c.name]));
  const ingMap = new Map(ingRows.map((i) => [i.id, i]));
  const lowStockItems: ExecutivePulseSnapshot['lowStockItems'] = [];
  for (const prod of prodRows) {
    const prodRecipes = recipeRows.filter((r) => r.productId === prod.id);
    const preferredRecipe =
      prodRecipes.find((r) => ingMap.get(r.ingredientId)?.unit === 'un') || prodRecipes[0];
    const ing = preferredRecipe ? ingMap.get(preferredRecipe.ingredientId) : undefined;
    if (!ing) continue;
    const currentUnits = Math.max(0, Math.round(ing.currentStockMilli / 1000));
    const minUnits = Math.max(0, Math.round(ing.minStockMilli / 1000));
    const isOutOfStock = currentUnits <= 0;
    const isLowStock = minUnits > 0 && currentUnits <= minUnits;
    if (isOutOfStock || isLowStock) {
      lowStockItems.push({
        productId: prod.id,
        productName: prod.name,
        categoryName: catNameById.get(prod.categoryId) || 'Carta',
        currentUnits,
        minUnits,
        isOutOfStock,
      });
    }
  }
  lowStockItems.sort((a, b) => Number(b.isOutOfStock) - Number(a.isOutOfStock) || a.currentUnits - b.currentUnits);

  const recentOrders = validOrders.slice(0, 10).map((o) => ({
    id: o.id,
    tableCode: o.tableCode,
    orderChannel: o.orderChannel,
    status: o.status as OrderStatus,
    paymentStatus: o.paymentStatus,
    totalCents: o.totalCents,
    createdAt: o.createdAt.toISOString(),
    itemsCount: Array.isArray(o.itemsJson)
      ? o.itemsJson.reduce((acc, it) => acc + (Number(it.quantity) || 1), 0)
      : 0,
  }));

  const selectedBranchLabel = requestedBranchId
    ? ` (${branchNameById.get(requestedBranchId) || 'Sucursal'})`
    : '';
  const vsWeekText =
    lastWeekSameDayRevenueCents > 0
      ? `${deltaCents >= 0 ? '+' : ''}${deltaPercent}% (${deltaCents >= 0 ? '+' : '-'}${formatArsPlain(Math.abs(deltaCents))} vs. ${lastWeekDayLabel}: ${formatArsPlain(lastWeekSameDayRevenueCents)})`
      : `Sin ventas registradas el ${lastWeekDayLabel}`;

  const lines: string[] = [
    `*RESUMEN NOCTURNO SIBERICA · ${tenant.name}${selectedBranchLabel}*`,
    `Fecha: ${todayFormatted} (${now.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' })} hs)`,
    ``,
    `*1. VENTAS DE HOY*`,
    `• Total vendido: *${formatArsPlain(todayRevenueCents)}* (${todayOrdersCount} pedidos · ticket prom. ${formatArsPlain(todayAverageTicketCents)})`,
    `• Comparación: ${vsWeekText}`,
  ];

  if (unpaidOrdersCount > 0) {
    lines.push(`• Pendiente de cobro en mesas: ${formatArsPlain(unpaidTotalCents)} (${unpaidOrdersCount} pedidos)`);
  }

  lines.push(``, `*2. PLATA REAL & MEDIOS DE PAGO*`);
  if (latestClosedRegister && (options?.registerId || openRegisters.length === 0)) {
    const diffLabel =
      latestClosedRegister.differenceCents === 0
        ? 'Sin diferencia ($0)'
        : `${latestClosedRegister.differenceCents > 0 ? '+' : '-'}${formatArsPlain(Math.abs(latestClosedRegister.differenceCents))}`;
    lines.push(
      `• Último cierre: Caja #${latestClosedRegister.id} (${latestClosedRegister.branchName} · ${latestClosedRegister.shiftName})`,
      `• Efectivo contado en caja: *${formatArsPlain(latestClosedRegister.declaredCashCents)}* (esperado ${formatArsPlain(latestClosedRegister.expectedCashCents)} · dif. ${diffLabel})`,
      `• Tarjeta: ${formatArsPlain(latestClosedRegister.cardTotalCents)} · Transferencia / MP: ${formatArsPlain(latestClosedRegister.digitalTotalCents)}`,
    );
    if (latestClosedRegister.tipsTotalCents > 0 || latestClosedRegister.discountsTotalCents > 0) {
      lines.push(
        `• Propinas: ${formatArsPlain(latestClosedRegister.tipsTotalCents)} · Descuentos: ${formatArsPlain(latestClosedRegister.discountsTotalCents)}`,
      );
    }
  } else if (openRegisters.length > 0) {
    for (const reg of openRegisters) {
      lines.push(
        `• Caja abierta #${reg.id} (${reg.branchName}): efectivo esperado *${formatArsPlain(reg.expectedCashCents)}* (entradas ${formatArsPlain(reg.cashInCents)} / salidas ${formatArsPlain(reg.cashExpenseCents)})`,
      );
    }
  }
  if (paymentBreakdownToday.length > 0) {
    lines.push(
      `• Cobrado hoy: ${paymentBreakdownToday.map((p) => `${p.label} ${formatArsPlain(p.totalCents)}`).join(' · ')}`,
    );
  } else {
    lines.push(`• Sin comprobantes cobrados hoy todavía.`);
  }

  lines.push(``, `*3. ALERTAS ANTIFRAUDE Y ARQUEO*`);
  if (antifraudAlerts.length === 0 && reputationAlerts.length === 0) {
    lines.push(`• Todo limpio: sin anulaciones, notas de crédito ni diferencias de caja.`);
  } else {
    for (const al of antifraudAlerts.slice(0, 4)) {
      lines.push(`• [${al.actorEmail}] ${al.details}`);
    }
    for (const rep of reputationAlerts.slice(0, 2)) {
      lines.push(`• [Reseña ${rep.rating}★ Mesa ${rep.tableCode}] ${rep.comment || 'Sin comentario'}`);
    }
  }

  lines.push(``, `*4. COMPRAR MAÑANA (STOCK BAJO / AGOTADO)*`);
  if (lowStockItems.length === 0) {
    lines.push(`• Stock completo: ningún producto por debajo del mínimo.`);
  } else {
    for (const st of lowStockItems.slice(0, 8)) {
      lines.push(
        `• ${st.productName}: ${st.isOutOfStock ? 'AGOTADO (0 u.)' : `${st.currentUnits} u. (mín ${st.minUnits} u.)`}`,
      );
    }
  }

  return {
    tenant: {
      id: tenant.id,
      name: tenant.name,
      city: tenant.city,
      slug: tenant.slug,
      planCode: tenant.plan,
    },
    generatedAt: now.toISOString(),
    selectedBranchId: requestedBranchId,
    branches: tenantBranches.map((b) => ({
      id: b.id,
      name: b.name,
      isActive: b.isActive,
      phone: b.phone || '',
    })),
    realtime: {
      totalTables,
      occupiedTables,
      reservedTables,
      attentionTables,
      availableTables,
      occupancyRatePct,
      pendingTableRequests: filteredRequests.length,
      kitchenQueuedCount,
      kitchenInPrepCount,
      kitchenReadyCount,
      delayedOrdersCount,
      unpaidOrdersCount,
      unpaidTotalCents,
    },
    salesComparison: {
      todayRevenueCents,
      todayOrdersCount,
      todayAverageTicketCents,
      lastWeekSameDayRevenueCents,
      lastWeekSameDayOrdersCount,
      lastWeekDayLabel,
      deltaCents,
      deltaPercent,
    },
    paymentBreakdownToday,
    cashSummary: {
      openRegisters,
      latestClosedRegister,
      todayCashIncomeCents,
      todayCashExpenseCents,
      todayNetCashCents,
    },
    antifraudAlerts,
    reputationAlerts,
    lowStockItems,
    recentOrders,
    whatsappSummaryText: lines.join('\n'),
  };
}

export async function getNightlyCashSummary(
  tenantId: number,
  options?: { branchId?: number | null; registerId?: number | null },
) {
  const pulse = await getExecutivePulseSnapshot(tenantId, options);
  const targetBranchId =
    options?.branchId ?? pulse.cashSummary.latestClosedRegister?.branchId ?? null;
  const defaultWhatsAppPhone =
    (targetBranchId
      ? pulse.branches.find((b) => b.id === targetBranchId)?.phone
      : undefined)?.trim() ||
    pulse.branches[0]?.phone?.trim() ||
    pulse.branches.find((b) => b.phone && b.phone.trim())?.phone?.trim() ||
    '';
  return {
    tenantName: pulse.tenant.name,
    registerId: pulse.cashSummary.latestClosedRegister?.id ?? null,
    defaultWhatsAppPhone,
    summaryText: pulse.whatsappSummaryText,
    snapshot: pulse,
  };
}
