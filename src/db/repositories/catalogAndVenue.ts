import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { decryptSecret, encryptSecret } from '../../../server/cryptoSecrets.ts';
import {
  CACHE_KEYS,
  cacheGetJson,
  cacheSetJson,
  invalidateTenantEntitlementsCache,
  invalidateTenantMenuCache,
  invalidateTenantRagCache,
} from '../../../server/redisCache.ts';
import { db } from '../index.ts';
import {
  auditLogs,
  branches,
  categories,
  diningRooms,
  guestFeedbacks,
  memberships,
  orders,
  products,
  promotions,
  qrPaymentIntents,
  qrSessions,
  ragKnowledgeChunks,
  reservations,
  tableRequests,
  tables,
  tenants,
  users,
  DEFAULT_PRINTER_CONFIG_JSON,
  type ComboGroupJson,
  type ModifierGroupJson,
  type PrinterConfigJson,
  type ProductStation,
  type ProductVariantJson,
} from '../schema.ts';
import type { ImportedMenuCategoryDraft, PrinterConfig } from '../../types.ts';
import {
  assertTenantFeature,
  assertTenantResourceLimit,
  getTenantEntitlements,
} from './plansAndEntitlements.ts';
import {
  PlanRestrictionError,
  serializeSafeMembership,
  serializeSafeTenant,
  validatePrinterTcpHost,
  validateSafeHttpsUrl,
  writeAudit,
} from './shared.ts';
import { evaluateMarginShieldForTenant } from './sibericaBrain.ts';

export async function getTenantWorkspace(tenantId: number) {
  try {
    const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    if (!tenant) throw new Error('Restaurante no encontrado.');
    if (tenant.status !== 'active') throw new Error('Este restaurante se encuentra suspendido.');

    const [
      tenantBranches,
      tenantRooms,
      tenantTables,
      tenantCategories,
      tenantProducts,
      tenantOrders,
      tenantMemberships,
      tenantLogs,
      pendingRequests,
      openQrSessions,
      tenantReservations,
      tenantFeedbacks,
      tenantQrIntents,
      tenantPromotions,
    ] = await Promise.all([
      db.select().from(branches).where(eq(branches.tenantId, tenantId)),
      db.select().from(diningRooms).where(eq(diningRooms.tenantId, tenantId)),
      db.select().from(tables).where(eq(tables.tenantId, tenantId)).orderBy(asc(tables.code)),
      db
        .select()
        .from(categories)
        .where(eq(categories.tenantId, tenantId))
        .orderBy(asc(categories.sortOrder)),
      db.select().from(products).where(eq(products.tenantId, tenantId)).orderBy(asc(products.id)),
      db.select().from(orders).where(eq(orders.tenantId, tenantId)).orderBy(desc(orders.id)),
      db.select().from(memberships).where(eq(memberships.tenantId, tenantId)),
      db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.tenantId, tenantId))
        .orderBy(desc(auditLogs.id))
        .limit(80),
      db
        .select()
        .from(tableRequests)
        .where(and(eq(tableRequests.tenantId, tenantId), eq(tableRequests.status, 'pending')))
        .orderBy(desc(tableRequests.id)),
      db
        .select({ id: qrSessions.id, tableId: qrSessions.tableId })
        .from(qrSessions)
        .where(and(eq(qrSessions.tenantId, tenantId), eq(qrSessions.isClosed, false))),
      db
        .select()
        .from(reservations)
        .where(eq(reservations.tenantId, tenantId))
        .orderBy(asc(reservations.reservedFor), desc(reservations.id)),
      db
        .select()
        .from(guestFeedbacks)
        .where(eq(guestFeedbacks.tenantId, tenantId))
        .orderBy(desc(guestFeedbacks.id))
        .limit(50),
      db
        .select()
        .from(qrPaymentIntents)
        .where(eq(qrPaymentIntents.tenantId, tenantId))
        .orderBy(desc(qrPaymentIntents.id))
        .limit(30),
      db
        .select()
        .from(promotions)
        .where(and(eq(promotions.tenantId, tenantId), eq(promotions.isActive, true)))
        .orderBy(desc(promotions.id)),
    ]);

    const memberEmails = Array.from(new Set(tenantMemberships.map((m) => m.email)));
    const userDisplayRows =
      memberEmails.length > 0
        ? await db
            .select({ email: users.email, displayName: users.displayName })
            .from(users)
            .where(inArray(users.email, memberEmails))
        : [];
    const displayNameMap = new Map(userDisplayRows.map((u) => [u.email, u.displayName]));

    const entitlements = await getTenantEntitlements(tenantId);

    return {
      tenant: serializeSafeTenant(tenant),
      branches: tenantBranches,
      diningRooms: tenantRooms,
      tables: tenantTables,
      categories: tenantCategories,
      products: tenantProducts,
      orders: tenantOrders,
      staff: tenantMemberships.map((m) =>
        serializeSafeMembership(m, displayNameMap.get(m.email)),
      ),
      auditLogs: tenantLogs,
      tableRequests: pendingRequests,
      openQrSessionIds: openQrSessions.map((s) => s.id),
      reservations: tenantReservations,
      guestFeedbacks: tenantFeedbacks,
      qrPaymentIntents: tenantQrIntents,
      promotions: tenantPromotions,
      entitlements,
    };
  } catch (error) {
    console.error('Database error loading tenant workspace:', error);
    throw new Error('No se pudo cargar la información del restaurante.', { cause: error });
  }
}

export async function getTenantMenuContext(tenantId: number) {
  try {
    const cacheKey = CACHE_KEYS.tenantMenuContext(tenantId);
    const cached = await cacheGetJson<{
      tenant: typeof tenants.$inferSelect;
      categories: Array<typeof categories.$inferSelect>;
      products: Array<typeof products.$inferSelect>;
    }>(cacheKey);
    if (cached) {
      return cached;
    }

    const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    if (!tenant || tenant.status !== 'active') return null;

    const [tenantCategories, availableProducts] = await Promise.all([
      db
        .select()
        .from(categories)
        .where(eq(categories.tenantId, tenantId))
        .orderBy(asc(categories.sortOrder)),
      db
        .select()
        .from(products)
        .where(and(eq(products.tenantId, tenantId), eq(products.isAvailable, true))),
    ]);

    const payload = {
      tenant,
      categories: tenantCategories,
      products: availableProducts,
    };
    await cacheSetJson(cacheKey, payload, 45);
    return payload;
  } catch (error) {
    console.error('Database error reading tenant menu context:', error);
    throw new Error('No se pudo consultar la carta del restaurante.', { cause: error });
  }
}

