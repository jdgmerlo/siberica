import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../index.ts';
import {
  categories,
  ingredients,
  productRecipes,
  products,
  stockMovements,
} from '../schema.ts';
import type {
  IngredientRecord,
  IngredientUnit,
  ProductRecipeLineRecord,
  SimpleProductStockItem,
  StockMovementRecord,
} from '../../types.ts';
import { invalidateTenantMenuCache } from '../../../server/redisCache.ts';
import { assertTenantFeature } from './plansAndEntitlements.ts';
import {
  serializeIngredient,
  syncProductsAvailabilityFromStock,
  writeAudit,
} from './shared.ts';
import { evaluateMarginShieldForTenant } from './sibericaBrain.ts';

// --- D. STOCK SIMPLE POR UNIDAD & DESCUENTO AUTOMÁTICO ---
export async function listStockWorkspace(tenantId: number) {
  await assertTenantFeature(
    tenantId,
    'inventoryAndRecipes',
    'Stock, Insumos, Recetas & Compras',
  );
  const [ingRows, recipeRows, movementRows] = await Promise.all([
    db
      .select()
      .from(ingredients)
      .where(eq(ingredients.tenantId, tenantId))
      .orderBy(asc(ingredients.name)),
    db.select().from(productRecipes).where(eq(productRecipes.tenantId, tenantId)),
    db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.tenantId, tenantId))
      .orderBy(desc(stockMovements.id))
      .limit(120),
  ]);

  const ingMap = new Map(ingRows.map((i) => [i.id, i]));
  const recipes: ProductRecipeLineRecord[] = recipeRows.map((r) => {
    const ing = ingMap.get(r.ingredientId);
    const unitCost = ing?.costPerUnitCents || 0;
    return {
      id: r.id,
      tenantId: r.tenantId,
      productId: r.productId,
      ingredientId: r.ingredientId,
      ingredientName: ing?.name || `Insumo #${r.ingredientId}`,
      unit: (ing?.unit as IngredientUnit) || 'kg',
      quantityMilli: r.quantityMilli,
      costPerUnitCents: unitCost,
      lineCostCents: Math.round((unitCost * r.quantityMilli) / 1000),
    };
  });

  const movements: StockMovementRecord[] = movementRows.map((m) => {
    const ing = ingMap.get(m.ingredientId);
    return {
      ...m,
      type: m.type as StockMovementRecord['type'],
      ingredientName: ing?.name || `Insumo #${m.ingredientId}`,
      unit: (ing?.unit as IngredientUnit) || 'kg',
      createdAt: m.createdAt.toISOString(),
    };
  });

  return {
    ingredients: ingRows.map(serializeIngredient),
    recipes,
    movements,
  };
}

export async function upsertIngredient(
  actor: { uid: string; email: string; tenantId: number },
  input: {
    id?: number;
    name: string;
    unit: IngredientUnit;
    currentStockUnits?: number;
    minStockUnits?: number;
    costPerUnitPesos?: number;
    lastSupplier?: string;
  },
): Promise<IngredientRecord> {
  await assertTenantFeature(
    actor.tenantId,
    'inventoryAndRecipes',
    'Stock, Insumos, Recetas & Compras',
  );
  const name = String(input.name || '').trim().slice(0, 80);
  if (name.length < 2) throw new Error('Ingresá el nombre del insumo.');
  const unit: IngredientUnit = ['kg', 'g', 'l', 'ml', 'un'].includes(input.unit)
    ? input.unit
    : 'kg';
  const currentStockMilli = Math.round(Number(input.currentStockUnits || 0) * 1000);
  const minStockMilli = Math.max(0, Math.round(Number(input.minStockUnits || 0) * 1000));
  const costPerUnitCents = Math.max(0, Math.round(Number(input.costPerUnitPesos || 0) * 100));
  const lastSupplier = String(input.lastSupplier || '').trim().slice(0, 100);

  if (input.id && Number(input.id) > 0) {
    const [existing] = await db
      .select()
      .from(ingredients)
      .where(and(eq(ingredients.id, Number(input.id)), eq(ingredients.tenantId, actor.tenantId)))
      .limit(1);
    if (!existing) throw new Error('Insumo no encontrado.');

    const previousCost =
      existing.costPerUnitCents !== costPerUnitCents && existing.costPerUnitCents > 0
        ? existing.costPerUnitCents
        : existing.previousCostPerUnitCents;

    const [updated] = await db
      .update(ingredients)
      .set({
        name,
        unit,
        currentStockMilli,
        minStockMilli,
        costPerUnitCents,
        previousCostPerUnitCents: previousCost,
        lastSupplier: lastSupplier || existing.lastSupplier,
        updatedAt: new Date(),
      })
      .where(eq(ingredients.id, existing.id))
      .returning();

    const syncRes = await syncProductsAvailabilityFromStock(db, actor.tenantId, [updated.id]);
    if (syncRes.pausedProductIds.length > 0 || syncRes.restoredProductIds.length > 0) {
      await invalidateTenantMenuCache(actor.tenantId);
    }

    await evaluateMarginShieldForTenant(actor.tenantId);

    return serializeIngredient(updated);
  }

  const [created] = await db
    .insert(ingredients)
    .values({
      tenantId: actor.tenantId,
      name,
      unit,
      currentStockMilli,
      minStockMilli,
      costPerUnitCents,
      previousCostPerUnitCents: costPerUnitCents,
      lastSupplier,
    })
    .returning();

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'INGREDIENT_CREATED',
    entityType: 'Ingredient',
    entityId: String(created.id),
    details: `Insumo "${created.name}" (${created.unit}) creado · costo $${Math.round(costPerUnitCents / 100)}/${created.unit}.`,
  });

  return serializeIngredient(created);
}

