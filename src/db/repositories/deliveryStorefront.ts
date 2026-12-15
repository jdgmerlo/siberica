import crypto from 'node:crypto';
import { and, asc, desc, eq } from 'drizzle-orm';
import { dispatchTransactionalEmail } from '../../../server/messaging.ts';
import { isFlashOfferCurrentlyLive } from '../../../server/flashOffers.ts';
import { resolveBestPromotion } from '../../../server/promotions.ts';
import {
  CACHE_KEYS,
  cacheGetJson,
  cacheSetJson,
  invalidateTenantMenuCache,
} from '../../../server/redisCache.ts';
import { db } from '../index.ts';
import {
  PlanRestrictionError,
  assertTenantFeature,
  buildAuthoritativeOrderItems,
  getTenantEntitlements,
  serializeSafeTenant,
  writeAudit,
  type OrderItemInput,
} from '../repository.ts';
import {
  branches,
  categories,
  diningRooms,
  orders,
  products,
  promotions,
  qrSessions,
  tables,
  tenants,
  type DeliveryZoneJson,
} from '../schema.ts';
import type { DeliveryZone, FlashOfferRecord, PromotionRecord } from '../../types.ts';
import { serializePromotion } from './blocksShared.ts';
import {
  applyAndClaimFlashOffersForOrder,
  listActivePublicFlashOffersForTenant,
} from './flashOffers.ts';
import { evaluateKdsShieldForTenant } from './sibericaBrain.ts';

async function ensureChannelTableAndSession(
  tenantId: number,
  branchId: number,
  channelCode: 'DELIVERY' | 'RETIRO',
) {
  const [existingTbl] = await db
    .select()
    .from(tables)
    .where(and(eq(tables.tenantId, tenantId), eq(tables.code, channelCode)))
    .limit(1);

  let tbl = existingTbl;
  if (!tbl) {
    let [room] = await db
      .select()
      .from(diningRooms)
      .where(and(eq(diningRooms.tenantId, tenantId), eq(diningRooms.branchId, branchId)))
      .orderBy(asc(diningRooms.id))
      .limit(1);
    if (!room) {
      [room] = await db
        .insert(diningRooms)
        .values({ tenantId, branchId, name: 'Despacho Online' })
        .returning();
    }
    [tbl] = await db
      .insert(tables)
      .values({
        tenantId,
        branchId,
        diningRoomId: room.id,
        code: channelCode,
        seats: 1,
        qrToken: `qr-${tenantId}-${channelCode.toLowerCase()}-${crypto.randomUUID().slice(0, 6)}`,
        status: 'available',
      })
      .returning();
  }

  const now = new Date();
  const [existingSess] = await db
    .select()
    .from(qrSessions)
    .where(
      and(
        eq(qrSessions.tenantId, tenantId),
        eq(qrSessions.tableId, tbl.id),
        eq(qrSessions.isClosed, false),
      ),
    )
    .limit(1);

  if (existingSess) return { table: tbl, session: existingSess };

  const [createdSess] = await db
    .insert(qrSessions)
    .values({
      id: `qrs-${crypto.randomUUID()}`,
      token: tbl.qrToken,
      tenantId,
      branchId: tbl.branchId,
      tableId: tbl.id,
      tableCode: tbl.code,
      expiresAt: new Date(now.getTime() + 365 * 24 * 60 * 60_000),
      isClosed: false,
      messagesJson: [],
    })
    .returning();

  return { table: tbl, session: createdSess };
}