function sanitizeProductImageUrl(raw: string | undefined): string {
  const rawImg = (raw || '').trim();
  if (!rawImg) return '';
  if (rawImg.startsWith('/') && !rawImg.startsWith('//')) {
    return rawImg.slice(0, 400);
  }
  let parsedImg: URL;
  try {
    parsedImg = new URL(rawImg);
  } catch {
    throw new Error('La URL de imagen debe comenzar con https:// o ser una ruta interna.');
  }
  if (parsedImg.protocol !== 'https:') {
    throw new Error('Por seguridad, las imágenes externas solo aceptan protocolo https://.');
  }
  return parsedImg.toString().slice(0, 400);
}

function sanitizeStation(raw: unknown): ProductStation {
  return raw === 'bar' ? 'bar' : 'kitchen';
}

function sanitizeVariantsAndModifiers(
  rawVariants?: unknown[],
  rawGroups?: unknown[],
): { variantsJson: ProductVariantJson[]; modifierGroupsJson: ModifierGroupJson[] } {
  const variantsJson: ProductVariantJson[] = [];
  if (Array.isArray(rawVariants)) {
    for (const v of rawVariants.slice(0, 20)) {
      if (!v || typeof v !== 'object') continue;
      const rec = v as Record<string, unknown>;
      const name = String(rec.name || '').trim().slice(0, 80);
      if (!name) continue;
      const deltaCentsRaw =
        rec.priceDeltaCents !== undefined
          ? Number(rec.priceDeltaCents)
          : Math.round(Number(rec.priceDeltaPesos || 0) * 100);
      const priceDeltaCents = Number.isFinite(deltaCentsRaw)
        ? Math.max(-10_000_000, Math.min(10_000_000, Math.round(deltaCentsRaw)))
        : 0;
      const id = String(rec.id || '').trim().slice(0, 40) || `var-${crypto.randomUUID().slice(0, 6)}`;
      variantsJson.push({ id, name, priceDeltaCents });
    }
  }

  const modifierGroupsJson: ModifierGroupJson[] = [];
  if (Array.isArray(rawGroups)) {
    for (const g of rawGroups.slice(0, 12)) {
      if (!g || typeof g !== 'object') continue;
      const grecord = g as Record<string, unknown>;
      const gname = String(grecord.name || '').trim().slice(0, 80);
      if (!gname) continue;
      const rawOpts = Array.isArray(grecord.options) ? grecord.options : [];
      const options = [];
      for (const o of rawOpts.slice(0, 20)) {
        if (!o || typeof o !== 'object') continue;
        const orec = o as Record<string, unknown>;
        const oname = String(orec.name || '').trim().slice(0, 80);
        if (!oname) continue;
        const oDeltaCentsRaw =
          orec.priceDeltaCents !== undefined
            ? Number(orec.priceDeltaCents)
            : Math.round(Number(orec.priceDeltaPesos || 0) * 100);
        const oDelta = Number.isFinite(oDeltaCentsRaw)
          ? Math.max(-10_000_000, Math.min(10_000_000, Math.round(oDeltaCentsRaw)))
          : 0;
        const oid =
          String(orec.id || '').trim().slice(0, 40) || `opt-${crypto.randomUUID().slice(0, 6)}`;
        options.push({ id: oid, name: oname, priceDeltaCents: oDelta });
      }
      if (options.length === 0) continue;
      const gid =
        String(grecord.id || '').trim().slice(0, 40) || `grp-${crypto.randomUUID().slice(0, 6)}`;
      modifierGroupsJson.push({
        id: gid,
        name: gname,
        required: Boolean(grecord.required),
        options,
      });
    }
  }

  return { variantsJson, modifierGroupsJson };
}

export async function createCategory(
  actor: { uid: string; email: string; tenantId: number },
  name: string,
) {
  const cleanName = name.trim();
  if (cleanName.length < 2) throw new Error('Ingresá un nombre de categoría válido.');

  try {
    const existing = await db
      .select()
      .from(categories)
      .where(eq(categories.tenantId, actor.tenantId));

    const [cat] = await db
      .insert(categories)
      .values({
        tenantId: actor.tenantId,
        name: cleanName,
        sortOrder: existing.length + 1,
      })
      .returning();

    await writeAudit({
      tenantId: actor.tenantId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: 'restaurant_admin',
      action: 'CATEGORY_CREATED',
      entityType: 'Category',
      entityId: String(cat.id),
      details: `Categoría "${cat.name}" agregada a la carta.`,
    });

    await invalidateTenantMenuCache(actor.tenantId);
    await invalidateTenantRagCache(actor.tenantId);

    return cat;
  } catch (error) {
    console.error('Database error creating category:', error);
    throw new Error('No se pudo crear la categoría.', { cause: error });
  }
}

export async function updateCategory(
  actor: { uid: string; email: string; tenantId: number },
  categoryId: number,
  name: string,
) {
  const cleanName = name.trim();
  if (cleanName.length < 2) throw new Error('Ingresá un nombre de categoría válido.');

  const [updated] = await db
    .update(categories)
    .set({ name: cleanName })
    .where(and(eq(categories.id, categoryId), eq(categories.tenantId, actor.tenantId)))
    .returning();

  if (!updated) throw new Error('Categoría no encontrada en este restaurante.');

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'CATEGORY_UPDATED',
    entityType: 'Category',
    entityId: String(updated.id),
    details: `Categoría #${updated.id} renombrada a "${updated.name}".`,
  });

  await invalidateTenantMenuCache(actor.tenantId);
  await invalidateTenantRagCache(actor.tenantId);

  return updated;
}

export async function deleteCategory(
  actor: { uid: string; email: string; tenantId: number },
  categoryId: number,
) {
  const [cat] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.tenantId, actor.tenantId)))
    .limit(1);
  if (!cat) throw new Error('Categoría no encontrada.');

  const linkedProducts = await db
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.tenantId, actor.tenantId), eq(products.categoryId, categoryId)))
    .limit(1);
  if (linkedProducts.length > 0) {
    throw new Error(
      `No podés eliminar "${cat.name}" porque tiene platos asociados. Eliminá o cambiá de categoría esos platos primero.`,
    );
  }

  await db
    .delete(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.tenantId, actor.tenantId)));

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'CATEGORY_DELETED',
    entityType: 'Category',
    entityId: String(cat.id),
    details: `Categoría "${cat.name}" eliminada.`,
  });

  await invalidateTenantMenuCache(actor.tenantId);
  await invalidateTenantRagCache(actor.tenantId);

  return { id: cat.id };
}

