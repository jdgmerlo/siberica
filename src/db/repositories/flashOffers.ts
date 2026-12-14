import { and, asc, desc, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import {
  evaluateCartFlashOffers,
  formatFlashOfferBadgeLabel,
  getRemainingFlashUnits,
  isFlashOfferCurrentlyLive,
  type FlashCartItemInput,
} from '../../../server/flashOffers.ts';
import { invalidateTenantMenuCache } from '../../../server/redisCache.ts';
import { db } from '../index.ts';
import { branches, flashOffers, products, tenants } from '../schema.ts';
import type { FlashOfferDiscountType, FlashOfferRecord } from '../../types.ts';
import { assertTenantFeature } from './plansAndEntitlements.ts';
import { writeAudit } from './shared.ts';

export function serializeFlashOffer(
  row: typeof flashOffers.$inferSelect,
  extra?: {
    branchName?: string | null;
    productName?: string | null;
    productImageUrl?: string;
    now?: Date;
  },
): FlashOfferRecord {
  const remainingUnits = getRemainingFlashUnits(row);
  const isLiveNow = isFlashOfferCurrentlyLive(row, { now: extra?.now });
  const discountType: FlashOfferDiscountType =
    row.discountType === 'fixed_price'
      ? 'fixed_price'
      : row.discountType === 'two_for_one'
        ? 'two_for_one'
        : 'percent';
  const channel: FlashOfferRecord['channel'] =
    row.channel === 'dine_in' || row.channel === 'delivery' ? row.channel : 'all';

  return {
    id: row.id,
    tenantId: row.tenantId,
    branchId: row.branchId ?? null,
    branchName: extra?.branchName ?? null,
    productId: row.productId ?? null,
    productName: extra?.productName ?? null,
    productImageUrl: extra?.productImageUrl || '',
    title: row.title,
    description: row.description || '',
    discountType,
    discountPercent: row.discountPercent,
    originalPriceCents: row.originalPriceCents,
    flashPriceCents: row.flashPriceCents,
    totalUnits: row.totalUnits ?? null,
    claimedUnits: row.claimedUnits,
    remainingUnits,
    channel,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    isActive: row.isActive,
    isLiveNow,
    createdByEmail: row.createdByEmail,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listTenantFlashOffers(tenantId: number): Promise<FlashOfferRecord[]> {
  await assertTenantFeature(
    tenantId,
    'flashOffers',
    'Ofertas Flash en Vivo (Relámpago & Anti-Merma)',
  );

  const [rows, tenantBranches, tenantProducts] = await Promise.all([
    db
      .select()
      .from(flashOffers)
      .where(eq(flashOffers.tenantId, tenantId))
      .orderBy(desc(flashOffers.isActive), desc(flashOffers.id))
      .limit(80),
    db
      .select({ id: branches.id, name: branches.name })
      .from(branches)
      .where(eq(branches.tenantId, tenantId)),
    db
      .select({ id: products.id, name: products.name, imageUrl: products.imageUrl })
      .from(products)
      .where(eq(products.tenantId, tenantId)),
  ]);

  const branchNameById = new Map(tenantBranches.map((b) => [b.id, b.name]));
  const productById = new Map(tenantProducts.map((p) => [p.id, p]));
  const now = new Date();

  return rows.map((row) => {
    const prod = row.productId ? productById.get(row.productId) : undefined;
    return serializeFlashOffer(row, {
      branchName: row.branchId ? branchNameById.get(row.branchId) ?? null : null,
      productName: prod?.name ?? null,
      productImageUrl: prod?.imageUrl ?? '',
      now,
    });
  });
}

export async function getAdminFlashOffersWorkspace(tenantId: number) {
  await assertTenantFeature(
    tenantId,
    'flashOffers',
    'Ofertas Flash en Vivo (Relámpago & Anti-Merma)',
  );

  const [flashOfferRows, tenantBranches, tenantProducts] = await Promise.all([
    db
      .select()
      .from(flashOffers)
      .where(eq(flashOffers.tenantId, tenantId))
      .orderBy(desc(flashOffers.isActive), desc(flashOffers.id))
      .limit(80),
    db
      .select()
      .from(branches)
      .where(and(eq(branches.tenantId, tenantId), eq(branches.isActive, true)))
      .orderBy(asc(branches.id)),
    db
      .select()
      .from(products)
      .where(eq(products.tenantId, tenantId))
      .orderBy(asc(products.name)),
  ]);

  const branchNameById = new Map(tenantBranches.map((b) => [b.id, b.name]));
  const productById = new Map(tenantProducts.map((p) => [p.id, p]));
  const now = new Date();

  return {
    flashOffers: flashOfferRows.map((row) => {
      const prod = row.productId ? productById.get(row.productId) : undefined;
      return serializeFlashOffer(row, {
        branchName: row.branchId ? branchNameById.get(row.branchId) ?? null : null,
        productName: prod?.name ?? null,
        productImageUrl: prod?.imageUrl ?? '',
        now,
      });
    }),
    branches: tenantBranches.map((b) => ({ id: b.id, name: b.name, isOpenNow: b.isOpenNow })),
    products: tenantProducts.map((p) => ({
      id: p.id,
      name: p.name,
      priceCents: p.priceCents,
      imageUrl: p.imageUrl,
      isAvailable: p.isAvailable,
    })),
  };
}

export async function createFlashOffer(
  actor: { uid: string; email: string; tenantId: number },
  input: {
    title: string;
    description?: string;
    branchId?: number | null;
    productId?: number | null;
    discountType?: FlashOfferDiscountType;
    discountPercent?: number;
    flashPricePesos?: number;
    totalUnits?: number | null;
    durationMinutes?: number;
    channel?: 'all' | 'dine_in' | 'delivery';
  },
): Promise<FlashOfferRecord> {
  await assertTenantFeature(
    actor.tenantId,
    'flashOffers',
    'Ofertas Flash en Vivo (Relámpago & Anti-Merma)',
  );

  const title = String(input.title || '').trim().slice(0, 90);
  if (title.length < 2) {
    throw new Error('Ingresá un título claro para la Oferta Flash (mín. 2 caracteres).');
  }
  const description = String(input.description || '').trim().slice(0, 220);

  let cleanBranchId: number | null = null;
  let branchName: string | null = null;
  if (input.branchId !== undefined && input.branchId !== null && Number(input.branchId) > 0) {
    const targetBranchId = Number(input.branchId);
    const [br] = await db
      .select({ id: branches.id, name: branches.name })
      .from(branches)
      .where(and(eq(branches.id, targetBranchId), eq(branches.tenantId, actor.tenantId)))
      .limit(1);
    if (!br) throw new Error('La sucursal seleccionada no pertenece a este restaurante.');
    cleanBranchId = br.id;
    branchName = br.name;
  }

  let cleanProductId: number | null = null;
  let productName: string | null = null;
  let productImageUrl = '';
  let originalPriceCents = 0;

  if (input.productId !== undefined && input.productId !== null && Number(input.productId) > 0) {
    const targetProductId = Number(input.productId);
    const [prod] = await db
      .select({
        id: products.id,
        name: products.name,
        priceCents: products.priceCents,
        imageUrl: products.imageUrl,
        isAvailable: products.isAvailable,
      })
      .from(products)
      .where(and(eq(products.id, targetProductId), eq(products.tenantId, actor.tenantId)))
      .limit(1);
    if (!prod) throw new Error('El plato seleccionado no pertenece a este restaurante.');
    if (!prod.isAvailable) {
      throw new Error(`El plato "${prod.name}" está pausado. Activá su disponibilidad antes de lanzarlo en Flash.`);
    }
    cleanProductId = prod.id;
    productName = prod.name;
    productImageUrl = prod.imageUrl || '';
    originalPriceCents = Math.max(0, prod.priceCents);
  }

  const discountType: FlashOfferDiscountType =
    input.discountType === 'fixed_price' || input.discountType === 'two_for_one'
      ? input.discountType
      : 'percent';

  let discountPercent = 25;
  let flashPriceCents = 0;

  if (discountType === 'percent') {
    const pct = Math.round(Number(input.discountPercent ?? 25));
    if (!Number.isFinite(pct) || pct < 5 || pct > 90) {
      throw new Error('El descuento porcentual debe estar entre 5% y 90%.');
    }
    discountPercent = pct;
    if (originalPriceCents > 0) {
      flashPriceCents = Math.max(
        0,
        originalPriceCents - Math.round((originalPriceCents * discountPercent) / 100),
      );
    }
  } else if (discountType === 'fixed_price') {
    const pesos = Number(input.flashPricePesos || 0);
    if (!Number.isFinite(pesos) || pesos <= 0) {
      throw new Error('Ingresá un precio/monto Flash válido mayor a $0.');
    }
    flashPriceCents = Math.round(pesos * 100);
    if (cleanProductId && originalPriceCents > 0) {
      if (flashPriceCents >= originalPriceCents) {
        throw new Error(
          `El Precio Flash ($${Math.round(flashPriceCents / 100)}) debe ser menor al precio regular del plato ($${Math.round(originalPriceCents / 100)}).`,
        );
      }
      discountPercent = Math.max(
        1,
        Math.min(99, Math.round(((originalPriceCents - flashPriceCents) / originalPriceCents) * 100)),
      );
    } else {
      discountPercent = 0;
    }
  } else {
    discountPercent = 50;
    flashPriceCents = originalPriceCents > 0 ? Math.floor(originalPriceCents / 2) : 0;
  }

  const durationMinutes = Math.max(15, Math.min(720, Math.round(Number(input.durationMinutes ?? 120))));
  const startsAt = new Date();
  const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);

  let totalUnits: number | null = null;
  if (
    input.totalUnits !== undefined &&
    input.totalUnits !== null &&
    String(input.totalUnits).trim() !== '' &&
    Number(input.totalUnits) > 0
  ) {
    const parsedUnits = Math.floor(Number(input.totalUnits));
    if (!Number.isFinite(parsedUnits) || parsedUnits < 1 || parsedUnits > 1000) {
      throw new Error('El cupo de unidades debe estar entre 1 y 1000.');
    }
    totalUnits = parsedUnits;
  }

  const channel: FlashOfferRecord['channel'] =
    input.channel === 'dine_in' || input.channel === 'delivery' ? input.channel : 'all';

  const [created] = await db
    .insert(flashOffers)
    .values({
      tenantId: actor.tenantId,
      branchId: cleanBranchId,
      productId: cleanProductId,
      title,
      description,
      discountType,
      discountPercent,
      originalPriceCents,
      flashPriceCents,
      totalUnits,
      claimedUnits: 0,
      channel,
      startsAt,
      endsAt,
      isActive: true,
      createdByEmail: actor.email,
    })
    .returning();

  const [tenantRow] = await db
    .select({ slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.id, actor.tenantId))
    .limit(1);
  await invalidateTenantMenuCache(actor.tenantId, tenantRow?.slug);

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'FLASH_OFFER_CREATED',
    entityType: 'FlashOffer',
    entityId: String(created.id),
    details: `Oferta Flash "${created.title}" (${formatFlashOfferBadgeLabel(created)}) lanzada por ${durationMinutes} min.`,
  });

  return serializeFlashOffer(created, {
    branchName,
    productName,
    productImageUrl,
    now: startsAt,
  });
}