export async function recordStockMovement(
  actor: { uid: string; email: string; tenantId: number },
  input: {
    ingredientId: number;
    type: 'purchase' | 'waste' | 'adjustment';
    quantityUnits: number;
    unitCostPesos?: number;
    supplierName?: string;
    notes?: string;
  },
) {
  await assertTenantFeature(
    actor.tenantId,
    'inventoryAndRecipes',
    'Stock, Insumos, Recetas & Compras',
  );
  if (!['purchase', 'waste', 'adjustment'].includes(input.type)) {
    throw new Error('Tipo de movimiento de stock inválido.');
  }
  const qtyNum = Number(input.quantityUnits);
  if (!Number.isFinite(qtyNum) || qtyNum === 0) {
    throw new Error('Ingresá una cantidad válida distinta de 0.');
  }
  if (input.type !== 'adjustment' && qtyNum < 0) {
    throw new Error('La cantidad de compra o merma debe ser positiva.');
  }

  const [ing] = await db
    .select()
    .from(ingredients)
    .where(and(eq(ingredients.id, input.ingredientId), eq(ingredients.tenantId, actor.tenantId)))
    .limit(1);
  if (!ing) throw new Error('Insumo no encontrado.');

  const rawMilli = Math.round(qtyNum * 1000);
  const deltaMilli = input.type === 'waste' ? -Math.abs(rawMilli) : rawMilli;
  const incomingCostCents =
    input.unitCostPesos !== undefined && Number(input.unitCostPesos) > 0
      ? Math.round(Number(input.unitCostPesos) * 100)
      : ing.costPerUnitCents;

  const nextCostCents = input.type === 'purchase' ? incomingCostCents : ing.costPerUnitCents;
  const prevCostCents =
    input.type === 'purchase' && ing.costPerUnitCents > 0 && incomingCostCents !== ing.costPerUnitCents
      ? ing.costPerUnitCents
      : ing.previousCostPerUnitCents;

  const supplierName = String(input.supplierName || '').trim().slice(0, 100);
  const totalCostCents = Math.round((Math.abs(deltaMilli) * nextCostCents) / 1000);

  const result = await db.transaction(async (tx) => {
    const [updatedIng] = await tx
      .update(ingredients)
      .set({
        currentStockMilli: ing.currentStockMilli + deltaMilli,
        costPerUnitCents: nextCostCents,
        previousCostPerUnitCents: prevCostCents,
        lastSupplier: supplierName || ing.lastSupplier,
        lastPurchaseAt: input.type === 'purchase' ? new Date() : ing.lastPurchaseAt,
        updatedAt: new Date(),
      })
      .where(eq(ingredients.id, ing.id))
      .returning();

    const [mov] = await tx
      .insert(stockMovements)
      .values({
        tenantId: actor.tenantId,
        ingredientId: ing.id,
        type: input.type,
        deltaMilli,
        unitCostCents: nextCostCents,
        totalCostCents,
        supplierName,
        notes: String(input.notes || '').trim().slice(0, 200),
        actorEmail: actor.email,
      })
      .returning();

    const syncRes = await syncProductsAvailabilityFromStock(tx, actor.tenantId, [ing.id]);

    return { updatedIng, mov, syncRes };
  });

  if (result.syncRes.pausedProductIds.length > 0 || result.syncRes.restoredProductIds.length > 0) {
    await invalidateTenantMenuCache(actor.tenantId);
  }

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: input.type === 'purchase' ? 'STOCK_PURCHASE_RECORDED' : 'STOCK_ADJUSTED',
    entityType: 'Ingredient',
    entityId: String(ing.id),
    details: `${input.type === 'purchase' ? 'Compra' : input.type === 'waste' ? 'Merma' : 'Ajuste'} "${ing.name}": ${deltaMilli > 0 ? '+' : ''}${(deltaMilli / 1000).toFixed(2)} ${ing.unit}${supplierName ? ` · Prov. ${supplierName}` : ''}.`,
  });

  if (input.type === 'purchase') {
    await evaluateMarginShieldForTenant(actor.tenantId);
  }

  return {
    ingredient: serializeIngredient(result.updatedIng),
    movement: {
      ...result.mov,
      type: result.mov.type as StockMovementRecord['type'],
      ingredientName: result.updatedIng.name,
      unit: result.updatedIng.unit as IngredientUnit,
      createdAt: result.mov.createdAt.toISOString(),
    },
    stockSync: result.syncRes,
  };
}