async function sanitizeComboGroups(
  tenantId: number,
  rawGroups?: unknown[],
  excludeProductId?: number,
): Promise<ComboGroupJson[]> {
  if (!Array.isArray(rawGroups) || rawGroups.length === 0) return [];
  const tenantProducts = await db
    .select({ id: products.id, name: products.name })
    .from(products)
    .where(eq(products.tenantId, tenantId));
  const prodMap = new Map(tenantProducts.map((p) => [p.id, p.name]));

  const sanitized: ComboGroupJson[] = [];
  for (const g of rawGroups.slice(0, 10)) {
    if (!g || typeof g !== 'object') continue;
    const grec = g as Record<string, unknown>;
    const name = String(grec.name || '').trim().slice(0, 80);
    if (!name) continue;
    const rawOpts = Array.isArray(grec.options) ? grec.options : [];
    const options = [];
    for (const o of rawOpts.slice(0, 25)) {
      if (!o || typeof o !== 'object') continue;
      const orec = o as Record<string, unknown>;
      const productId = Number(orec.productId);
      if (!Number.isInteger(productId) || productId <= 0 || productId === excludeProductId) continue;
      const authName = prodMap.get(productId);
      if (!authName) continue;
      const extraRaw =
        orec.extraPriceCents !== undefined
          ? Number(orec.extraPriceCents)
          : Math.round(Number(orec.extraPricePesos || 0) * 100);
      const extraPriceCents = Number.isFinite(extraRaw)
        ? Math.max(0, Math.min(10_000_000, Math.round(extraRaw)))
        : 0;
      const oid =
        String(orec.id || '').trim().slice(0, 40) || `copt-${crypto.randomUUID().slice(0, 6)}`;
      options.push({
        id: oid,
        productId,
        productName: authName,
        extraPriceCents,
      });
    }
    if (options.length === 0) continue;
    const minSelect = Math.max(0, Math.min(options.length, Math.round(Number(grec.minSelect ?? (grec.required ? 1 : 0)))));
    const maxSelect = Math.max(
      Math.max(1, minSelect),
      Math.min(options.length, Math.round(Number(grec.maxSelect ?? 1))),
    );
    const gid =
      String(grec.id || '').trim().slice(0, 40) || `cgrp-${crypto.randomUUID().slice(0, 6)}`;
    sanitized.push({
      id: gid,
      name,
      required: Boolean(grec.required ?? minSelect > 0),
      minSelect,
      maxSelect,
      options,
    });
  }
  return sanitized;
}

export async function createProduct(
  actor: { uid: string; email: string; tenantId: number },
  input: {
    categoryId: number;
    name: string;
    description: string;
    pricePesos: number;
    costPesos?: number;
    ingredients: string[];
    allergens: string[];
    prepMinutes: number;
    imageUrl?: string;
    isCombo?: boolean;
    comboGroupsJson?: unknown[];
    station?: ProductStation;
    variantsJson?: unknown[];
    modifierGroupsJson?: unknown[];
  },
) {
  const cleanName = input.name.trim();
  if (cleanName.length < 2) throw new Error('Nombre del plato inválido.');
  const priceCents = Math.round(Number(input.pricePesos) * 100);
  if (!Number.isFinite(priceCents) || priceCents <= 0) {
    throw new Error('El precio debe ser mayor a 0.');
  }
  const costCents =
    input.costPesos !== undefined && Number.isFinite(Number(input.costPesos))
      ? Math.max(0, Math.round(Number(input.costPesos) * 100))
      : 0;

  const existingProducts = await db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.tenantId, actor.tenantId));
  await assertTenantResourceLimit(
    actor.tenantId,
    'maxProducts',
    existingProducts.length,
    'platos en la carta',
  );

  const safeImageUrl = sanitizeProductImageUrl(input.imageUrl);
  const { variantsJson, modifierGroupsJson } = sanitizeVariantsAndModifiers(
    input.variantsJson,
    input.modifierGroupsJson,
  );
  if (variantsJson.length > 0 || modifierGroupsJson.length > 0) {
    await assertTenantFeature(
      actor.tenantId,
      'variantsAndModifiers',
      'Variantes y Modificadores de platos',
    );
  }
  if (input.isCombo) {
    await assertTenantFeature(
      actor.tenantId,
      'combosBuilder',
      'Combos Armables',
    );
  }
  const comboGroupsJson = input.isCombo
    ? await sanitizeComboGroups(actor.tenantId, input.comboGroupsJson)
    : [];
  const isCombo = Boolean(input.isCombo && comboGroupsJson.length > 0);
  const station = sanitizeStation(input.station);

  try {
    const [cat] = await db
      .select()
      .from(categories)
      .where(and(eq(categories.id, input.categoryId), eq(categories.tenantId, actor.tenantId)))
      .limit(1);
    if (!cat) throw new Error('La categoría no pertenece a este restaurante.');

    const [product] = await db
      .insert(products)
      .values({
        tenantId: actor.tenantId,
        categoryId: cat.id,
        name: cleanName,
        description: input.description.trim(),
        priceCents,
        costCents,
        imageUrl: safeImageUrl,
        barcode: '',
        isCombo,
        comboGroupsJson,
        isAvailable: true,
        ingredientsJson: input.ingredients.filter(Boolean),
        allergensJson: input.allergens.filter(Boolean),
        variantsJson,
        modifierGroupsJson,
        station,
        prepMinutes: Math.max(2, Math.min(120, Math.round(Number(input.prepMinutes) || 15))),
      })
      .returning();

    await writeAudit({
      tenantId: actor.tenantId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: 'restaurant_admin',
      action: 'PRODUCT_CREATED',
      entityType: 'Product',
      entityId: String(product.id),
      details: `Plato "${product.name}" creado ($${Math.round(product.priceCents / 100)}, sector ${station}${isCombo ? ', Combo' : ''}).`,
    });

    await invalidateTenantMenuCache(actor.tenantId);
    await invalidateTenantRagCache(actor.tenantId);
    await evaluateMarginShieldForTenant(actor.tenantId);

    return product;
  } catch (error) {
    console.error('Database error creating product:', error);
    throw new Error(
      error instanceof Error ? error.message : 'No se pudo crear el producto.',
      { cause: error },
    );
  }
}