export async function stopFlashOffer(
  actor: { uid: string; email: string; tenantId: number },
  offerId: number,
): Promise<FlashOfferRecord> {
  await assertTenantFeature(
    actor.tenantId,
    'flashOffers',
    'Ofertas Flash en Vivo (Relámpago & Anti-Merma)',
  );

  const [updated] = await db
    .update(flashOffers)
    .set({ isActive: false })
    .where(and(eq(flashOffers.id, offerId), eq(flashOffers.tenantId, actor.tenantId)))
    .returning();

  if (!updated) {
    throw new Error('Oferta Flash no encontrada.');
  }

  const [tenantRow] = await db
    .select({ slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.id, actor.tenantId))
    .limit(1);
  await invalidateTenantMenuCache(actor.tenantId, tenantRow?.slug);

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'FLASH_OFFER_STOPPED',
    entityType: 'FlashOffer',
    entityId: String(updated.id),
    details: `Oferta Flash "${updated.title}" detenida manualmente (${updated.claimedUnits}${updated.totalUnits ? `/${updated.totalUnits}` : ''} u. reclamadas).`,
  });

  return serializeFlashOffer(updated);
}

export async function deleteFlashOffer(
  actor: { uid: string; email: string; tenantId: number },
  offerId: number,
): Promise<{ ok: true }> {
  await assertTenantFeature(
    actor.tenantId,
    'flashOffers',
    'Ofertas Flash en Vivo (Relámpago & Anti-Merma)',
  );

  await db
    .delete(flashOffers)
    .where(and(eq(flashOffers.id, offerId), eq(flashOffers.tenantId, actor.tenantId)));

  const [tenantRow] = await db
    .select({ slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.id, actor.tenantId))
    .limit(1);
  await invalidateTenantMenuCache(actor.tenantId, tenantRow?.slug);

  return { ok: true };
}