export async function setProductRecipe(
  actor: { uid: string; email: string; tenantId: number },
  productId: number,
  lines: Array<{ ingredientId: number; quantityUnits: number }>,
) {
  await assertTenantFeature(
    actor.tenantId,
    'inventoryAndRecipes',
    'Stock, Insumos, Recetas & Compras',
  );
  const [prod] = await db
    .select()
    .from(products)
    .where(and(eq(products.id, productId), eq(products.tenantId, actor.tenantId)))
    .limit(1);
  if (!prod) throw new Error('Plato no encontrado.');

  const cleanLines = (Array.isArray(lines) ? lines : [])
    .map((l) => ({
      ingredientId: Number(l.ingredientId),
      quantityMilli: Math.round(Number(l.quantityUnits) * 1000),
    }))
    .filter((l) => Number.isInteger(l.ingredientId) && l.ingredientId > 0 && l.quantityMilli > 0);

  if (cleanLines.length > 0) {
    const ingIds = cleanLines.map((l) => l.ingredientId);
    const foundIngs = await db
      .select({ id: ingredients.id })
      .from(ingredients)
      .where(and(eq(ingredients.tenantId, actor.tenantId), inArray(ingredients.id, ingIds)));
    if (foundIngs.length !== new Set(ingIds).size) {
      throw new Error('Alguno de los insumos seleccionados no pertenece a este restaurante.');
    }
  }

  await db.transaction(async (tx) => {
    await tx
      .delete(productRecipes)
      .where(and(eq(productRecipes.tenantId, actor.tenantId), eq(productRecipes.productId, productId)));

    if (cleanLines.length > 0) {
      const dedup = new Map<number, number>();
      for (const l of cleanLines) {
        dedup.set(l.ingredientId, (dedup.get(l.ingredientId) || 0) + l.quantityMilli);
      }
      await tx.insert(productRecipes).values(
        Array.from(dedup.entries()).map(([ingredientId, quantityMilli]) => ({
          tenantId: actor.tenantId,
          productId,
          ingredientId,
          quantityMilli,
        })),
      );
      const syncRes = await syncProductsAvailabilityFromStock(
        tx,
        actor.tenantId,
        Array.from(dedup.keys()),
      );
      if (syncRes.pausedProductIds.length > 0 || syncRes.restoredProductIds.length > 0) {
        await invalidateTenantMenuCache(actor.tenantId);
      }
    }
  });

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'PRODUCT_RECIPE_UPDATED',
    entityType: 'Product',
    entityId: String(prod.id),
    details: `Receta/escandallo de "${prod.name}" actualizada (${cleanLines.length} insumos).`,
  });

  await evaluateMarginShieldForTenant(actor.tenantId);

  return listStockWorkspace(actor.tenantId);
}