export async function updateProduct(
  actor: { uid: string; email: string; tenantId: number },
  productId: number,
  input: {
    categoryId: number;
    name: string;
    description: string;
    pricePesos: number;
    costPesos?: number;
    ingredients: string[];
    allergens: string[];
    prepMinutes: number;
    imageUrl?: string;
    isCombo?: boolean;
    comboGroupsJson?: unknown[];
    station?: ProductStation;
    variantsJson?: unknown[];
    modifierGroupsJson?: unknown[];
  },
) {
  const cleanName = input.name.trim();
  if (cleanName.length < 2) throw new Error('Nombre del plato inválido.');
  const priceCents = Math.round(Number(input.pricePesos) * 100);
  if (!Number.isFinite(priceCents) || priceCents <= 0) {
    throw new Error('El precio debe ser mayor a 0.');
  }

  const [existing] = await db
    .select()
    .from(products)
    .where(and(eq(products.id, productId), eq(products.tenantId, actor.tenantId)))
    .limit(1);
  if (!existing) throw new Error('Plato no encontrado en este restaurante.');

  const [cat] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.id, input.categoryId), eq(categories.tenantId, actor.tenantId)))
    .limit(1);
  if (!cat) throw new Error('La categoría seleccionada no pertenece a este restaurante.');

  const safeImageUrl = sanitizeProductImageUrl(input.imageUrl);
  const { variantsJson, modifierGroupsJson } = sanitizeVariantsAndModifiers(
    input.variantsJson,
    input.modifierGroupsJson,
  );
  if (variantsJson.length > 0 || modifierGroupsJson.length > 0) {
    await assertTenantFeature(
      actor.tenantId,
      'variantsAndModifiers',
      'Variantes y Modificadores de platos',
    );
  }
  if (input.isCombo === true) {
    await assertTenantFeature(
      actor.tenantId,
      'combosBuilder',
      'Combos Armables',
    );
  }
  const comboGroupsJson =
    input.isCombo !== undefined
      ? input.isCombo
        ? await sanitizeComboGroups(actor.tenantId, input.comboGroupsJson, productId)
        : []
      : existing.comboGroupsJson;
  const isCombo =
    input.isCombo !== undefined
      ? Boolean(input.isCombo && comboGroupsJson.length > 0)
      : existing.isCombo;
  const station = sanitizeStation(input.station);

  const nextCostCents =
    input.costPesos !== undefined && Number.isFinite(Number(input.costPesos))
      ? Math.max(0, Math.round(Number(input.costPesos) * 100))
      : existing.costCents;

  const [updated] = await db
    .update(products)
    .set({
      categoryId: cat.id,
      name: cleanName,
      description: input.description.trim(),
      priceCents,
      costCents: nextCostCents,
      imageUrl: safeImageUrl,
      isCombo,
      comboGroupsJson,
      ingredientsJson: input.ingredients.filter(Boolean),
      allergensJson: input.allergens.filter(Boolean),
      variantsJson,
      modifierGroupsJson,
      station,
      prepMinutes: Math.max(2, Math.min(120, Math.round(Number(input.prepMinutes) || 15))),
    })
    .where(and(eq(products.id, productId), eq(products.tenantId, actor.tenantId)))
    .returning();

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'PRODUCT_UPDATED',
    entityType: 'Product',
    entityId: String(updated.id),
    details: `Plato "${updated.name}" actualizado ($${Math.round(updated.priceCents / 100)}, ${variantsJson.length} var., ${modifierGroupsJson.length} modif.).`,
  });

  await invalidateTenantMenuCache(actor.tenantId);
  await invalidateTenantRagCache(actor.tenantId);
  await evaluateMarginShieldForTenant(actor.tenantId);

  return updated;
}

export async function deleteProduct(
  actor: { uid: string; email: string; tenantId: number },
  productId: number,
) {
  const [deleted] = await db
    .delete(products)
    .where(and(eq(products.id, productId), eq(products.tenantId, actor.tenantId)))
    .returning();

  if (!deleted) throw new Error('Plato no encontrado en este restaurante.');

  await db
    .delete(ragKnowledgeChunks)
    .where(
      and(
        eq(ragKnowledgeChunks.tenantId, actor.tenantId),
        eq(ragKnowledgeChunks.entityType, 'product'),
        eq(ragKnowledgeChunks.entityId, String(productId)),
      ),
    );

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'PRODUCT_DELETED',
    entityType: 'Product',
    entityId: String(deleted.id),
    details: `Plato "${deleted.name}" eliminado de la carta.`,
  });

  await invalidateTenantMenuCache(actor.tenantId);
  await invalidateTenantRagCache(actor.tenantId);

  return { id: deleted.id };
}

export async function toggleProductAvailability(
  actor: { uid: string; email: string; tenantId: number },
  productId: number,
  isAvailable: boolean,
) {
  try {
    const [updated] = await db
      .update(products)
      .set({ isAvailable })
      .where(and(eq(products.id, productId), eq(products.tenantId, actor.tenantId)))
      .returning();
    if (!updated) throw new Error('Producto no encontrado en este restaurante.');

    await writeAudit({
      tenantId: actor.tenantId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: 'restaurant_admin',
      action: 'PRODUCT_AVAILABILITY_UPDATED',
      entityType: 'Product',
      entityId: String(updated.id),
      details: `${updated.name}: ${updated.isAvailable ? 'Disponible' : 'Pausado'}.`,
    });

    await invalidateTenantMenuCache(actor.tenantId);
    await invalidateTenantRagCache(actor.tenantId);

    return updated;
  } catch (error) {
    console.error('Database error toggling availability:', error);
    throw new Error('No se pudo actualizar la disponibilidad.', { cause: error });
  }
}

export async function createBranch(
  actor: { uid: string; email: string; tenantId: number },
  input: { name: string; address?: string; phone?: string },
) {
  await assertTenantFeature(actor.tenantId, 'multiBranch', 'Multi-Sucursal');
  const existingBranches = await db
    .select({ id: branches.id })
    .from(branches)
    .where(eq(branches.tenantId, actor.tenantId));
  await assertTenantResourceLimit(
    actor.tenantId,
    'maxBranches',
    existingBranches.length,
    'sucursales',
  );

  const cleanName = input.name.trim();
  if (cleanName.length < 2) throw new Error('Ingresá un nombre de sucursal válido.');

  const [branch] = await db
    .insert(branches)
    .values({
      tenantId: actor.tenantId,
      name: cleanName.slice(0, 80),
      address: (input.address || '').trim().slice(0, 160),
      phone: (input.phone || '').trim().slice(0, 40),
      isActive: true,
    })
    .returning();

  await db.insert(diningRooms).values({
    tenantId: actor.tenantId,
    branchId: branch.id,
    name: `Salón ${branch.name}`.slice(0, 60),
  });

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'BRANCH_CREATED',
    entityType: 'Branch',
    entityId: String(branch.id),
    details: `Sucursal "${branch.name}" creada con salón inicial.`,
  });

  return branch;
}