export async function listActivePublicFlashOffersForTenant(
  tenantId: number,
  options?: {
    channel?: 'dine_in' | 'delivery' | 'all';
    branchId?: number | null;
    now?: Date;
  },
): Promise<FlashOfferRecord[]> {
  const now = options?.now ?? new Date();
  const rows = await db
    .select()
    .from(flashOffers)
    .where(
      and(
        eq(flashOffers.tenantId, tenantId),
        eq(flashOffers.isActive, true),
        gt(flashOffers.endsAt, now),
      ),
    )
    .orderBy(asc(flashOffers.endsAt), desc(flashOffers.id));

  const liveRows = rows.filter((row) =>
    isFlashOfferCurrentlyLive(row, {
      channel: options?.channel ?? 'all',
      branchId: options?.branchId,
      now,
    }),
  );
  if (liveRows.length === 0) return [];

  const productIds = Array.from(
    new Set(liveRows.map((r) => r.productId).filter((id): id is number => Boolean(id))),
  );
  const branchIds = Array.from(
    new Set(liveRows.map((r) => r.branchId).filter((id): id is number => Boolean(id))),
  );

  const [prodRows, branchRows] = await Promise.all([
    productIds.length > 0
      ? db
          .select({ id: products.id, name: products.name, imageUrl: products.imageUrl })
          .from(products)
          .where(and(eq(products.tenantId, tenantId), inArray(products.id, productIds)))
      : Promise.resolve([]),
    branchIds.length > 0
      ? db
          .select({ id: branches.id, name: branches.name })
          .from(branches)
          .where(and(eq(branches.tenantId, tenantId), inArray(branches.id, branchIds)))
      : Promise.resolve([]),
  ]);

  const prodMap = new Map(prodRows.map((p) => [p.id, p]));
  const branchMap = new Map(branchRows.map((b) => [b.id, b.name]));

  return liveRows.map((row) => {
    const prod = row.productId ? prodMap.get(row.productId) : undefined;
    return serializeFlashOffer(row, {
      branchName: row.branchId ? branchMap.get(row.branchId) ?? null : null,
      productName: prod?.name ?? null,
      productImageUrl: prod?.imageUrl ?? '',
      now,
    });
  });
}