export async function updateTenantDeliverySettings(
  actor: { uid: string; email: string; tenantId: number },
  input: {
    deliveryEnabled?: boolean;
    pickupEnabled?: boolean;
    deliveryFeePesos?: number;
    freeDeliveryAbovePesos?: number;
    deliveryMinOrderPesos?: number;
    deliveryEtaMinutes?: number;
    deliveryZones?: DeliveryZone[];
  },
) {
  await assertTenantFeature(
    actor.tenantId,
    'onlineDeliveryStore',
    'Tienda Online Propia (Delivery & Retiro)',
  );

  const [existing] = await db.select().from(tenants).where(eq(tenants.id, actor.tenantId)).limit(1);
  if (!existing) throw new Error('Restaurante no encontrado.');

  const zones: DeliveryZoneJson[] = Array.isArray(input.deliveryZones)
    ? input.deliveryZones
        .slice(0, 20)
        .map((z) => ({
          id: String(z.id || '').trim() || `zn-${crypto.randomUUID().slice(0, 6)}`,
          name: String(z.name || '').trim().slice(0, 60),
          feePesos: Math.max(0, Math.round(Number(z.feePesos) || 0)),
          etaMinutes: Math.max(10, Math.min(180, Math.round(Number(z.etaMinutes) || 40))),
        }))
        .filter((z) => z.name.length > 0)
    : existing.deliveryZonesJson;

  const [updated] = await db
    .update(tenants)
    .set({
      deliveryEnabled:
        typeof input.deliveryEnabled === 'boolean' ? input.deliveryEnabled : existing.deliveryEnabled,
      pickupEnabled:
        typeof input.pickupEnabled === 'boolean' ? input.pickupEnabled : existing.pickupEnabled,
      deliveryFeeCents:
        input.deliveryFeePesos !== undefined
          ? Math.max(0, Math.round(Number(input.deliveryFeePesos) || 0) * 100)
          : existing.deliveryFeeCents,
      freeDeliveryAboveCents:
        input.freeDeliveryAbovePesos !== undefined
          ? Math.max(0, Math.round(Number(input.freeDeliveryAbovePesos) || 0) * 100)
          : existing.freeDeliveryAboveCents,
      deliveryMinOrderCents:
        input.deliveryMinOrderPesos !== undefined
          ? Math.max(0, Math.round(Number(input.deliveryMinOrderPesos) || 0) * 100)
          : existing.deliveryMinOrderCents,
      deliveryEtaMinutes:
        input.deliveryEtaMinutes !== undefined
          ? Math.max(10, Math.min(180, Math.round(Number(input.deliveryEtaMinutes) || 40)))
          : existing.deliveryEtaMinutes,
      deliveryZonesJson: zones,
    })
    .where(eq(tenants.id, actor.tenantId))
    .returning();

  await invalidateTenantMenuCache(actor.tenantId, updated.slug);

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'DELIVERY_AND_CHANNEL_SETTINGS_UPDATED',
    entityType: 'Tenant',
    entityId: String(actor.tenantId),
    details: `Tienda online (${updated.deliveryEnabled ? 'Delivery ON' : 'OFF'} / ${updated.pickupEnabled ? 'Retiro ON' : 'OFF'}) actualizada.`,
  });

  return serializeSafeTenant(updated);
}

export async function getPublicStorefrontBySlug(slug: string) {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  if (!cleanSlug) throw new Error('Local no encontrado.');

  const cacheKey = CACHE_KEYS.storefrontBySlug(cleanSlug);
  const cached = await cacheGetJson<{
    tenant: ReturnType<typeof serializeSafeTenant>;
    branches: Array<typeof branches.$inferSelect>;
    categories: Array<typeof categories.$inferSelect>;
    products: Array<typeof products.$inferSelect>;
    promotions: PromotionRecord[];
    flashOffers?: FlashOfferRecord[];
  }>(cacheKey);
  if (cached) {
    const now = new Date();
    return {
      ...cached,
      flashOffers: Array.isArray(cached.flashOffers)
        ? cached.flashOffers.filter((fo) =>
            isFlashOfferCurrentlyLive(fo, { channel: 'delivery', now }),
          )
        : [],
    };
  }

  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, cleanSlug)).limit(1);
  if (!tenant || tenant.status !== 'active') {
    throw new Error('Este restaurante no está disponible en este momento.');
  }

  const ent = await getTenantEntitlements(tenant.id);
  if (ent.isSubscriptionBlocked) {
    throw new Error(
      'La tienda online de este local se encuentra pausada temporalmente por estado de suscripción.',
    );
  }
  if (!ent.plan.featuresJson.onlineDeliveryStore) {
    throw new Error('Este restaurante aún no habilitó su tienda online directa.');
  }
  if (!tenant.deliveryEnabled && !tenant.pickupEnabled) {
    throw new Error('La tienda online de este local se encuentra pausada temporalmente.');
  }

  const [tenantBranches, tenantCats, tenantProds, activePromos, liveFlashOffers] =
    await Promise.all([
      db
        .select()
        .from(branches)
        .where(and(eq(branches.tenantId, tenant.id), eq(branches.isActive, true))),
      db
        .select()
        .from(categories)
        .where(eq(categories.tenantId, tenant.id))
        .orderBy(asc(categories.sortOrder)),
      db
        .select()
        .from(products)
        .where(and(eq(products.tenantId, tenant.id), eq(products.isAvailable, true)))
        .orderBy(asc(products.id)),
      db
        .select()
        .from(promotions)
        .where(and(eq(promotions.tenantId, tenant.id), eq(promotions.isActive, true)))
        .orderBy(desc(promotions.id)),
      ent.plan.featuresJson.flashOffers
        ? listActivePublicFlashOffersForTenant(tenant.id, { channel: 'delivery' })
        : Promise.resolve([]),
    ]);

  const payload = {
    tenant: serializeSafeTenant(tenant),
    branches: tenantBranches,
    categories: tenantCats,
    products: tenantProds,
    promotions: activePromos.filter((p) => p.channel !== 'dine_in').map(serializePromotion),
    flashOffers: liveFlashOffers,
  };
  await cacheSetJson(cacheKey, payload, 30);
  return payload;
}

