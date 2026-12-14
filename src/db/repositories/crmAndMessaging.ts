import { and, asc, desc, eq } from 'drizzle-orm';
import { dispatchTransactionalEmail } from '../../../server/messaging.ts';
import { invalidateTenantMenuCache } from '../../../server/redisCache.ts';
import { createPool, db } from '../index.ts';
import { runWithTenantRls } from '../rls.ts';
import {
  PlanRestrictionError,
  assertTenantFeature,
  getTenantEntitlements,
  serializeSafeTenant,
  writeAudit,
} from '../repository.ts';
import { branches, messageDeliveries, orders, products, promotions, tenants } from '../schema.ts';
import type { PromotionType } from '../../types.ts';
import { serializeMessageDelivery, serializePromotion } from './blocksShared.ts';
import { listTenantFlashOffers } from './flashOffers.ts';

export async function listMessageDeliveries(tenantId?: number | null) {
  if (tenantId) {
    await assertTenantFeature(tenantId, 'automatedMessaging', 'Email Transaccional & WhatsApp Gratis');
  }
  const rows = tenantId
    ? await db
        .select()
        .from(messageDeliveries)
        .where(eq(messageDeliveries.tenantId, tenantId))
        .orderBy(desc(messageDeliveries.id))
        .limit(80)
    : await db.select().from(messageDeliveries).orderBy(desc(messageDeliveries.id)).limit(100);
  return rows.map(serializeMessageDelivery);
}

export async function sendTestMessaging(
  actor: { uid: string; email: string; tenantId?: number | null },
  input: {
    channel: 'email' | 'whatsapp';
    recipient: string;
    message?: string;
    smtpOverride?: {
      smtpHost?: string;
      smtpPort?: number;
      smtpSecure?: boolean;
      smtpUser?: string;
      smtpPass?: string;
      smtpFromEmail?: string;
      smtpReplyTo?: string;
    };
  },
) {
  if (actor.tenantId) {
    const tenantId = actor.tenantId;
    await runWithTenantRls(createPool(), tenantId, () =>
      assertTenantFeature(tenantId, 'automatedMessaging', 'Email Transaccional & WhatsApp Gratis'),
    );
  }
  if (input.channel === 'whatsapp') {
    throw new Error(
      'WhatsApp funciona de forma gratuita ($0) mediante enlace directo wa.me desde la pantalla de Reservas, Pedidos Delivery y Facturación sin API paga.',
    );
  }
  return dispatchTransactionalEmail({
    tenantId: actor.tenantId ?? null,
    to: input.recipient,
    subject: 'SIBERICA — Prueba de correo transaccional',
    text: input.message || 'Esta es una prueba exitosa de envío de correo desde SIBERICA.',
    eventType: 'manual_test',
    smtpOverride: !actor.tenantId ? input.smtpOverride : undefined,
  });
}

export async function getCrmAndDeliveryWorkspace(tenantId: number) {
  const ent = await getTenantEntitlements(tenantId);
  if (ent.isSubscriptionBlocked) {
    throw new PlanRestrictionError(
      ent.blockReason || 'Tu suscripción no está activa.',
      'SUBSCRIPTION_EXPIRED',
      402,
    );
  }
  const f = ent.plan.featuresJson;
  if (
    !f.onlineDeliveryStore &&
    !f.promotionsAndCoupons &&
    !f.automatedMessaging &&
    !f.flashOffers
  ) {
    throw new PlanRestrictionError(
      `La función "Tienda Online, Ofertas Flash, Promociones y Mensajería" no está incluida en tu plan actual (${ent.plan.name}). Actualizá al plan Pro o Enterprise desde "Mi Plan & Suscripción".`,
      'PLAN_UPGRADE_REQUIRED',
      403,
    );
  }

  const [
    tenantRow,
    promoRows,
    recentDeliveries,
    deliveryOrders,
    flashOffersList,
    tenantBranches,
    tenantProducts,
  ] = await Promise.all([
    db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
    db.select().from(promotions).where(eq(promotions.tenantId, tenantId)).orderBy(desc(promotions.id)),
    db
      .select()
      .from(messageDeliveries)
      .where(eq(messageDeliveries.tenantId, tenantId))
      .orderBy(desc(messageDeliveries.id))
      .limit(50),
    db.select().from(orders).where(eq(orders.tenantId, tenantId)).orderBy(desc(orders.id)).limit(120),
    f.flashOffers ? listTenantFlashOffers(tenantId) : Promise.resolve([]),
    f.flashOffers
      ? db
          .select({ id: branches.id, name: branches.name, isOpenNow: branches.isOpenNow })
          .from(branches)
          .where(and(eq(branches.tenantId, tenantId), eq(branches.isActive, true)))
          .orderBy(asc(branches.id))
      : Promise.resolve([]),
    f.flashOffers
      ? db
          .select({
            id: products.id,
            name: products.name,
            priceCents: products.priceCents,
            imageUrl: products.imageUrl,
            isAvailable: products.isAvailable,
          })
          .from(products)
          .where(eq(products.tenantId, tenantId))
          .orderBy(asc(products.name))
      : Promise.resolve([]),
  ]);

  if (!tenantRow[0]) throw new Error('Restaurante no encontrado.');

  return {
    tenant: serializeSafeTenant(tenantRow[0]),
    promotions: promoRows.map(serializePromotion),
    flashOffers: flashOffersList,
    branches: tenantBranches,
    products: tenantProducts,
    messageDeliveries: recentDeliveries.map(serializeMessageDelivery),
    deliveryOrders: deliveryOrders.filter((o) =>
      ['delivery', 'pickup'].includes(o.orderChannel || 'dine_in'),
    ),
  };
}