export async function getSimpleStockWorkspace(tenantId: number): Promise<{
  items: SimpleProductStockItem[];
  movements: StockMovementRecord[];
}> {
  await assertTenantFeature(
    tenantId,
    'inventoryAndRecipes',
    'Control de Stock por Unidad',
  );
  const [catRows, prodRows, ingRows, recipeRows, movementRows] = await Promise.all([
    db.select().from(categories).where(eq(categories.tenantId, tenantId)),
    db.select().from(products).where(eq(products.tenantId, tenantId)).orderBy(asc(products.id)),
    db.select().from(ingredients).where(eq(ingredients.tenantId, tenantId)),
    db.select().from(productRecipes).where(eq(productRecipes.tenantId, tenantId)),
    db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.tenantId, tenantId))
      .orderBy(desc(stockMovements.id))
      .limit(100),
  ]);

  const catNameById = new Map(catRows.map((c) => [c.id, c.name]));
  const ingMap = new Map(ingRows.map((i) => [i.id, i]));

  const items: SimpleProductStockItem[] = prodRows.map((prod) => {
    const prodRecipes = recipeRows.filter((r) => r.productId === prod.id);
    const preferredRecipe =
      prodRecipes.find((r) => ingMap.get(r.ingredientId)?.unit === 'un') || prodRecipes[0];
    const ing = preferredRecipe ? ingMap.get(preferredRecipe.ingredientId) : undefined;
    const currentUnits = ing ? Math.max(0, Math.round(ing.currentStockMilli / 1000)) : 0;
    const minUnits = ing ? Math.max(0, Math.round(ing.minStockMilli / 1000)) : 0;
    const tracked = Boolean(ing);

    return {
      productId: prod.id,
      productName: prod.name,
      categoryName: catNameById.get(prod.categoryId) || 'Carta',
      priceCents: prod.priceCents,
      isAvailable: prod.isAvailable,
      tracked,
      ingredientId: ing?.id ?? null,
      currentUnits,
      minUnits,
      isLowStock: tracked && minUnits > 0 && currentUnits <= minUnits,
      isOutOfStock: tracked && currentUnits <= 0,
      updatedAt: ing ? ing.updatedAt.toISOString() : null,
    };
  });

  const movements: StockMovementRecord[] = movementRows.map((m) => {
    const ing = ingMap.get(m.ingredientId);
    return {
      ...m,
      type: m.type as StockMovementRecord['type'],
      ingredientName: ing?.name || `Producto #${m.ingredientId}`,
      unit: (ing?.unit as IngredientUnit) || 'un',
      createdAt: m.createdAt.toISOString(),
    };
  });

  return { items, movements };
}