export async function updateBranch(
  actor: { uid: string; email: string; tenantId: number },
  branchId: number,
  input: {
    name?: string;
    address?: string;
    phone?: string;
    isActive?: boolean;
    isOpenNow?: boolean;
    latitude?: number | null;
    longitude?: number | null;
    cuisineTag?: string;
    discoveryBio?: string;
    coverImageUrl?: string;
    flashHappyHourEnabled?: boolean;
    flashOccupancyThresholdPct?: number;
    flashOfferLabel?: string;
    flashDurationHours?: number;
  },
) {
  const [existing] = await db
    .select()
    .from(branches)
    .where(and(eq(branches.id, branchId), eq(branches.tenantId, actor.tenantId)))
    .limit(1);
  if (!existing) throw new Error('Sucursal no encontrada.');

  const touchesDiscovery =
    input.isOpenNow !== undefined ||
    input.latitude !== undefined ||
    input.longitude !== undefined ||
    input.cuisineTag !== undefined ||
    input.discoveryBio !== undefined ||
    input.coverImageUrl !== undefined;

  if (touchesDiscovery) {
    await assertTenantFeature(
      actor.tenantId,
      'discoveryFeed',
      'App "SIBERICA Go" (Geolocalización y Red Social)',
    );
  }

  const wantsFlashActive =
    input.flashHappyHourEnabled === true ||
    (input.flashHappyHourEnabled !== false &&
      (input.flashOccupancyThresholdPct !== undefined ||
        input.flashOfferLabel !== undefined ||
        input.flashDurationHours !== undefined));

  if (wantsFlashActive) {
    const ent = await assertTenantFeature(
      actor.tenantId,
      'qrMenu',
      'Flash Happy Hour Automático por Baja Ocupación (Pro / Enterprise)',
    );
    if (!ent.plan.featuresJson.flashOffers && !ent.plan.featuresJson.promotionsAndCoupons) {
      await assertTenantFeature(
        actor.tenantId,
        'flashOffers',
        'Flash Happy Hour Automático por Baja Ocupación (Pro / Enterprise)',
      );
    }
  }

  const nextName = input.name !== undefined ? input.name.trim().slice(0, 80) : existing.name;
  if (nextName.length < 2) throw new Error('El nombre de la sucursal es demasiado corto.');

  const nextIsActive =
    typeof input.isActive === 'boolean' ? input.isActive : existing.isActive;

  let nextLat = existing.latitude;
  if (input.latitude !== undefined) {
    if (input.latitude === null) {
      nextLat = null;
    } else {
      const parsed = Number(input.latitude);
      if (!Number.isFinite(parsed) || parsed < -90 || parsed > 90) {
        throw new Error('La latitud debe ser un valor numérico válido entre -90 y 90.');
      }
      nextLat = Math.round(parsed * 1_000_000) / 1_000_000;
    }
  }

  let nextLng = existing.longitude;
  if (input.longitude !== undefined) {
    if (input.longitude === null) {
      nextLng = null;
    } else {
      const parsed = Number(input.longitude);
      if (!Number.isFinite(parsed) || parsed < -180 || parsed > 180) {
        throw new Error('La longitud debe ser un valor numérico válido entre -180 y 180.');
      }
      nextLng = Math.round(parsed * 1_000_000) / 1_000_000;
    }
  }

  const nextIsOpenNow =
    typeof input.isOpenNow === 'boolean'
      ? nextIsActive
        ? input.isOpenNow
        : false
      : nextIsActive
        ? existing.isOpenNow
        : false;

  const nextCuisineTag =
    input.cuisineTag !== undefined
      ? input.cuisineTag.trim().slice(0, 40) || 'Restaurante'
      : existing.cuisineTag;

  const nextDiscoveryBio =
    input.discoveryBio !== undefined
      ? input.discoveryBio.trim().slice(0, 240)
      : existing.discoveryBio;

  const nextCoverImageUrl =
    input.coverImageUrl !== undefined
      ? sanitizeProductImageUrl(input.coverImageUrl)
      : existing.coverImageUrl;

  const nextFlashEnabled =
    typeof input.flashHappyHourEnabled === 'boolean'
      ? input.flashHappyHourEnabled
      : existing.flashHappyHourEnabled;

  const nextFlashThreshold =
    input.flashOccupancyThresholdPct !== undefined
      ? Math.max(
          10,
          Math.min(
            90,
            Math.round(Number(input.flashOccupancyThresholdPct) || existing.flashOccupancyThresholdPct || 40),
          ),
        )
      : existing.flashOccupancyThresholdPct;

  const nextFlashOfferLabel =
    input.flashOfferLabel !== undefined
      ? String(input.flashOfferLabel).trim().slice(0, 90) || '2x1 en pintas'
      : existing.flashOfferLabel;

  const nextFlashDurationHours =
    input.flashDurationHours !== undefined
      ? Math.max(
          1,
          Math.min(8, Math.round(Number(input.flashDurationHours) || existing.flashDurationHours || 2)),
        )
      : existing.flashDurationHours;

  const [updated] = await db
    .update(branches)
    .set({
      name: nextName,
      address: input.address !== undefined ? input.address.trim().slice(0, 160) : existing.address,
      phone: input.phone !== undefined ? input.phone.trim().slice(0, 40) : existing.phone,
      isActive: nextIsActive,
      isOpenNow: nextIsOpenNow,
      latitude: nextLat,
      longitude: nextLng,
      cuisineTag: nextCuisineTag,
      discoveryBio: nextDiscoveryBio,
      coverImageUrl: nextCoverImageUrl,
      flashHappyHourEnabled: nextFlashEnabled,
      flashOccupancyThresholdPct: nextFlashThreshold,
      flashOfferLabel: nextFlashOfferLabel,
      flashDurationHours: nextFlashDurationHours,
    })
    .where(and(eq(branches.id, branchId), eq(branches.tenantId, actor.tenantId)))
    .returning();

  const discoverySuffix =
    typeof input.isOpenNow === 'boolean' && input.isOpenNow !== existing.isOpenNow
      ? ` Estado SIBERICA Go: ${updated.isOpenNow ? 'ABIERTO' : 'CERRADO'}.`
      : '';
  const flashSuffix = updated.flashHappyHourEnabled
    ? ` · Flash Happy Hour automático (${updated.flashOfferLabel}, umbral <= ${updated.flashOccupancyThresholdPct}%).`
    : '';

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'BRANCH_UPDATED',
    entityType: 'Branch',
    entityId: String(updated.id),
    details: `Sucursal "${updated.name}" actualizada.${discoverySuffix}${flashSuffix}`,
  });

  return updated;
}

export async function assertBranchBelongsToTenant(tenantId: number, branchId: number) {
  const [existing] = await db
    .select({ id: branches.id })
    .from(branches)
    .where(and(eq(branches.id, branchId), eq(branches.tenantId, tenantId)))
    .limit(1);
  if (!existing) throw new Error('Sucursal no encontrada.');
  return existing;
}