export async function createPublicDeliveryOrder(
  slug: string,
  input: {
    mode: 'delivery' | 'pickup';
    branchId?: number;
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    address?: string;
    zoneId?: string;
    promoCode?: string;
    items: OrderItemInput[];
    notes?: string;
    idempotencyKey?: string;
    paymentMethod?: 'cash_on_delivery' | 'transfer' | 'mercadopago';
  },
) {
  const storefront = await getPublicStorefrontBySlug(slug);
  const tenant = storefront.tenant;
  const mode: 'delivery' | 'pickup' = input.mode === 'pickup' ? 'pickup' : 'delivery';
  if (mode === 'delivery' && !tenant.deliveryEnabled) {
    throw new Error('El delivery propio está pausado. Podés elegir Retiro en Local.');
  }
  if (mode === 'pickup' && !tenant.pickupEnabled) {
    throw new Error('El retiro en local está pausado.');
  }

  const customerName = String(input.customerName || '').trim().slice(0, 80);
  const customerPhone = String(input.customerPhone || '').trim().slice(0, 40);
  const customerEmail = String(input.customerEmail || '').trim().toLowerCase().slice(0, 120);
  const address = String(input.address || '').trim().slice(0, 220);

  if (customerName.length < 2) throw new Error('Ingresá tu nombre completo.');
  if (customerPhone.length < 6) throw new Error('Ingresá un teléfono/WhatsApp válido.');
  if (mode === 'delivery' && address.length < 5) {
    throw new Error('Ingresá la dirección completa de entrega (calle, altura, piso/depto).');
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error('Agregá al menos un plato a tu carrito.');
  }

  const idemKey =
    String(input.idempotencyKey || '').trim() || `web-${mode}-${crypto.randomUUID()}`;
  const [dup] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.tenantId, tenant.id), eq(orders.idempotencyKey, idemKey)))
    .limit(1);
  if (dup) {
    return { order: dup, trackingCode: dup.trackingCode || '', deduplicated: true };
  }

  const branchId =
    storefront.branches.find((b) => b.id === Number(input.branchId))?.id ||
    storefront.branches[0]?.id;
  if (!branchId) throw new Error('No hay sucursal activa.');

  const { authoritativeItems, orderTotalCents: subtotalCents } = await buildAuthoritativeOrderItems(
    tenant.id,
    input.items,
  );

  if (
    mode === 'delivery' &&
    (tenant.deliveryMinOrderCents || 0) > 0 &&
    subtotalCents < (tenant.deliveryMinOrderCents || 0)
  ) {
    throw new Error(
      `El pedido mínimo para delivery es $${Math.round((tenant.deliveryMinOrderCents || 0) / 100)}.`,
    );
  }

  const zones = Array.isArray(tenant.deliveryZonesJson) ? tenant.deliveryZonesJson : [];
  const chosenZone = zones.find((z) => z.id === input.zoneId);
  let deliveryFeeCents =
    mode === 'delivery'
      ? chosenZone
        ? chosenZone.feePesos * 100
        : tenant.deliveryFeeCents || 0
      : 0;

  if (
    mode === 'delivery' &&
    (tenant.freeDeliveryAboveCents || 0) > 0 &&
    subtotalCents >= (tenant.freeDeliveryAboveCents || 0)
  ) {
    deliveryFeeCents = 0;
  }

  const ent = await getTenantEntitlements(tenant.id);
  const allowPromos = Boolean(ent.plan.featuresJson.promotionsAndCoupons);
  const allowFlashOffers = Boolean(ent.plan.featuresJson.flashOffers);

  if (!allowPromos && input.promoCode && input.promoCode.trim()) {
    throw new PlanRestrictionError(
      `Los cupones promocionales no están incluidos en el plan ${ent.plan.name}.`,
      'PLAN_UPGRADE_REQUIRED',
      403,
    );
  }

  let flashDiscountCents = 0;
  let flashLabel = '';
  if (allowFlashOffers) {
    const flashResult = await applyAndClaimFlashOffersForOrder({
      tenantId: tenant.id,
      branchId,
      channel: 'delivery',
      items: authoritativeItems,
    });
    flashDiscountCents = flashResult.discountCents;
    flashLabel = flashResult.summaryLabel;
  }

  const subtotalAfterFlashCents = Math.max(0, subtotalCents - flashDiscountCents);

  let promoResult: ReturnType<typeof resolveBestPromotion> = {
    matchedPromo: null,
    discountCents: 0,
    freeDelivery: false,
    appliedLabel: '',
  };

  if (allowPromos) {
    const activePromos = await db
      .select()
      .from(promotions)
      .where(and(eq(promotions.tenantId, tenant.id), eq(promotions.isActive, true)));

    promoResult = resolveBestPromotion({
      activePromos,
      targetChannel: 'delivery',
      subtotalCents: subtotalAfterFlashCents,
      deliveryFeeCents,
      items: authoritativeItems,
      promoCode: input.promoCode,
    });

    if (promoResult.matchedPromo) {
      await db
        .update(promotions)
        .set({ usageCount: promoResult.matchedPromo.usageCount + 1 })
        .where(eq(promotions.id, promoResult.matchedPromo.id));
    }
  }

  const discountCents = Math.min(subtotalCents, flashDiscountCents + promoResult.discountCents);
  const appliedPromoCode = [flashLabel, promoResult.appliedLabel]
    .filter(Boolean)
    .join(' + ')
    .slice(0, 80);
  if (promoResult.freeDelivery) {
    deliveryFeeCents = 0;
  }

  const totalCents = Math.max(0, subtotalCents - discountCents + deliveryFeeCents);
  const trackingCode = `TRK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

  const channelCode = mode === 'pickup' ? 'RETIRO' : 'DELIVERY';
  const { table, session } = await ensureChannelTableAndSession(tenant.id, branchId, channelCode);

  const [created] = await db
    .insert(orders)
    .values({
      tenantId: tenant.id,
      branchId,
      tableId: table.id,
      tableCode: channelCode,
      qrSessionId: session.id,
      idempotencyKey: idemKey,
      orderChannel: mode,
      trackingCode,
      deliveryAddress:
        mode === 'delivery'
          ? chosenZone
            ? `${address} (${chosenZone.name})`
            : address
          : 'Retira en el local',
      deliveryCustomerName: customerName,
      deliveryCustomerPhone: customerPhone,
      deliveryFeeCents,
      discountCents,
      promoCode: appliedPromoCode,
      guestId: null,
      status: 'Received',
      paymentStatus: 'unpaid',
      itemsJson: authoritativeItems,
      totalCents,
      customerNotes: `${mode === 'delivery' ? 'DELIVERY' : 'RETIRO'} · Pago: ${input.paymentMethod || 'cash_on_delivery'}${input.notes ? ` · ${input.notes}` : ''}`.slice(
        0,
        250,
      ),
    })
    .returning();

  if (ent.plan.featuresJson.automatedMessaging && customerEmail) {
    await dispatchTransactionalEmail({
      tenantId: tenant.id,
      to: customerEmail,
      subject: `${tenant.name} — Confirmación Pedido #${created.id} (${trackingCode})`,
      text: `Hola ${customerName}, confirmamos tu pedido #${created.id} por $${Math.round(totalCents / 100)} ARS. Código de seguimiento: ${trackingCode}.`,
      eventType: 'delivery_order_received',
    });
  }

  await evaluateKdsShieldForTenant(tenant.id);

  return {
    order: created,
    trackingCode,
    deduplicated: false,
  };
}