export async function upsertSimpleProductStock(
  actor: { uid: string; email: string; tenantId: number },
  input: {
    productId: number;
    tracked: boolean;
    currentUnits?: number;
    minUnits?: number;
  },
) {
  await assertTenantFeature(
    actor.tenantId,
    'inventoryAndRecipes',
    'Control de Stock por Unidad',
  );
  const [prod] = await db
    .select()
    .from(products)
    .where(and(eq(products.id, Number(input.productId)), eq(products.tenantId, actor.tenantId)))
    .limit(1);
  if (!prod) throw new Error('Producto no encontrado.');

  if (!input.tracked) {
    await db
      .delete(productRecipes)
      .where(and(eq(productRecipes.tenantId, actor.tenantId), eq(productRecipes.productId, prod.id)));
    await invalidateTenantMenuCache(actor.tenantId);
    await writeAudit({
      tenantId: actor.tenantId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: 'restaurant_admin',
      action: 'SIMPLE_STOCK_DISABLED',
      entityType: 'Product',
      entityId: String(prod.id),
      details: `Control de stock por unidad desactivado para "${prod.name}".`,
    });
    return getSimpleStockWorkspace(actor.tenantId);
  }

  const currentUnits = Math.max(0, Math.round(Number(input.currentUnits ?? 0)));
  const minUnits = Math.max(0, Math.round(Number(input.minUnits ?? 0)));
  const currentStockMilli = currentUnits * 1000;
  const minStockMilli = minUnits * 1000;

  await db.transaction(async (tx) => {
    const existingRecipes = await tx
      .select()
      .from(productRecipes)
      .where(and(eq(productRecipes.tenantId, actor.tenantId), eq(productRecipes.productId, prod.id)));

    let targetIngId: number | null = null;
    if (existingRecipes.length > 0) {
      const recIngs = await tx
        .select()
        .from(ingredients)
        .where(
          and(
            eq(ingredients.tenantId, actor.tenantId),
            inArray(
              ingredients.id,
              existingRecipes.map((r) => r.ingredientId),
            ),
          ),
        );
      const unitIng = recIngs.find((i) => i.unit === 'un') || recIngs[0];
      if (unitIng) targetIngId = unitIng.id;
    }

    if (targetIngId) {
      const [prevIng] = await tx
        .select()
        .from(ingredients)
        .where(eq(ingredients.id, targetIngId))
        .limit(1);
      await tx
        .update(ingredients)
        .set({
          name: prod.name.slice(0, 80),
          unit: 'un',
          currentStockMilli,
          minStockMilli,
          updatedAt: new Date(),
        })
        .where(eq(ingredients.id, targetIngId));

      await tx
        .delete(productRecipes)
        .where(and(eq(productRecipes.tenantId, actor.tenantId), eq(productRecipes.productId, prod.id)));
      await tx.insert(productRecipes).values({
        tenantId: actor.tenantId,
        productId: prod.id,
        ingredientId: targetIngId,
        quantityMilli: 1000,
      });

      const deltaMilli = currentStockMilli - (prevIng?.currentStockMilli ?? 0);
      if (deltaMilli !== 0) {
        await tx.insert(stockMovements).values({
          tenantId: actor.tenantId,
          ingredientId: targetIngId,
          type: 'adjustment',
          deltaMilli,
          unitCostCents: 0,
          totalCostCents: 0,
          supplierName: '',
          notes: `Stock inicial / ajuste a ${currentUnits} u.`,
          actorEmail: actor.email,
        });
      }
    } else {
      const [createdIng] = await tx
        .insert(ingredients)
        .values({
          tenantId: actor.tenantId,
          name: prod.name.slice(0, 80),
          unit: 'un',
          currentStockMilli,
          minStockMilli,
          costPerUnitCents: 0,
          previousCostPerUnitCents: 0,
          lastSupplier: '',
        })
        .returning();
      targetIngId = createdIng.id;

      await tx.insert(productRecipes).values({
        tenantId: actor.tenantId,
        productId: prod.id,
        ingredientId: targetIngId,
        quantityMilli: 1000,
      });

      if (currentUnits > 0) {
        await tx.insert(stockMovements).values({
          tenantId: actor.tenantId,
          ingredientId: targetIngId,
          type: 'adjustment',
          deltaMilli: currentStockMilli,
          unitCostCents: 0,
          totalCostCents: 0,
          supplierName: '',
          notes: `Stock inicial cargado: ${currentUnits} u.`,
          actorEmail: actor.email,
        });
      }
    }

    await syncProductsAvailabilityFromStock(tx, actor.tenantId, [targetIngId]);
  });

  await invalidateTenantMenuCache(actor.tenantId);

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'SIMPLE_STOCK_UPDATED',
    entityType: 'Product',
    entityId: String(prod.id),
    details: `Stock de "${prod.name}" configurado: ${currentUnits} u. (alerta mínimo: ${minUnits} u.).`,
  });

  return getSimpleStockWorkspace(actor.tenantId);
}