export async function createDiningRoom(
  actor: { uid: string; email: string; tenantId: number },
  branchId: number,
  name: string,
) {
  const cleanName = name.trim();
  if (cleanName.length < 2) throw new Error('Ingresá un nombre de sala válido.');

  try {
    const [branch] = await db
      .select()
      .from(branches)
      .where(and(eq(branches.id, branchId), eq(branches.tenantId, actor.tenantId)))
      .limit(1);
    if (!branch) throw new Error('La sucursal no pertenece a este restaurante.');

    const [room] = await db
      .insert(diningRooms)
      .values({
        tenantId: actor.tenantId,
        branchId: branch.id,
        name: cleanName,
      })
      .returning();

    return room;
  } catch (error) {
    console.error('Database error creating dining room:', error);
    throw new Error('No se pudo crear la sala.', { cause: error });
  }
}

export async function updateDiningRoom(
  actor: { uid: string; email: string; tenantId: number },
  roomId: number,
  name: string,
) {
  const cleanName = name.trim();
  if (cleanName.length < 2) throw new Error('Ingresá un nombre de sala válido.');

  const [updated] = await db
    .update(diningRooms)
    .set({ name: cleanName.slice(0, 80) })
    .where(and(eq(diningRooms.id, roomId), eq(diningRooms.tenantId, actor.tenantId)))
    .returning();

  if (!updated) throw new Error('Sala no encontrada en este restaurante.');

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'DINING_ROOM_UPDATED',
    entityType: 'DiningRoom',
    entityId: String(updated.id),
    details: `Sala #${updated.id} renombrada a "${updated.name}".`,
  });

  return updated;
}

export async function deleteDiningRoom(
  actor: { uid: string; email: string; tenantId: number },
  roomId: number,
) {
  const [room] = await db
    .select()
    .from(diningRooms)
    .where(and(eq(diningRooms.id, roomId), eq(diningRooms.tenantId, actor.tenantId)))
    .limit(1);
  if (!room) throw new Error('Sala no encontrada.');

  const roomTables = await db
    .select({ id: tables.id })
    .from(tables)
    .where(and(eq(tables.tenantId, actor.tenantId), eq(tables.diningRoomId, roomId)))
    .limit(1);
  if (roomTables.length > 0) {
    throw new Error(`La sala "${room.name}" tiene mesas asignadas. Eliminá o mové esas mesas primero.`);
  }

  await db
    .delete(diningRooms)
    .where(and(eq(diningRooms.id, roomId), eq(diningRooms.tenantId, actor.tenantId)));

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'DINING_ROOM_DELETED',
    entityType: 'DiningRoom',
    entityId: String(room.id),
    details: `Sala "${room.name}" eliminada.`,
  });

  return { id: room.id };
}

export async function createTable(
  actor: { uid: string; email: string; tenantId: number },
  input: { diningRoomId: number; code: string; seats: number },
) {
  const cleanCode = input.code.trim().toUpperCase();
  if (!cleanCode) throw new Error('Ingresá un código de mesa (ej. M-01).');

  if (cleanCode !== 'MOSTRADOR') {
    const existingTables = await db
      .select({ id: tables.id, code: tables.code })
      .from(tables)
      .where(eq(tables.tenantId, actor.tenantId));
    const physicalCount = existingTables.filter((t) => t.code !== 'MOSTRADOR').length;
    await assertTenantResourceLimit(actor.tenantId, 'maxTables', physicalCount, 'mesas QR');
  }

  try {
    const [room] = await db
      .select()
      .from(diningRooms)
      .where(and(eq(diningRooms.id, input.diningRoomId), eq(diningRooms.tenantId, actor.tenantId)))
      .limit(1);
    if (!room) throw new Error('La sala no pertenece a este restaurante.');

    const qrToken = `qr-${actor.tenantId}-${cleanCode.toLowerCase()}-${crypto.randomUUID().slice(0, 6)}`;

    const [table] = await db
      .insert(tables)
      .values({
        tenantId: actor.tenantId,
        branchId: room.branchId,
        diningRoomId: room.id,
        code: cleanCode,
        seats: Math.max(1, Math.min(24, Math.round(Number(input.seats) || 4))),
        qrToken,
        status: 'available',
      })
      .returning();

    await writeAudit({
      tenantId: actor.tenantId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: 'restaurant_admin',
      action: 'TABLE_CREATED',
      entityType: 'Table',
      entityId: String(table.id),
      details: `Mesa ${table.code} (${table.seats} sillas) generada con QR.`,
    });

    await invalidateTenantEntitlementsCache(actor.tenantId);

    return table;
  } catch (error) {
    console.error('Database error creating table:', error);
    throw new Error('No se pudo crear la mesa (verificá que el código no esté repetido).', {
      cause: error,
    });
  }
}

export async function updateTable(
  actor: { uid: string; email: string; tenantId: number },
  tableId: number,
  input: { code?: string; seats?: number; diningRoomId?: number },
) {
  const [existing] = await db
    .select()
    .from(tables)
    .where(and(eq(tables.id, tableId), eq(tables.tenantId, actor.tenantId)))
    .limit(1);
  if (!existing) throw new Error('Mesa no encontrada.');

  let nextBranchId = existing.branchId;
  let nextRoomId = existing.diningRoomId;
  if (input.diningRoomId && input.diningRoomId !== existing.diningRoomId) {
    const [room] = await db
      .select()
      .from(diningRooms)
      .where(and(eq(diningRooms.id, input.diningRoomId), eq(diningRooms.tenantId, actor.tenantId)))
      .limit(1);
    if (!room) throw new Error('La sala destino no pertenece a este restaurante.');
    nextBranchId = room.branchId;
    nextRoomId = room.id;
  }

  const nextCode = input.code !== undefined ? input.code.trim().toUpperCase() : existing.code;
  if (!nextCode) throw new Error('El código de mesa es obligatorio.');
  const nextSeats =
    input.seats !== undefined
      ? Math.max(1, Math.min(24, Math.round(Number(input.seats) || existing.seats)))
      : existing.seats;

  const [updated] = await db
    .update(tables)
    .set({
      code: nextCode,
      seats: nextSeats,
      diningRoomId: nextRoomId,
      branchId: nextBranchId,
    })
    .where(and(eq(tables.id, tableId), eq(tables.tenantId, actor.tenantId)))
    .returning();

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'TABLE_UPDATED',
    entityType: 'Table',
    entityId: String(updated.id),
    details: `Mesa ${updated.code} (${updated.seats} sillas) actualizada.`,
  });

  return updated;
}