export async function listActivePublicFlashOffersByTenantIds(
  tenantIds: number[],
  now = new Date(),
): Promise<Map<number, FlashOfferRecord[]>> {
  const result = new Map<number, FlashOfferRecord[]>();
  if (tenantIds.length === 0) return result;

  const rows = await db
    .select()
    .from(flashOffers)
    .where(
      and(
        inArray(flashOffers.tenantId, tenantIds),
        eq(flashOffers.isActive, true),
        gt(flashOffers.endsAt, now),
      ),
    )
    .orderBy(asc(flashOffers.endsAt), desc(flashOffers.id));

  const liveRows = rows.filter((row) => isFlashOfferCurrentlyLive(row, { now }));
  if (liveRows.length === 0) return result;

  const productIds = Array.from(
    new Set(liveRows.map((r) => r.productId).filter((id): id is number => Boolean(id))),
  );
  const branchIds = Array.from(
    new Set(liveRows.map((r) => r.branchId).filter((id): id is number => Boolean(id))),
  );

  const [prodRows, branchRows] = await Promise.all([
    productIds.length > 0
      ? db
          .select({ id: products.id, name: products.name, imageUrl: products.imageUrl })
          .from(products)
          .where(inArray(products.id, productIds))
      : Promise.resolve([]),
    branchIds.length > 0
      ? db
          .select({ id: branches.id, name: branches.name })
          .from(branches)
          .where(inArray(branches.id, branchIds))
      : Promise.resolve([]),
  ]);

  const prodMap = new Map(prodRows.map((p) => [p.id, p]));
  const branchMap = new Map(branchRows.map((b) => [b.id, b.name]));

  for (const row of liveRows) {
    const prod = row.productId ? prodMap.get(row.productId) : undefined;
    const serialized = serializeFlashOffer(row, {
      branchName: row.branchId ? branchMap.get(row.branchId) ?? null : null,
      productName: prod?.name ?? null,
      productImageUrl: prod?.imageUrl ?? '',
      now,
    });
    const list = result.get(row.tenantId) || [];
    list.push(serialized);
    result.set(row.tenantId, list);
  }

  return result;
}