export async function adjustSimpleProductStock(
  actor: { uid: string; email: string; tenantId: number },
  input: {
    productId: number;
    mode: 'restock' | 'waste' | 'set';
    units: number;
    notes?: string;
  },
) {
  await assertTenantFeature(
    actor.tenantId,
    'inventoryAndRecipes',
    'Control de Stock por Unidad',
  );
  const prodId = Number(input.productId);
  const [prod] = await db
    .select()
    .from(products)
    .where(and(eq(products.id, prodId), eq(products.tenantId, actor.tenantId)))
    .limit(1);
  if (!prod) throw new Error('Producto no encontrado.');

  const recRows = await db
    .select()
    .from(productRecipes)
    .where(and(eq(productRecipes.tenantId, actor.tenantId), eq(productRecipes.productId, prodId)));
  if (recRows.length === 0) {
    throw new Error('Activá primero el control de stock en este producto.');
  }

  const ingRows = await db
    .select()
    .from(ingredients)
    .where(
      and(
        eq(ingredients.tenantId, actor.tenantId),
        inArray(
          ingredients.id,
          recRows.map((r) => r.ingredientId),
        ),
      ),
    );
  const ing = ingRows.find((i) => i.unit === 'un') || ingRows[0];
  if (!ing) throw new Error('Registro de stock no encontrado.');

  const currentUnits = Math.max(0, Math.round(ing.currentStockMilli / 1000));
  const rawUnits = Math.round(Number(input.units));
  if (!Number.isFinite(rawUnits)) throw new Error('Indicá una cantidad entera válida.');

  let nextUnits = currentUnits;
  let movType: 'purchase' | 'waste' | 'adjustment' = 'adjustment';
  if (input.mode === 'restock') {
    if (rawUnits <= 0) throw new Error('La reposición debe ser mayor a 0.');
    nextUnits = currentUnits + rawUnits;
    movType = 'purchase';
  } else if (input.mode === 'waste') {
    if (rawUnits <= 0) throw new Error('La merma debe ser mayor a 0.');
    nextUnits = Math.max(0, currentUnits - rawUnits);
    movType = 'waste';
  } else if (input.mode === 'set') {
    if (rawUnits < 0) throw new Error('El stock no puede ser negativo.');
    nextUnits = rawUnits;
    movType = 'adjustment';
  } else {
    throw new Error('Modo de ajuste inválido.');
  }

  const deltaUnits = nextUnits - currentUnits;
  const nextMilli = nextUnits * 1000;
  const deltaMilli = deltaUnits * 1000;

  await db.transaction(async (tx) => {
    await tx
      .update(ingredients)
      .set({ currentStockMilli: nextMilli, updatedAt: new Date() })
      .where(eq(ingredients.id, ing.id));

    if (deltaMilli !== 0) {
      await tx.insert(stockMovements).values({
        tenantId: actor.tenantId,
        ingredientId: ing.id,
        type: movType,
        deltaMilli,
        unitCostCents: 0,
        totalCostCents: 0,
        supplierName: '',
        notes:
          String(input.notes || '').trim().slice(0, 180) ||
          (movType === 'purchase'
            ? `Ingreso rápido +${deltaUnits} u.`
            : movType === 'waste'
              ? `Merma / rotura ${deltaUnits} u.`
              : `Ajuste manual a ${nextUnits} u.`),
        actorEmail: actor.email,
      });
    }

    await syncProductsAvailabilityFromStock(tx, actor.tenantId, [ing.id]);
  });

  await invalidateTenantMenuCache(actor.tenantId);

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: movType === 'purchase' ? 'STOCK_RESTOCKED' : 'SIMPLE_STOCK_ADJUSTED',
    entityType: 'Product',
    entityId: String(prod.id),
    details: `Stock de "${prod.name}": ${currentUnits} u. -> ${nextUnits} u. (${movType}).`,
  });

  return getSimpleStockWorkspace(actor.tenantId);
}

export async function toggleProductAiPromoted(
  actor: { uid: string; email: string; tenantId: number },
  productId: number,
  isAiPromoted: boolean,
) {
  await assertTenantFeature(actor.tenantId, 'aiAssistant', 'Mozo IA y Consultor Admin');
  const [updated] = await db
    .update(products)
    .set({ isAiPromoted: Boolean(isAiPromoted) })
    .where(and(eq(products.id, productId), eq(products.tenantId, actor.tenantId)))
    .returning();
  if (!updated) throw new Error('Plato no encontrado.');

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: isAiPromoted ? 'PRODUCT_AI_PROMOTED' : 'PRODUCT_AI_UNPROMOTED',
    entityType: 'Product',
    entityId: String(updated.id),
    details: `Plato "${updated.name}" ${isAiPromoted ? 'priorizado como sugerencia estrella en Mozo IA' : 'removido de impulso en Mozo IA'}.`,
  });

  return updated;
}