export async function getPublicDeliveryOrderStatus(trackingCode: string) {
  const clean = String(trackingCode || '').trim().toUpperCase();
  if (!clean) throw new Error('Código de seguimiento requerido.');
  const [ord] = await db.select().from(orders).where(eq(orders.trackingCode, clean)).limit(1);
  if (!ord) throw new Error('Pedido no encontrado con ese código de seguimiento.');
  const [tenant] = await db
    .select({
      id: tenants.id,
      name: tenants.name,
      slug: tenants.slug,
      status: tenants.status,
      deliveryEtaMinutes: tenants.deliveryEtaMinutes,
    })
    .from(tenants)
    .where(eq(tenants.id, ord.tenantId))
    .limit(1);
  if (!tenant || tenant.status !== 'active') {
    throw new Error('Restaurante no disponible.');
  }
  const maskedAddress = ord.deliveryAddress
    ? ord.deliveryAddress.replace(/\b\d{2,5}\b/g, (d) => `${d[0]}${'*'.repeat(Math.max(1, d.length - 1))}`)
    : null;
  return {
    order: {
      id: ord.id,
      tenantId: ord.tenantId,
      tableCode: ord.tableCode,
      orderChannel: ord.orderChannel,
      status: ord.status,
      totalCents: ord.totalCents,
      trackingCode: ord.trackingCode,
      createdAt: ord.createdAt,
      itemsJson: ord.itemsJson,
      deliveryAddress: maskedAddress,
    },
    tenant: {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      deliveryEtaMinutes: tenant.deliveryEtaMinutes,
    },
  };
}