export async function deleteTable(
  actor: { uid: string; email: string; tenantId: number },
  tableId: number,
) {
  const [existing] = await db
    .select()
    .from(tables)
    .where(and(eq(tables.id, tableId), eq(tables.tenantId, actor.tenantId)))
    .limit(1);
  if (!existing) throw new Error('Mesa no encontrada.');

  if (existing.status !== 'available') {
    throw new Error(
      `La mesa ${existing.code} está "${existing.status}". Liberala antes de eliminarla.`,
    );
  }

  const [existingOrders, existingReservations, mergedChildren] = await Promise.all([
    db
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.tenantId, actor.tenantId), eq(orders.tableId, tableId)))
      .limit(1),
    db
      .select({ id: reservations.id })
      .from(reservations)
      .where(and(eq(reservations.tenantId, actor.tenantId), eq(reservations.tableId, tableId)))
      .limit(1),
    db
      .select({ id: tables.id })
      .from(tables)
      .where(and(eq(tables.tenantId, actor.tenantId), eq(tables.mergedIntoTableId, tableId)))
      .limit(1),
  ]);

  if (mergedChildren.length > 0) {
    throw new Error(`La mesa ${existing.code} tiene otras mesas unidas. Desunilas primero.`);
  }
  if (existingOrders.length > 0 || existingReservations.length > 0) {
    throw new Error(
      `La mesa ${existing.code} posee historial contable de pedidos o reservas y no puede borrarse para preservar auditoría. Podés editar su código o moverla de sala.`,
    );
  }

  await db.transaction(async (tx) => {
    await tx
      .delete(tableRequests)
      .where(and(eq(tableRequests.tenantId, actor.tenantId), eq(tableRequests.tableId, tableId)));
    await tx
      .delete(qrSessions)
      .where(and(eq(qrSessions.tenantId, actor.tenantId), eq(qrSessions.tableId, tableId)));
    await tx
      .delete(tables)
      .where(and(eq(tables.tenantId, actor.tenantId), eq(tables.id, tableId)));
  });

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'TABLE_DELETED',
    entityType: 'Table',
    entityId: String(existing.id),
    details: `Mesa ${existing.code} eliminada.`,
  });

  return { id: existing.id };
}

export async function updateTenantPrinterSettings(
  actor: { uid: string; email: string; tenantId: number },
  input: Partial<PrinterConfig>,
) {
  await assertTenantFeature(actor.tenantId, 'thermalPrinting', 'Impresión Térmica de Comandas');
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, actor.tenantId)).limit(1);
  if (!tenant) throw new Error('Restaurante no encontrado.');

  const prev = tenant.printerConfigJson || DEFAULT_PRINTER_CONFIG_JSON;
  const normalizeMode = (m: unknown, fb: PrinterConfigJson['kitchenMode']) =>
    m === 'serial' || m === 'tcp' || m === 'browser' ? m : fb;
  const normalizePort = (p: unknown, fb: number) => {
    const n = Math.round(Number(p));
    return Number.isFinite(n) && n >= 1 && n <= 65535 ? n : fb;
  };

  const nextConfig: PrinterConfigJson = {
    kitchenEnabled:
      typeof input.kitchenEnabled === 'boolean' ? input.kitchenEnabled : prev.kitchenEnabled,
    kitchenMode: normalizeMode(input.kitchenMode, prev.kitchenMode),
    kitchenTcpHost:
      input.kitchenTcpHost !== undefined
        ? validatePrinterTcpHost(input.kitchenTcpHost)
        : prev.kitchenTcpHost,
    kitchenTcpPort: normalizePort(input.kitchenTcpPort, prev.kitchenTcpPort),
    barEnabled: typeof input.barEnabled === 'boolean' ? input.barEnabled : prev.barEnabled,
    barMode: normalizeMode(input.barMode, prev.barMode),
    barTcpHost:
      input.barTcpHost !== undefined ? validatePrinterTcpHost(input.barTcpHost) : prev.barTcpHost,
    barTcpPort: normalizePort(input.barTcpPort, prev.barTcpPort),
    paperWidthMm: input.paperWidthMm === 58 ? 58 : input.paperWidthMm === 80 ? 80 : prev.paperWidthMm,
    autoPrintOnAccept:
      typeof input.autoPrintOnAccept === 'boolean'
        ? input.autoPrintOnAccept
        : prev.autoPrintOnAccept,
  };

  if (nextConfig.kitchenEnabled && nextConfig.kitchenMode === 'tcp' && !nextConfig.kitchenTcpHost) {
    throw new Error('Ingresá la dirección IP de red para la impresora de Cocina.');
  }
  if (nextConfig.barEnabled && nextConfig.barMode === 'tcp' && !nextConfig.barTcpHost) {
    throw new Error('Ingresá la dirección IP de red para la impresora de Barra.');
  }

  const [updated] = await db
    .update(tenants)
    .set({ printerConfigJson: nextConfig })
    .where(eq(tenants.id, actor.tenantId))
    .returning();

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'PRINTER_SETTINGS_UPDATED',
    entityType: 'Tenant',
    entityId: String(updated.id),
    details: `Impresión térmica ${nextConfig.paperWidthMm}mm actualizada (Cocina: ${nextConfig.kitchenMode}, Barra: ${nextConfig.barMode}).`,
  });

  return updated;
}

export async function getTenantPrinterConfig(tenantId: number): Promise<PrinterConfigJson> {
  const [tenant] = await db
    .select({ printerConfigJson: tenants.printerConfigJson })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  return tenant?.printerConfigJson || DEFAULT_PRINTER_CONFIG_JSON;
}