export async function applyAndClaimFlashOffersForOrder(params: {
  tenantId: number;
  branchId?: number | null;
  channel: 'dine_in' | 'delivery';
  items: FlashCartItemInput[];
  now?: Date;
}): Promise<{
  discountCents: number;
  summaryLabel: string;
  claimedOfferIds: number[];
}> {
  const now = params.now ?? new Date();
  const activeRows = await db
    .select()
    .from(flashOffers)
    .where(
      and(
        eq(flashOffers.tenantId, params.tenantId),
        eq(flashOffers.isActive, true),
        gt(flashOffers.endsAt, now),
      ),
    )
    .orderBy(asc(flashOffers.endsAt), desc(flashOffers.id));

  if (activeRows.length === 0) {
    return { discountCents: 0, summaryLabel: '', claimedOfferIds: [] };
  }

  const evaluation = evaluateCartFlashOffers({
    activeFlashOffers: activeRows,
    items: params.items,
    channel: params.channel,
    branchId: params.branchId,
    now,
  });

  if (evaluation.appliedOffers.length === 0 || evaluation.totalFlashDiscountCents <= 0) {
    return { discountCents: 0, summaryLabel: '', claimedOfferIds: [] };
  }

  let confirmedDiscountCents = 0;
  const claimedTitles: string[] = [];
  const claimedOfferIds: number[] = [];

  for (const applied of evaluation.appliedOffers) {
    const [updated] = await db
      .update(flashOffers)
      .set({
        claimedUnits: sql`${flashOffers.claimedUnits} + ${applied.unitsClaimed}`,
      })
      .where(
        and(
          eq(flashOffers.id, applied.offerId),
          eq(flashOffers.tenantId, params.tenantId),
          eq(flashOffers.isActive, true),
          gt(flashOffers.endsAt, now),
          or(
            isNull(flashOffers.totalUnits),
            lte(
              sql`${flashOffers.claimedUnits} + ${applied.unitsClaimed}`,
              flashOffers.totalUnits,
            ),
          ),
        ),
      )
      .returning({ id: flashOffers.id, title: flashOffers.title });

    if (updated) {
      confirmedDiscountCents += applied.discountCents;
      claimedTitles.push(updated.title);
      claimedOfferIds.push(updated.id);
    }
  }

  if (claimedOfferIds.length > 0) {
    const [tenantRow] = await db
      .select({ slug: tenants.slug })
      .from(tenants)
      .where(eq(tenants.id, params.tenantId))
      .limit(1);
    await invalidateTenantMenuCache(params.tenantId, tenantRow?.slug);
  }

  const summaryLabel =
    claimedTitles.length > 0 ? `FLASH: ${claimedTitles.join(' + ')}`.slice(0, 60) : '';

  return {
    discountCents: confirmedDiscountCents,
    summaryLabel,
    claimedOfferIds,
  };
}