export async function createPromotion(
  actor: { uid: string; email: string; tenantId: number },
  input: {
    name: string;
    code?: string;
    type: PromotionType;
    value: number;
    minOrderPesos?: number;
    daysOfWeek?: number[];
    startHour?: number;
    endHour?: number;
    channel?: 'all' | 'dine_in' | 'delivery';
  },
) {
  await assertTenantFeature(
    actor.tenantId,
    'promotionsAndCoupons',
    'Promociones, Happy Hour & Cupones',
  );
  const name = String(input.name || '').trim().slice(0, 80);
  if (name.length < 2) throw new Error('Ingresá el nombre de la promoción.');
  const code = String(input.code || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 30);
  const value = Math.max(0, Math.round(Number(input.value) || 0));
  const minOrderCents = Math.max(0, Math.round((Number(input.minOrderPesos) || 0) * 100));

  const [created] = await db
    .insert(promotions)
    .values({
      tenantId: actor.tenantId,
      name,
      code,
      type: input.type,
      value,
      minOrderCents,
      daysOfWeekJson:
        Array.isArray(input.daysOfWeek) && input.daysOfWeek.length > 0
          ? input.daysOfWeek
          : [0, 1, 2, 3, 4, 5, 6],
      startHour: Math.max(0, Math.min(23, Math.round(Number(input.startHour ?? 0)))),
      endHour: Math.max(0, Math.min(23, Math.round(Number(input.endHour ?? 23)))),
      channel: input.channel || 'all',
      isActive: true,
    })
    .returning();

  await invalidateTenantMenuCache(actor.tenantId);

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'PROMOTION_CREATED',
    entityType: 'Promotion',
    entityId: String(created.id),
    details: `Promoción "${created.name}" (${created.code || 'Automática'}) creada.`,
  });

  return serializePromotion(created);
}

export async function togglePromotionStatus(
  actor: { uid: string; email: string; tenantId: number },
  promotionId: number,
  isActive: boolean,
) {
  await assertTenantFeature(
    actor.tenantId,
    'promotionsAndCoupons',
    'Promociones, Happy Hour & Cupones',
  );
  const [updated] = await db
    .update(promotions)
    .set({ isActive })
    .where(and(eq(promotions.id, promotionId), eq(promotions.tenantId, actor.tenantId)))
    .returning();
  if (!updated) throw new Error('Promoción no encontrada.');
  await invalidateTenantMenuCache(actor.tenantId);
  return serializePromotion(updated);
}

export async function deletePromotion(
  actor: { uid: string; email: string; tenantId: number },
  promotionId: number,
) {
  await assertTenantFeature(
    actor.tenantId,
    'promotionsAndCoupons',
    'Promociones, Happy Hour & Cupones',
  );
  await db
    .delete(promotions)
    .where(and(eq(promotions.id, promotionId), eq(promotions.tenantId, actor.tenantId)));
  await invalidateTenantMenuCache(actor.tenantId);
  return { ok: true };
}