export async function updateTenantPaymentSettings(
  actor: { uid: string; email: string; tenantId: number },
  input: {
    mercadoPagoEnabled: boolean;
    mercadoPagoAccount?: string;
    mercadoPagoLink?: string;
    mercadoPagoAccessToken?: string;
    mercadoPagoWebhookSecret?: string;
    clearMercadoPagoApiCredentials?: boolean;
    transferAlias?: string;
    transferCbu?: string;
    transferBankName?: string;
  },
) {
  await assertTenantFeature(actor.tenantId, 'digitalPayments', 'Medios de Pago Digitales');
  const mercadoPagoEnabled = Boolean(input.mercadoPagoEnabled);
  const mercadoPagoAccount = String(input.mercadoPagoAccount || '').trim().slice(0, 120);
  const rawLink = String(input.mercadoPagoLink || '').trim().slice(0, 400);
  const transferAlias = String(input.transferAlias || '').trim().slice(0, 100);
  const transferCbu = String(input.transferCbu || '').trim().slice(0, 40);
  const transferBankName = String(input.transferBankName || '').trim().slice(0, 120);

  const mercadoPagoLink = validateSafeHttpsUrl(rawLink, 'El link de cobro de Mercado Pago');

  const [existing] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, actor.tenantId))
    .limit(1);
  if (!existing) throw new Error('Restaurante no encontrado.');

  let nextApiToken = decryptSecret(existing.mercadoPagoAccessToken);
  let nextWebhookSecret = decryptSecret(existing.mercadoPagoWebhookSecret);
  if (input.clearMercadoPagoApiCredentials) {
    nextApiToken = '';
    nextWebhookSecret = '';
  } else {
    if (typeof input.mercadoPagoAccessToken === 'string' && input.mercadoPagoAccessToken.trim()) {
      nextApiToken = input.mercadoPagoAccessToken.trim().slice(0, 300);
    }
    if (
      typeof input.mercadoPagoWebhookSecret === 'string' &&
      input.mercadoPagoWebhookSecret.trim()
    ) {
      nextWebhookSecret = input.mercadoPagoWebhookSecret.trim().slice(0, 300);
    }
  }

  if (mercadoPagoEnabled && !mercadoPagoAccount && !mercadoPagoLink && !nextApiToken) {
    throw new Error(
      'Para habilitar Mercado Pago ingresá tu Access Token API, alias o un link de cobro https://.',
    );
  }

  const [updated] = await db
    .update(tenants)
    .set({
      mercadoPagoEnabled,
      mercadoPagoAccount,
      mercadoPagoLink,
      mercadoPagoAccessToken: encryptSecret(nextApiToken),
      mercadoPagoWebhookSecret: encryptSecret(nextWebhookSecret),
      transferAlias,
      transferCbu,
      transferBankName,
    })
    .where(eq(tenants.id, actor.tenantId))
    .returning();

  const activeQrSessions = await db
    .select({ id: qrSessions.id })
    .from(qrSessions)
    .where(and(eq(qrSessions.tenantId, actor.tenantId), eq(qrSessions.isClosed, false)));

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'PAYMENT_SETTINGS_UPDATED',
    entityType: 'Tenant',
    entityId: String(updated.id),
    details: `Medios de pago actualizados: Mercado Pago ${mercadoPagoEnabled ? 'habilitado' : 'deshabilitado'}${nextApiToken ? ' (API Token configurado)' : ''}${transferAlias ? ` · Alias ${transferAlias}` : ''}.`,
  });

  await invalidateTenantMenuCache(actor.tenantId, updated.slug);

  return {
    tenant: serializeSafeTenant(updated),
    activeQrSessionIds: activeQrSessions.map((s) => s.id),
  };
}

export async function commitImportedMenu(
  actor: { uid: string; email: string; tenantId: number },
  draftCategories: ImportedMenuCategoryDraft[],
) {
  await assertTenantFeature(
    actor.tenantId,
    'aiMenuImporter',
    'Importador de Carta con IA',
  );
  if (!Array.isArray(draftCategories) || draftCategories.length === 0) {
    throw new Error('No hay categorías válidas para importar.');
  }

  const incomingItemsCount = draftCategories.reduce(
    (acc, c) => acc + (Array.isArray(c.items) ? c.items.filter((i) => i?.name?.trim()).length : 0),
    0,
  );
  if (incomingItemsCount === 0) {
    throw new Error('No hay platos válidos en el borrador para guardar.');
  }

  const ent = await getTenantEntitlements(actor.tenantId);
  const existingProductsCount = ent.usage.productsCount;
  if (existingProductsCount + incomingItemsCount > ent.plan.limitsJson.maxProducts) {
    throw new PlanRestrictionError(
      `Tu plan ${ent.plan.name} permite hasta ${ent.plan.limitsJson.maxProducts} platos (${existingProductsCount} actuales + ${incomingItemsCount} a importar). Seleccioná menos platos o ampliá tu plan.`,
      'PLAN_LIMIT_REACHED',
      403,
    );
  }

  const result = await db.transaction(async (tx) => {
    const existingCats = await tx
      .select()
      .from(categories)
      .where(eq(categories.tenantId, actor.tenantId))
      .orderBy(asc(categories.sortOrder));

    const catIdByLowerName = new Map(existingCats.map((c) => [c.name.trim().toLowerCase(), c.id]));
    let nextSort =
      existingCats.reduce((max, c) => Math.max(max, c.sortOrder), 0) + 1;

    let createdCategoriesCount = 0;
    let createdProductsCount = 0;

    for (const catDraft of draftCategories.slice(0, 30)) {
      const catName = String(catDraft.name || 'Carta General').trim().slice(0, 60) || 'Carta General';
      const validItems = (Array.isArray(catDraft.items) ? catDraft.items : []).filter(
        (it) => it && String(it.name || '').trim().length >= 2,
      );
      if (validItems.length === 0) continue;

      let categoryId = catIdByLowerName.get(catName.toLowerCase());
      if (!categoryId) {
        const [newCat] = await tx
          .insert(categories)
          .values({
            tenantId: actor.tenantId,
            name: catName,
            sortOrder: nextSort++,
          })
          .returning();
        categoryId = newCat.id;
        catIdByLowerName.set(catName.toLowerCase(), categoryId);
        createdCategoriesCount += 1;
      }

      for (const item of validItems) {
        const pricePesos = Math.max(100, Number(item.pricePesos) || 1000);
        const prepMinutes = Math.max(1, Math.min(180, Math.round(Number(item.prepMinutes) || 15)));
        await tx.insert(products).values({
          tenantId: actor.tenantId,
          categoryId,
          name: String(item.name).trim().slice(0, 100),
          description: String(item.description || '').trim().slice(0, 250),
          priceCents: Math.round(pricePesos * 100),
          imageUrl: '',
          isAvailable: true,
          ingredientsJson: Array.isArray(item.ingredients)
            ? item.ingredients.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
            : [],
          allergensJson: Array.isArray(item.allergens)
            ? item.allergens.map((s) => String(s).trim()).filter(Boolean).slice(0, 12)
            : [],
          variantsJson: [],
          modifierGroupsJson: [],
          station: item.station === 'bar' ? 'bar' : 'kitchen',
          prepMinutes,
        });
        createdProductsCount += 1;
      }
    }

    return { createdCategoriesCount, createdProductsCount };
  });

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'AI_MENU_IMPORT_COMMITTED',
    entityType: 'Product',
    entityId: String(actor.tenantId),
    details: `Importación masiva de carta: ${result.createdCategoriesCount} categorías nuevas y ${result.createdProductsCount} platos creados.`,
  });

  return result;
}
