import crypto from 'node:crypto';
import { and, asc, desc, eq, gt, gte, inArray } from 'drizzle-orm';
import { resolveBestPromotion } from '../../../server/promotions.ts';
import { invalidateTenantMenuCache } from '../../../server/redisCache.ts';
import { db } from '../index.ts';
import {
  branches,
  categories,
  diningRooms,
  guestFeedbacks,
  orders,
  products,
  promotions,
  qrPaymentIntents,
  qrSessions,
  reservations,
  tableRequests,
  tables,
  tenants,
  type ChatMessageJson,
  type OrderItemJson,
} from '../schema.ts';
import { getSaasSettings } from './saasSettings.ts';
import { assertTenantFeature, getTenantEntitlements } from './plansAndEntitlements.ts';
import { authorizeSensitiveOperation } from './authAndStaff.ts';
import {
  applyAndClaimFlashOffersForOrder,
  listActivePublicFlashOffersForTenant,
} from './flashOffers.ts';
import {
  evaluateKdsShieldForTenant,
  onQrSessionOpenedForBrain,
  onTableActivityConfirmedForBrain,
} from './sibericaBrain.ts';
import {
  ALLOWED_ORDER_TRANSITIONS,
  PlanRestrictionError,
  ROLE_ALLOWED_TARGET_STATUS,
  SupervisorPinRequiredError,
  TableReservedError,
  adjustOrderInventory,
  serializeSafeTenant,
  writeAudit,
  type OrderItemInput,
  type OrderStatus,
  type ReservationStatus,
  type StaffRole,
  type TableRequestType,
  type TableStatus,
} from './shared.ts';

export async function transitionOrderStatus(
  actor: { uid: string; email: string; role: StaffRole; tenantId: number },
  orderId: number,
  targetStatus: OrderStatus,
  authOpts?: { supervisorPin?: string; reason?: string },
) {
  if (actor.role === 'waiter') {
    await assertTenantFeature(actor.tenantId, 'waiterApp', 'App Mozos & Salón');
  } else if (actor.role === 'kitchen') {
    await assertTenantFeature(actor.tenantId, 'kitchenKds', 'Monitor de Cocina y Barra');
  } else {
    const ent = await getTenantEntitlements(actor.tenantId);
    if (ent.isSubscriptionBlocked) {
      throw new PlanRestrictionError(
        ent.blockReason || 'Suscripción inactiva.',
        'SUBSCRIPTION_EXPIRED',
        402,
      );
    }
  }

  try {
    const [order] = await db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.tenantId, actor.tenantId)))
      .limit(1);

    if (!order) throw new Error('Pedido no encontrado en este restaurante.');

    const currentStatus = order.status as OrderStatus;
    const allowedTransitions = ALLOWED_ORDER_TRANSITIONS[currentStatus] || [];
    if (!allowedTransitions.includes(targetStatus)) {
      throw new Error(`Transición inválida de ${currentStatus} a ${targetStatus}.`);
    }

    const allowedForRole = ROLE_ALLOWED_TARGET_STATUS[actor.role] || [];
    if (!allowedForRole.includes(targetStatus)) {
      throw new Error(`Tu rol (${actor.role}) no puede pasar pedidos a ${targetStatus}.`);
    }

    let cancelAuth: { authorizedBy: string; viaSupervisorPin: boolean; reason: string } | null = null;
    if (targetStatus === 'Rejected' || targetStatus === 'Cancelled') {
      cancelAuth = await authorizeSensitiveOperation({
        tenantId: actor.tenantId,
        actorEmail: actor.email,
        actorRole: actor.role,
        operation: 'cancel_order',
        supervisorPin: authOpts?.supervisorPin,
        reason: authOpts?.reason,
      });
    }

    const { ord: updated, stockSync } = await db.transaction(async (tx) => {
      const [ord] = await tx
        .update(orders)
        .set({ status: targetStatus, updatedAt: new Date() })
        .where(and(eq(orders.id, orderId), eq(orders.tenantId, actor.tenantId)))
        .returning();

      let syncRes = { pausedProductIds: [] as number[], restoredProductIds: [] as number[] };
      if (currentStatus === 'Received' && targetStatus === 'Accepted') {
        syncRes = await adjustOrderInventory(
          tx,
          actor.tenantId,
          ord.id,
          ord.itemsJson || [],
          'deduct',
          actor.email,
        );
      } else if (
        ['Accepted', 'InPreparation', 'Ready'].includes(currentStatus) &&
        ['Rejected', 'Cancelled'].includes(targetStatus)
      ) {
        syncRes = await adjustOrderInventory(
          tx,
          actor.tenantId,
          ord.id,
          ord.itemsJson || [],
          'restore',
          actor.email,
        );
      }
      return { ord, stockSync: syncRes };
    });

    if (stockSync.pausedProductIds.length > 0 || stockSync.restoredProductIds.length > 0) {
      await invalidateTenantMenuCache(actor.tenantId);
    }

    if (targetStatus === 'Delivered') {
      const remaining = await db
        .select({ id: orders.id, status: orders.status })
        .from(orders)
        .where(and(eq(orders.tenantId, actor.tenantId), eq(orders.tableId, order.tableId)));
      const hasOtherActive = remaining.some(
        (o) => o.id !== order.id && !['Delivered', 'Rejected', 'Cancelled'].includes(o.status),
      );
      if (!hasOtherActive) {
        const [tblRow] = await db
          .select({ status: tables.status })
          .from(tables)
          .where(and(eq(tables.id, order.tableId), eq(tables.tenantId, actor.tenantId)))
          .limit(1);
        if (tblRow && tblRow.status !== 'reserved') {
          await db
            .update(tables)
            .set({ status: 'available' })
            .where(and(eq(tables.id, order.tableId), eq(tables.tenantId, actor.tenantId)));
        }
      }
    }

    await writeAudit({
      tenantId: actor.tenantId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'ORDER_STATUS_CHANGED',
      entityType: 'Order',
      entityId: String(updated.id),
      details: `Pedido #${updated.id} (Mesa ${updated.tableCode}): ${currentStatus} → ${targetStatus}${cancelAuth?.reason ? ` · Motivo: ${cancelAuth.reason}` : ''}.`,
    });

    if (
      cancelAuth &&
      (cancelAuth.viaSupervisorPin || ['Accepted', 'InPreparation', 'Ready'].includes(currentStatus))
    ) {
      await writeAudit({
        tenantId: actor.tenantId,
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'ANTIFRAUD_ORDER_CANCELLED',
        entityType: 'Order',
        entityId: String(updated.id),
        details: `Anulación antifraude pedido #${updated.id} (Mesa ${updated.tableCode}, estado previo ${currentStatus}, $${Math.round(updated.totalCents / 100)})${cancelAuth.viaSupervisorPin ? ` · Autorizado por supervisor ${cancelAuth.authorizedBy}` : ''}${cancelAuth.reason ? ` · Motivo: ${cancelAuth.reason}` : ''}.`,
      });
    }

    await evaluateKdsShieldForTenant(actor.tenantId);

    return updated;
  } catch (error) {
    if (error instanceof SupervisorPinRequiredError || error instanceof PlanRestrictionError) {
      throw error;
    }
    console.error('Database error transitioning order status:', error);
    throw new Error(
      error instanceof Error ? error.message : 'No se pudo actualizar el estado del pedido.',
      { cause: error },
    );
  }
}

export async function updateTableStatus(
  actor: { uid: string; email: string; role: StaffRole; tenantId: number },
  tableId: number,
  status: TableStatus,
) {
  if (actor.role === 'waiter') {
    await assertTenantFeature(actor.tenantId, 'waiterApp', 'App Mozos & Salón');
  } else {
    const ent = await getTenantEntitlements(actor.tenantId);
    if (ent.isSubscriptionBlocked) {
      throw new PlanRestrictionError(
        ent.blockReason || 'Tu suscripción no está activa.',
        'SUBSCRIPTION_EXPIRED',
        402,
      );
    }
  }
  try {
    const [updated] = await db
      .update(tables)
      .set({ status })
      .where(and(eq(tables.id, tableId), eq(tables.tenantId, actor.tenantId)))
      .returning();

    if (!updated) throw new Error('Mesa no encontrada en este restaurante.');

    await writeAudit({
      tenantId: actor.tenantId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'TABLE_STATUS_CHANGED',
      entityType: 'Table',
      entityId: String(updated.id),
      details: `Mesa ${updated.code} marcada como ${status}.`,
    });

    return updated;
  } catch (error) {
    if (error instanceof PlanRestrictionError) throw error;
    console.error('Database error updating table status:', error);
    throw new Error('No se pudo actualizar el estado de la mesa.', { cause: error });
  }
}

export async function resetTableSession(
  actor: { uid: string; email: string; role: StaffRole; tenantId: number },
  tableId: number,
) {
  if (actor.role === 'waiter') {
    await assertTenantFeature(actor.tenantId, 'waiterApp', 'App Mozos & Salón');
  } else {
    const ent = await getTenantEntitlements(actor.tenantId);
    if (ent.isSubscriptionBlocked) {
      throw new PlanRestrictionError(
        ent.blockReason || 'Tu suscripción no está activa.',
        'SUBSCRIPTION_EXPIRED',
        402,
      );
    }
  }
  try {
    const [existing] = await db
      .select()
      .from(tables)
      .where(and(eq(tables.id, tableId), eq(tables.tenantId, actor.tenantId)))
      .limit(1);

    if (!existing) throw new Error('Mesa no encontrada en este restaurante.');

    const now = new Date();
    const [updatedTable] = await db
      .update(tables)
      .set({
        status: 'available',
        mergedIntoTableId: null,
        sessionStartedAt: now,
      })
      .where(and(eq(tables.id, tableId), eq(tables.tenantId, actor.tenantId)))
      .returning();

    await db
      .update(tables)
      .set({ mergedIntoTableId: null })
      .where(and(eq(tables.tenantId, actor.tenantId), eq(tables.mergedIntoTableId, tableId)));

    const closedSessions = await db
      .update(qrSessions)
      .set({ isClosed: true, expiresAt: now })
      .where(
        and(
          eq(qrSessions.tenantId, actor.tenantId),
          eq(qrSessions.tableId, tableId),
          eq(qrSessions.isClosed, false),
        ),
      )
      .returning({ id: qrSessions.id });

    await db
      .update(tableRequests)
      .set({ status: 'resolved', resolvedAt: now })
      .where(
        and(
          eq(tableRequests.tenantId, actor.tenantId),
          eq(tableRequests.tableId, tableId),
          eq(tableRequests.status, 'pending'),
        ),
      );

    await writeAudit({
      tenantId: actor.tenantId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'TABLE_RESET',
      entityType: 'Table',
      entityId: String(updatedTable.id),
      details: `Mesa ${updatedTable.code} liberada y reseteada para nuevos clientes (historial conservado).`,
    });

    return {
      table: updatedTable,
      closedSessionIds: closedSessions.map((s) => s.id),
    };
  } catch (error) {
    if (error instanceof PlanRestrictionError) throw error;
    console.error('Database error resetting table:', error);
    throw new Error(
      error instanceof Error ? error.message : 'No se pudo resetear la mesa.',
      { cause: error },
    );
  }
}

export async function moveTableOrders(
  actor: { uid: string; email: string; role: StaffRole; tenantId: number },
  sourceTableId: number,
  targetTableId: number,
) {
  await assertTenantFeature(actor.tenantId, 'waiterApp', 'App Mozos & Salón');
  if (sourceTableId === targetTableId) {
    throw new Error('Elegí una mesa de destino diferente a la mesa de origen.');
  }

  const result = await db.transaction(async (tx) => {
    const [source] = await tx
      .select()
      .from(tables)
      .where(and(eq(tables.id, sourceTableId), eq(tables.tenantId, actor.tenantId)))
      .limit(1);
    const [target] = await tx
      .select()
      .from(tables)
      .where(and(eq(tables.id, targetTableId), eq(tables.tenantId, actor.tenantId)))
      .limit(1);

    if (!source || !target) {
      throw new Error('Mesa de origen o destino no encontrada.');
    }
    if (target.status === 'reserved') {
      throw new Error(`La mesa ${target.code} está reservada.`);
    }
    if (target.status !== 'available') {
      throw new Error(
        `La mesa ${target.code} ya se encuentra ocupada. Usá "Unir mesas" si querés agruparlas.`,
      );
    }

    const now = new Date();
    const activeOrders = await tx
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.tenantId, actor.tenantId),
          eq(orders.tableId, source.id),
          gte(orders.createdAt, source.sessionStartedAt),
        ),
      );

    if (activeOrders.length > 0) {
      await tx
        .update(orders)
        .set({
          tableId: target.id,
          tableCode: target.code,
          branchId: target.branchId,
          updatedAt: now,
        })
        .where(
          and(
            eq(orders.tenantId, actor.tenantId),
            inArray(
              orders.id,
              activeOrders.map((o) => o.id),
            ),
          ),
        );
    }

    const movedSessions = await tx
      .update(qrSessions)
      .set({
        tableId: target.id,
        tableCode: target.code,
        branchId: target.branchId,
      })
      .where(
        and(
          eq(qrSessions.tenantId, actor.tenantId),
          eq(qrSessions.tableId, source.id),
          eq(qrSessions.isClosed, false),
        ),
      )
      .returning({ id: qrSessions.id });

    await tx
      .update(tableRequests)
      .set({
        tableId: target.id,
        tableCode: target.code,
        branchId: target.branchId,
      })
      .where(
        and(
          eq(tableRequests.tenantId, actor.tenantId),
          eq(tableRequests.tableId, source.id),
          eq(tableRequests.status, 'pending'),
        ),
      );

    await tx
      .update(tables)
      .set({ mergedIntoTableId: target.id })
      .where(and(eq(tables.tenantId, actor.tenantId), eq(tables.mergedIntoTableId, source.id)));

    const targetNextStatus: TableStatus =
      source.status === 'attention_needed' ? 'attention_needed' : 'occupied';

    const [updatedSource] = await tx
      .update(tables)
      .set({ status: 'available', mergedIntoTableId: null, sessionStartedAt: now })
      .where(eq(tables.id, source.id))
      .returning();

    const [updatedTarget] = await tx
      .update(tables)
      .set({ status: targetNextStatus, sessionStartedAt: source.sessionStartedAt })
      .where(eq(tables.id, target.id))
      .returning();

    return {
      sourceTable: updatedSource,
      targetTable: updatedTarget,
      movedOrdersCount: activeOrders.length,
      movedQrSessionIds: movedSessions.map((s) => s.id),
    };
  });

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'TABLE_MOVED',
    entityType: 'Table',
    entityId: `${result.sourceTable.id}->${result.targetTable.id}`,
    details: `Mesa ${result.sourceTable.code} movida a Mesa ${result.targetTable.code} (${result.movedOrdersCount} pedidos trasladados).`,
  });

  return result;
}

export async function mergeTables(
  actor: { uid: string; email: string; role: StaffRole; tenantId: number },
  primaryTableId: number,
  secondaryTableIds: number[],
) {
  await assertTenantFeature(actor.tenantId, 'waiterApp', 'App Mozos & Salón');
  const cleanSecondaryIds = Array.from(
    new Set(secondaryTableIds.map(Number).filter((id) => Number.isInteger(id) && id > 0 && id !== primaryTableId)),
  );
  if (cleanSecondaryIds.length === 0) {
    throw new Error('Seleccioná al menos una mesa para unir con la mesa principal.');
  }

  const [primary] = await db
    .select()
    .from(tables)
    .where(and(eq(tables.id, primaryTableId), eq(tables.tenantId, actor.tenantId)))
    .limit(1);
  if (!primary) throw new Error('Mesa principal no encontrada.');
  if (primary.status === 'reserved') {
    throw new Error(`La mesa ${primary.code} está reservada.`);
  }
  if (primary.mergedIntoTableId) {
    throw new Error(`La mesa ${primary.code} ya está unida a otra mesa.`);
  }

  const secondaries = await db
    .select()
    .from(tables)
    .where(and(eq(tables.tenantId, actor.tenantId), inArray(tables.id, cleanSecondaryIds)));

  if (secondaries.length !== cleanSecondaryIds.length) {
    throw new Error('Alguna de las mesas seleccionadas no pertenece a este restaurante.');
  }
  for (const sec of secondaries) {
    if (sec.status === 'reserved') {
      throw new Error(`La mesa ${sec.code} está reservada y no puede unirse.`);
    }
  }

  const updatedTables = await db.transaction(async (tx) => {
    const out = [];
    for (const sec of secondaries) {
      const [u] = await tx
        .update(tables)
        .set({
          mergedIntoTableId: primary.id,
          status: sec.status === 'available' ? 'occupied' : sec.status,
        })
        .where(eq(tables.id, sec.id))
        .returning();
      out.push(u);
    }
    const [uPrimary] = await tx
      .update(tables)
      .set({ status: primary.status === 'available' ? 'occupied' : primary.status })
      .where(eq(tables.id, primary.id))
      .returning();
    out.unshift(uPrimary);
    return out;
  });

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'TABLES_MERGED',
    entityType: 'Table',
    entityId: String(primary.id),
    details: `Mesas ${secondaries.map((s) => s.code).join(', ')} unidas a mesa principal ${primary.code}.`,
  });

  return updatedTables;
}

export async function unmergeTable(
  actor: { uid: string; email: string; role: StaffRole; tenantId: number },
  tableId: number,
) {
  await assertTenantFeature(actor.tenantId, 'waiterApp', 'App Mozos & Salón');
  const [tbl] = await db
    .select()
    .from(tables)
    .where(and(eq(tables.id, tableId), eq(tables.tenantId, actor.tenantId)))
    .limit(1);
  if (!tbl) throw new Error('Mesa no encontrada.');

  const activeOrders = await db
    .select({ id: orders.id, status: orders.status })
    .from(orders)
    .where(
      and(
        eq(orders.tenantId, actor.tenantId),
        eq(orders.tableId, tableId),
        gte(orders.createdAt, tbl.sessionStartedAt),
      ),
    );
  const hasActiveOrders = activeOrders.some(
    (o) => !['Delivered', 'Rejected', 'Cancelled'].includes(o.status),
  );

  const [updated] = await db
    .update(tables)
    .set({
      mergedIntoTableId: null,
      status: hasActiveOrders ? 'occupied' : 'available',
    })
    .where(eq(tables.id, tbl.id))
    .returning();

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'TABLE_UNMERGED',
    entityType: 'Table',
    entityId: String(updated.id),
    details: `Mesa ${updated.code} separada de la unión de mesas.`,
  });

  return updated;
}

export async function createReservation(
  actor: { uid: string; email: string; tenantId: number },
  input: {
    tableId: number;
    customerName: string;
    customerPhone?: string;
    partySize: number;
    reservedFor: string;
    notes?: string;
  },
) {
  await assertTenantFeature(actor.tenantId, 'reservations', 'Gestión de Reservas');
  const customerName = input.customerName.trim();
  if (customerName.length < 2) {
    throw new Error('Ingresá el nombre de quien realiza la reserva.');
  }

  const partySize = Math.max(1, Math.min(40, Math.round(Number(input.partySize) || 2)));
  const reservedDate = new Date(input.reservedFor);
  if (Number.isNaN(reservedDate.getTime())) {
    throw new Error('Ingresá una fecha y hora válida para la reserva.');
  }

  const [table] = await db
    .select()
    .from(tables)
    .where(and(eq(tables.id, input.tableId), eq(tables.tenantId, actor.tenantId)))
    .limit(1);
  if (!table) {
    throw new Error('La mesa seleccionada no pertenece a este restaurante.');
  }

  const [reservation] = await db
    .insert(reservations)
    .values({
      tenantId: actor.tenantId,
      branchId: table.branchId,
      tableId: table.id,
      tableCode: table.code,
      customerName,
      customerPhone: (input.customerPhone || '').trim().slice(0, 50),
      partySize,
      reservedFor: reservedDate,
      status: 'confirmed',
      notes: (input.notes || '').trim().slice(0, 250),
      createdByEmail: actor.email,
    })
    .returning();

  const [updatedTable] = await db
    .update(tables)
    .set({ status: 'reserved' })
    .where(and(eq(tables.id, table.id), eq(tables.tenantId, actor.tenantId)))
    .returning();

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'RESERVATION_CREATED',
    entityType: 'Reservation',
    entityId: String(reservation.id),
    details: `Reserva #${reservation.id} para ${customerName} (${partySize}p) en Mesa ${table.code} · ${reservedDate.toLocaleString('es-AR')}.`,
  });

  return { reservation, table: updatedTable };
}

export async function updateReservationStatus(
  actor: { uid: string; email: string; role: StaffRole; tenantId: number },
  reservationId: number,
  targetStatus: ReservationStatus,
) {
  await assertTenantFeature(actor.tenantId, 'reservations', 'Gestión de Reservas');
  if (!['confirmed', 'seated', 'cancelled', 'completed'].includes(targetStatus)) {
    throw new Error('Estado de reserva inválido.');
  }

  const [existing] = await db
    .select()
    .from(reservations)
    .where(and(eq(reservations.id, reservationId), eq(reservations.tenantId, actor.tenantId)))
    .limit(1);

  if (!existing) {
    throw new Error('Reserva no encontrada en este restaurante.');
  }

  const [updated] = await db
    .update(reservations)
    .set({ status: targetStatus })
    .where(and(eq(reservations.id, reservationId), eq(reservations.tenantId, actor.tenantId)))
    .returning();

  const now = new Date();
  let updatedTable;
  let closedSessionIds: string[] = [];

  if (targetStatus === 'seated') {
    const [tbl] = await db
      .update(tables)
      .set({ status: 'occupied', sessionStartedAt: now })
      .where(and(eq(tables.id, existing.tableId), eq(tables.tenantId, actor.tenantId)))
      .returning();
    updatedTable = tbl;

    const closed = await db
      .update(qrSessions)
      .set({ isClosed: true, expiresAt: now })
      .where(
        and(
          eq(qrSessions.tenantId, actor.tenantId),
          eq(qrSessions.tableId, existing.tableId),
          eq(qrSessions.isClosed, false),
        ),
      )
      .returning({ id: qrSessions.id });
    closedSessionIds = closed.map((s) => s.id);
  } else if (targetStatus === 'confirmed') {
    const [tbl] = await db
      .update(tables)
      .set({ status: 'reserved' })
      .where(and(eq(tables.id, existing.tableId), eq(tables.tenantId, actor.tenantId)))
      .returning();
    updatedTable = tbl;
  } else {
    const otherConfirmed = await db
      .select({ id: reservations.id })
      .from(reservations)
      .where(
        and(
          eq(reservations.tenantId, actor.tenantId),
          eq(reservations.tableId, existing.tableId),
          eq(reservations.status, 'confirmed'),
        ),
      )
      .limit(1);

    if (otherConfirmed.length === 0) {
      const [tbl] = await db
        .update(tables)
        .set({ status: 'available' })
        .where(and(eq(tables.id, existing.tableId), eq(tables.tenantId, actor.tenantId)))
        .returning();
      updatedTable = tbl;
    } else {
      const [tbl] = await db
        .select()
        .from(tables)
        .where(eq(tables.id, existing.tableId))
        .limit(1);
      updatedTable = tbl;
    }
  }

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'RESERVATION_STATUS_CHANGED',
    entityType: 'Reservation',
    entityId: String(updated.id),
    details: `Reserva #${updated.id} (${updated.customerName}, Mesa ${updated.tableCode}) → ${targetStatus}.`,
  });

  return { reservation: updated, table: updatedTable, closedSessionIds };
}

export async function runReservationRemindersSweep(): Promise<{
  checked: number;
  sent: number;
}> {
  return { checked: 0, sent: 0 };
}

export async function createTableRequest(
  qrSessionId: string,
  type: TableRequestType,
  note = '',
) {
  if (!['call_waiter', 'request_bill'].includes(type)) {
    throw new Error('Tipo de solicitud inválido.');
  }

  const session = await getQRSessionById(qrSessionId);
  if (!session) {
    throw new Error('Sesión QR inválida o expirada.');
  }

  const [tenantRow] = await db
    .select({ status: tenants.status })
    .from(tenants)
    .where(eq(tenants.id, session.tenantId))
    .limit(1);
  if (!tenantRow || tenantRow.status !== 'active') {
    throw new Error('Este restaurante no se encuentra activo.');
  }

  await assertTenantFeature(
    session.tenantId,
    'tableRequestsQr',
    'Llamar al Mozo y Pedir Cuenta desde QR',
  );

  const [currentTable] = await db
    .select()
    .from(tables)
    .where(and(eq(tables.id, session.tableId), eq(tables.tenantId, session.tenantId)))
    .limit(1);

  if (!currentTable || currentTable.status === 'reserved') {
    throw new TableReservedError();
  }

  const existing = await db
    .select()
    .from(tableRequests)
    .where(
      and(
        eq(tableRequests.tenantId, session.tenantId),
        eq(tableRequests.tableId, session.tableId),
        eq(tableRequests.type, type),
        eq(tableRequests.status, 'pending'),
      ),
    )
    .limit(1);

  if (existing[0]) {
    return { request: existing[0], table: currentTable, deduplicated: true };
  }

  const [created] = await db
    .insert(tableRequests)
    .values({
      tenantId: session.tenantId,
      branchId: session.branchId,
      tableId: session.tableId,
      tableCode: session.tableCode,
      qrSessionId: session.id,
      type,
      status: 'pending',
      note: note.trim().slice(0, 160),
    })
    .returning();

  const [updatedTable] = await db
    .update(tables)
    .set({ status: 'attention_needed' })
    .where(and(eq(tables.id, session.tableId), eq(tables.tenantId, session.tenantId)))
    .returning();

  await writeAudit({
    tenantId: session.tenantId,
    actorUid: session.id,
    actorEmail: `Mesa ${session.tableCode} (QR)`,
    actorRole: 'diner_qr',
    action: type === 'call_waiter' ? 'WAITER_CALLED' : 'BILL_REQUESTED',
    entityType: 'TableRequest',
    entityId: String(created.id),
    details:
      type === 'call_waiter'
        ? `Mesa ${session.tableCode} llamó al mozo.`
        : `Mesa ${session.tableCode} pidió la cuenta.`,
  });

  await onTableActivityConfirmedForBrain({
    tenantId: session.tenantId,
    tableId: session.tableId,
    tableCode: session.tableCode,
    previousStatus: currentTable.status as TableStatus,
    nextStatus: 'attention_needed',
    triggerLabel: type === 'call_waiter' ? 'llamado al mozo por QR' : 'solicitud de cuenta por QR',
  });

  return { request: created, table: updatedTable, deduplicated: false };
}

export async function resolveTableRequest(
  actor: { uid: string; email: string; role: StaffRole; tenantId: number },
  requestId: number,
) {
  await assertTenantFeature(
    actor.tenantId,
    'tableRequestsQr',
    'Llamar Mozo & Pedir Cuenta desde QR',
  );
  if (actor.role === 'waiter') {
    await assertTenantFeature(actor.tenantId, 'waiterApp', 'App Mozos & Salón');
  }
  const [reqRow] = await db
    .select()
    .from(tableRequests)
    .where(and(eq(tableRequests.id, requestId), eq(tableRequests.tenantId, actor.tenantId)))
    .limit(1);

  if (!reqRow) throw new Error('Solicitud de mesa no encontrada.');

  const [resolved] = await db
    .update(tableRequests)
    .set({ status: 'resolved', resolvedAt: new Date() })
    .where(eq(tableRequests.id, reqRow.id))
    .returning();

  const remainingPending = await db
    .select({ id: tableRequests.id })
    .from(tableRequests)
    .where(
      and(
        eq(tableRequests.tenantId, actor.tenantId),
        eq(tableRequests.tableId, reqRow.tableId),
        eq(tableRequests.status, 'pending'),
      ),
    );

  let updatedTable;
  if (remainingPending.length === 0) {
    const activeOrders = await db
      .select({ id: orders.id, status: orders.status })
      .from(orders)
      .where(and(eq(orders.tenantId, actor.tenantId), eq(orders.tableId, reqRow.tableId)));
    const hasActive = activeOrders.some(
      (o) => !['Delivered', 'Rejected', 'Cancelled'].includes(o.status),
    );
    const [tbl] = await db
      .update(tables)
      .set({ status: hasActive ? 'occupied' : 'available' })
      .where(and(eq(tables.id, reqRow.tableId), eq(tables.tenantId, actor.tenantId)))
      .returning();
    updatedTable = tbl;
  } else {
    const [tbl] = await db
      .select()
      .from(tables)
      .where(eq(tables.id, reqRow.tableId))
      .limit(1);
    updatedTable = tbl;
  }

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'TABLE_REQUEST_RESOLVED',
    entityType: 'TableRequest',
    entityId: String(resolved.id),
    details: `Solicitud "${resolved.type}" de Mesa ${resolved.tableCode} atendida.`,
  });

  return { request: resolved, table: updatedTable };
}

export async function openOrResumeQRSession(qrToken: string) {
  try {
    const [table] = await db
      .select()
      .from(tables)
      .where(eq(tables.qrToken, qrToken))
      .limit(1);

    if (!table) {
      throw new Error('Código QR de mesa inválido o inexistente.');
    }

    const [tenant] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.id, table.tenantId))
      .limit(1);

    if (!tenant || tenant.status !== 'active') {
      throw new Error('Este restaurante no se encuentra activo.');
    }

    if (table.status === 'reserved') {
      throw new TableReservedError();
    }

    const [branch] = await db
      .select()
      .from(branches)
      .where(and(eq(branches.id, table.branchId), eq(branches.tenantId, tenant.id)))
      .limit(1);

    const [room] = await db
      .select()
      .from(diningRooms)
      .where(and(eq(diningRooms.id, table.diningRoomId), eq(diningRooms.tenantId, tenant.id)))
      .limit(1);

    const settings = await getSaasSettings();
    if (settings.maintenanceMode) {
      throw new Error(
        settings.maintenanceMessage || 'Sistema en mantenimiento programado. Volvemos en instantes.',
      );
    }

    const now = new Date();
    const existingSessions = await db
      .select()
      .from(qrSessions)
      .where(
        and(
          eq(qrSessions.tableId, table.id),
          eq(qrSessions.tenantId, tenant.id),
          eq(qrSessions.isClosed, false),
          gt(qrSessions.expiresAt, now),
        ),
      )
      .limit(1);

    let session = existingSessions[0];
    if (!session) {
      const ttlHours = Math.max(1, Math.min(48, settings.qrSessionTtlHours || 12));
      const [created] = await db
        .insert(qrSessions)
        .values({
          id: `qrs-${crypto.randomUUID()}`,
          token: table.qrToken,
          tenantId: tenant.id,
          branchId: table.branchId,
          tableId: table.id,
          tableCode: table.code,
          expiresAt: new Date(now.getTime() + ttlHours * 60 * 60_000),
          isClosed: false,
          messagesJson: [],
        })
        .returning();
      session = created;
    }

    const [
      tenantCategories,
      tenantProducts,
      tableOrders,
      pendingRequests,
      sessionQrPayments,
      [sessionFeedback],
      tenantPromos,
    ] = await Promise.all([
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
        .from(orders)
        .where(
          and(
            eq(orders.tenantId, tenant.id),
            eq(orders.tableId, table.id),
            eq(orders.qrSessionId, session.id),
            gte(orders.createdAt, table.sessionStartedAt),
          ),
        )
        .orderBy(desc(orders.id)),
      db
        .select()
        .from(tableRequests)
        .where(
          and(
            eq(tableRequests.tenantId, tenant.id),
            eq(tableRequests.tableId, table.id),
            eq(tableRequests.status, 'pending'),
          ),
        )
        .orderBy(desc(tableRequests.id)),
      db
        .select()
        .from(qrPaymentIntents)
        .where(
          and(eq(qrPaymentIntents.tenantId, tenant.id), eq(qrPaymentIntents.qrSessionId, session.id)),
        )
        .orderBy(desc(qrPaymentIntents.id))
        .limit(20),
      db
        .select()
        .from(guestFeedbacks)
        .where(eq(guestFeedbacks.qrSessionId, session.id))
        .limit(1),
      db
        .select()
        .from(promotions)
        .where(and(eq(promotions.tenantId, tenant.id), eq(promotions.isActive, true)))
        .orderBy(desc(promotions.id)),
    ]);

    const ent = await assertTenantFeature(tenant.id, 'qrMenu', 'Carta Digital QR');
    const liveFlashOffers = ent.plan.featuresJson.flashOffers
      ? await listActivePublicFlashOffersForTenant(tenant.id, {
          channel: 'dine_in',
          branchId: branch.id,
        })
      : [];

    const safeTenant = serializeSafeTenant(tenant);
    const maskedTenant = ent.plan.featuresJson.digitalPayments
      ? safeTenant
      : {
          ...safeTenant,
          mercadoPagoEnabled: false,
          mercadoPagoAccount: '',
          mercadoPagoLink: '',
          transferAlias: '',
          transferCbu: '',
          transferBankName: '',
        };

    const brainFloor = await onQrSessionOpenedForBrain({
      tenantId: tenant.id,
      tableId: table.id,
      tableCode: table.code,
      currentStatus: table.status as TableStatus,
    });
    const effectiveTable = brainFloor.statusChanged
      ? { ...table, status: brainFloor.tableStatus }
      : table;

    return {
      session,
      tenant: maskedTenant,
      branch,
      room,
      table: effectiveTable,
      categories: tenantCategories,
      products: tenantProducts,
      orders: tableOrders,
      tableRequests: ent.plan.featuresJson.tableRequestsQr ? pendingRequests : [],
      qrPayments: ent.plan.featuresJson.qrSelfCheckout ? sessionQrPayments : [],
      guestFeedback: ent.plan.featuresJson.guestFeedbackAndMaps ? sessionFeedback || null : null,
      promotions: ent.plan.featuresJson.promotionsAndCoupons
        ? tenantPromos.filter((p) => p.channel !== 'delivery')
        : [],
      flashOffers: liveFlashOffers,
      planMeta: {
        code: ent.plan.code,
        name: ent.plan.name,
        monthlyPriceCents: ent.plan.monthlyPriceCents,
        showSibericaBadge: ent.plan.monthlyPriceCents === 0,
        features: ent.plan.featuresJson,
      },
    };
  } catch (error) {
    if (error instanceof TableReservedError || error instanceof PlanRestrictionError) {
      throw error;
    }
    console.error('Database error opening QR session:', error);
    throw new Error(
      error instanceof Error ? error.message : 'No se pudo cargar la sesión QR.',
      { cause: error },
    );
  }
}

export async function getQRSessionById(qrSessionId: string) {
  try {
    const [session] = await db
      .select()
      .from(qrSessions)
      .where(
        and(
          eq(qrSessions.id, qrSessionId),
          eq(qrSessions.isClosed, false),
          gt(qrSessions.expiresAt, new Date()),
        ),
      )
      .limit(1);
    return session || null;
  } catch (error) {
    console.error('Database error reading QR session:', error);
    return null;
  }
}

export async function appendQRSessionMessages(
  qrSessionId: string,
  userText: string,
  assistantText: string,
  proposedItems: ChatMessageJson['proposedItems'],
): Promise<void> {
  try {
    const [session] = await db
      .select()
      .from(qrSessions)
      .where(eq(qrSessions.id, qrSessionId))
      .limit(1);
    if (!session) return;

    const nowIso = new Date().toISOString();
    const nextMessages: ChatMessageJson[] = [
      ...(session.messagesJson || []),
      {
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        role: 'user' as const,
        text: userText,
        createdAt: nowIso,
      },
      {
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        role: 'assistant' as const,
        text: assistantText,
        proposedItems,
        createdAt: nowIso,
      },
    ].slice(-40);

    await db
      .update(qrSessions)
      .set({ messagesJson: nextMessages })
      .where(eq(qrSessions.id, qrSessionId));
  } catch (error) {
    console.error('Database error appending chat messages:', error);
  }
}

export async function getPublicOrdersForSession(qrSessionId: string) {
  const session = await getQRSessionById(qrSessionId);
  if (!session) return [];
  try {
    const [tenantRow] = await db
      .select({ status: tenants.status })
      .from(tenants)
      .where(eq(tenants.id, session.tenantId))
      .limit(1);
    if (!tenantRow || tenantRow.status !== 'active') return [];

    return await db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.tenantId, session.tenantId),
          eq(orders.tableId, session.tableId),
          eq(orders.qrSessionId, session.id),
        ),
      )
      .orderBy(desc(orders.id));
  } catch (error) {
    console.error('Database error listing table orders:', error);
    throw new Error('Error consultando pedidos de la mesa.', { cause: error });
  }
}

export async function buildAuthoritativeOrderItems(
  tenantId: number,
  itemsInput: OrderItemInput[],
): Promise<{ authoritativeItems: OrderItemJson[]; orderTotalCents: number }> {
  const tenantProducts = await db
    .select()
    .from(products)
    .where(eq(products.tenantId, tenantId));

  const authoritativeItems: OrderItemJson[] = [];
  let orderTotalCents = 0;

  for (const rawItem of itemsInput) {
    const qty = Math.floor(Number(rawItem.quantity));
    if (!Number.isFinite(qty) || qty < 1 || qty > 25) {
      throw new Error('Cantidad inválida (permitido 1 a 25).');
    }
    const product = tenantProducts.find((p) => p.id === Number(rawItem.productId));
    if (!product) {
      throw new Error('Uno de los productos no pertenece a este restaurante.');
    }
    if (!product.isAvailable) {
      throw new Error(`El plato "${product.name}" ya no está disponible.`);
    }

    let unitPriceCents = product.priceCents;
    let variantName: string | null = null;
    if (product.variantsJson.length > 0) {
      const chosen =
        product.variantsJson.find((v) => v.id === rawItem.variantId) || product.variantsJson[0];
      unitPriceCents += chosen.priceDeltaCents;
      variantName = chosen.name;
    }

    const modifiersSummary: string[] = [];
    const chosenOptIds = Array.isArray(rawItem.modifierOptionIds)
      ? rawItem.modifierOptionIds
      : [];
    for (const grp of product.modifierGroupsJson) {
      const matched = grp.options.filter((opt) => chosenOptIds.includes(opt.id));
      if (grp.required && matched.length === 0 && grp.options[0]) {
        unitPriceCents += grp.options[0].priceDeltaCents;
        modifiersSummary.push(grp.options[0].name);
      } else {
        for (const opt of matched) {
          unitPriceCents += opt.priceDeltaCents;
          modifiersSummary.push(opt.name);
        }
      }
    }

    const comboSummary: string[] = [];
    const comboProductIds: number[] = [];
    const comboGroups = Array.isArray(product.comboGroupsJson) ? product.comboGroupsJson : [];
    const chosenComboOptIds = Array.isArray(rawItem.comboOptionIds) ? rawItem.comboOptionIds : [];
    if (product.isCombo && comboGroups.length > 0) {
      for (const grp of comboGroups) {
        let matched = grp.options.filter((opt) => chosenComboOptIds.includes(opt.id));
        if (grp.required && matched.length === 0 && grp.options[0]) {
          matched = [grp.options[0]];
        }
        const maxSelect = Math.max(1, Number(grp.maxSelect || 1));
        if (matched.length > maxSelect) {
          throw new Error(`Elegí hasta ${maxSelect} opción(es) en "${grp.name}".`);
        }
        for (const opt of matched) {
          const compProd = tenantProducts.find((p) => p.id === Number(opt.productId));
          if (!compProd || !compProd.isAvailable) {
            throw new Error(
              `El componente "${opt.productName || 'seleccionado'}" del combo "${product.name}" no está disponible.`,
            );
          }
          unitPriceCents += Math.max(0, Number(opt.extraPriceCents || 0));
          comboSummary.push(`${grp.name}: ${opt.productName || compProd.name}`);
          comboProductIds.push(compProd.id);
        }
      }
    }

    if (unitPriceCents < 0) unitPriceCents = 0;
    const lineTotalCents = unitPriceCents * qty;
    orderTotalCents += lineTotalCents;

    authoritativeItems.push({
      id: `oi-${crypto.randomUUID().slice(0, 8)}`,
      productId: product.id,
      productName: product.name,
      station: product.station === 'bar' ? 'bar' : 'kitchen',
      unitPriceCents,
      variantName,
      modifiersSummary,
      ...(comboSummary.length > 0 ? { comboSummary } : {}),
      ...(comboProductIds.length > 0 ? { comboProductIds } : {}),
      quantity: qty,
      lineTotalCents,
      notes: (rawItem.notes || '').trim().slice(0, 200),
    });
  }

  return { authoritativeItems, orderTotalCents };
}

export async function createOrderFromQR(
  qrSessionId: string,
  idempotencyKey: string,
  itemsInput: OrderItemInput[],
  customerNotes: string,
  promoCodeInput?: string,
) {
  const session = await getQRSessionById(qrSessionId);
  if (!session) {
    throw new Error('Sesión QR inválida o expirada. Escaneá el código de tu mesa nuevamente.');
  }

  const cleanKey = idempotencyKey.trim();
  if (!cleanKey) throw new Error('Falta clave de idempotencia del pedido.');
  if (!Array.isArray(itemsInput) || itemsInput.length === 0) {
    throw new Error('El carrito está vacío.');
  }

  const settings = await getSaasSettings();
  if (settings.maintenanceMode) {
    throw new Error(settings.maintenanceMessage);
  }
  const totalRequestedUnits = itemsInput.reduce(
    (sum, it) => sum + Math.max(0, Math.floor(Number(it.quantity) || 0)),
    0,
  );
  if (totalRequestedUnits > settings.maxOrderItemsPerSubmit) {
    throw new Error(
      `Máximo permitido por pedido: ${settings.maxOrderItemsPerSubmit} ítems.`,
    );
  }

  try {
    const [tenant] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.id, session.tenantId))
      .limit(1);
    if (!tenant || tenant.status !== 'active') {
      throw new Error('Este restaurante no está activo para recibir pedidos.');
    }
    const ent = await assertTenantFeature(session.tenantId, 'qrMenu', 'Carta Digital QR');

    const [currentTable] = await db
      .select()
      .from(tables)
      .where(and(eq(tables.id, session.tableId), eq(tables.tenantId, session.tenantId)))
      .limit(1);
    if (!currentTable || currentTable.status === 'reserved') {
      throw new TableReservedError();
    }

    const existing = await db
      .select()
      .from(orders)
      .where(and(eq(orders.tenantId, session.tenantId), eq(orders.idempotencyKey, cleanKey)))
      .limit(1);
    if (existing[0]) {
      return { order: existing[0], deduplicated: true };
    }

    const { authoritativeItems, orderTotalCents } = await buildAuthoritativeOrderItems(
      session.tenantId,
      itemsInput,
    );

    if (!ent.plan.featuresJson.promotionsAndCoupons && promoCodeInput && promoCodeInput.trim()) {
      throw new PlanRestrictionError(
        `Los cupones promocionales no están incluidos en el plan ${ent.plan.name}.`,
        'PLAN_UPGRADE_REQUIRED',
        403,
      );
    }

    let flashDiscountCents = 0;
    let flashLabel = '';
    if (ent.plan.featuresJson.flashOffers) {
      const flashRes = await applyAndClaimFlashOffersForOrder({
        tenantId: session.tenantId,
        branchId: session.branchId,
        channel: 'dine_in',
        items: authoritativeItems,
      });
      flashDiscountCents = flashRes.discountCents;
      flashLabel = flashRes.summaryLabel;
    }

    const subtotalAfterFlashCents = Math.max(0, orderTotalCents - flashDiscountCents);

    let promoResult: ReturnType<typeof resolveBestPromotion> = {
      matchedPromo: null,
      discountCents: 0,
      freeDelivery: false,
      appliedLabel: '',
    };
    if (ent.plan.featuresJson.promotionsAndCoupons) {
      const activePromos = await db
        .select()
        .from(promotions)
        .where(and(eq(promotions.tenantId, session.tenantId), eq(promotions.isActive, true)));

      promoResult = resolveBestPromotion({
        activePromos,
        targetChannel: 'dine_in',
        subtotalCents: subtotalAfterFlashCents,
        items: authoritativeItems,
        promoCode: promoCodeInput,
      });

      if (promoResult.matchedPromo) {
        await db
          .update(promotions)
          .set({ usageCount: promoResult.matchedPromo.usageCount + 1 })
          .where(eq(promotions.id, promoResult.matchedPromo.id));
      }
    }

    const discountCents = Math.min(orderTotalCents, flashDiscountCents + promoResult.discountCents);
    const appliedPromoCode = [flashLabel, promoResult.appliedLabel]
      .filter(Boolean)
      .join(' + ')
      .slice(0, 80);
    const finalTotalCents = Math.max(0, orderTotalCents - discountCents);

    const [created] = await db
      .insert(orders)
      .values({
        tenantId: session.tenantId,
        branchId: session.branchId,
        tableId: session.tableId,
        tableCode: session.tableCode,
        qrSessionId: session.id,
        idempotencyKey: cleanKey,
        orderChannel: 'dine_in',
        discountCents,
        promoCode: appliedPromoCode,
        status: 'Received',
        paymentStatus: 'unpaid',
        itemsJson: authoritativeItems,
        totalCents: finalTotalCents,
        customerNotes: customerNotes.trim().slice(0, 250),
      })
      .returning();

    const [updatedTable] = await db
      .update(tables)
      .set({ status: 'occupied' })
      .where(and(eq(tables.id, session.tableId), eq(tables.tenantId, session.tenantId)))
      .returning();

    await writeAudit({
      tenantId: session.tenantId,
      actorUid: session.id,
      actorEmail: `Mesa ${session.tableCode} (QR)`,
      actorRole: 'diner_qr',
      action: 'ORDER_CREATED',
      entityType: 'Order',
      entityId: String(created.id),
      details: `Pedido #${created.id} creado desde QR (${authoritativeItems.length} ítems).`,
    });

    await onTableActivityConfirmedForBrain({
      tenantId: session.tenantId,
      tableId: session.tableId,
      tableCode: session.tableCode,
      previousStatus: currentTable.status as TableStatus,
      nextStatus: 'occupied',
      triggerLabel: `pedido QR #${created.id}`,
    });
    await evaluateKdsShieldForTenant(session.tenantId);

    return { order: created, table: updatedTable, deduplicated: false };
  } catch (error) {
    if (error instanceof TableReservedError || error instanceof PlanRestrictionError) {
      throw error;
    }
    console.error('Database error creating order:', error);
    throw new Error(
      error instanceof Error ? error.message : 'No se pudo procesar el pedido.',
      { cause: error },
    );
  }
}

export async function createManualOrder(
  actor: { uid: string; email: string; role: StaffRole; tenantId: number },
  input: {
    tableId?: number | null;
    isCounter?: boolean;
    items: OrderItemInput[];
    customerNotes?: string;
    autoAccept?: boolean;
    promoCode?: string;
    idempotencyKey?: string;
  },
) {
  const ent = await assertTenantFeature(
    actor.tenantId,
    'waiterApp',
    'App Mozos & Salón (Pedidos Manuales)',
  );
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error('Agregá al menos un plato para crear el pedido.');
  }

  const cleanIdempotencyKey =
    typeof input.idempotencyKey === 'string' && input.idempotencyKey.trim().length > 0
      ? input.idempotencyKey.trim().slice(0, 120)
      : `manual-${crypto.randomUUID()}`;

  if (typeof input.idempotencyKey === 'string' && input.idempotencyKey.trim().length > 0) {
    const [existingOrder] = await db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.tenantId, actor.tenantId),
          eq(orders.idempotencyKey, cleanIdempotencyKey),
        ),
      )
      .limit(1);
    if (existingOrder) {
      const [existingTable] = await db
        .select()
        .from(tables)
        .where(and(eq(tables.id, existingOrder.tableId), eq(tables.tenantId, actor.tenantId)))
        .limit(1);
      return { order: existingOrder, table: existingTable || null, deduplicated: true };
    }
  }

  let targetTable: typeof tables.$inferSelect | undefined;
  const isCounter = Boolean(input.isCounter) || !input.tableId;

  if (isCounter) {
    const [existingCounter] = await db
      .select()
      .from(tables)
      .where(and(eq(tables.tenantId, actor.tenantId), eq(tables.code, 'MOSTRADOR')))
      .limit(1);

    if (existingCounter) {
      targetTable = existingCounter;
    } else {
      const [firstRoom] = await db
        .select()
        .from(diningRooms)
        .where(eq(diningRooms.tenantId, actor.tenantId))
        .orderBy(asc(diningRooms.id))
        .limit(1);

      let roomId = firstRoom?.id;
      let branchId = firstRoom?.branchId;
      if (!roomId || !branchId) {
        const [firstBranch] = await db
          .select()
          .from(branches)
          .where(eq(branches.tenantId, actor.tenantId))
          .orderBy(asc(branches.id))
          .limit(1);
        if (!firstBranch) throw new Error('El restaurante no tiene sucursales configuradas.');
        const [createdRoom] = await db
          .insert(diningRooms)
          .values({ tenantId: actor.tenantId, branchId: firstBranch.id, name: 'Mostrador' })
          .returning();
        roomId = createdRoom.id;
        branchId = firstBranch.id;
      }

      const [createdCounter] = await db
        .insert(tables)
        .values({
          tenantId: actor.tenantId,
          branchId,
          diningRoomId: roomId,
          code: 'MOSTRADOR',
          seats: 1,
          qrToken: `qr-${actor.tenantId}-mostrador-${crypto.randomUUID().slice(0, 6)}`,
          status: 'available',
        })
        .returning();
      targetTable = createdCounter;
    }
  } else {
    const [found] = await db
      .select()
      .from(tables)
      .where(and(eq(tables.id, Number(input.tableId)), eq(tables.tenantId, actor.tenantId)))
      .limit(1);
    if (!found) throw new Error('Mesa no encontrada en este restaurante.');
    if (found.status === 'reserved') {
      throw new Error(
        `La mesa ${found.code} está reservada. Sentá la reserva antes de cargar un pedido.`,
      );
    }
    targetTable = found;
  }

  const { authoritativeItems, orderTotalCents } = await buildAuthoritativeOrderItems(
    actor.tenantId,
    input.items,
  );

  let flashDiscountCents = 0;
  let flashLabel = '';
  if (ent.plan.featuresJson.flashOffers) {
    const flashRes = await applyAndClaimFlashOffersForOrder({
      tenantId: actor.tenantId,
      branchId: targetTable.branchId,
      channel: 'dine_in',
      items: authoritativeItems,
    });
    flashDiscountCents = flashRes.discountCents;
    flashLabel = flashRes.summaryLabel;
  }

  const subtotalAfterFlashCents = Math.max(0, orderTotalCents - flashDiscountCents);

  let promoResult: ReturnType<typeof resolveBestPromotion> = {
    matchedPromo: null,
    discountCents: 0,
    freeDelivery: false,
    appliedLabel: '',
  };
  if (ent.plan.featuresJson.promotionsAndCoupons) {
    const activePromos = await db
      .select()
      .from(promotions)
      .where(and(eq(promotions.tenantId, actor.tenantId), eq(promotions.isActive, true)));

    promoResult = resolveBestPromotion({
      activePromos,
      targetChannel: 'dine_in',
      subtotalCents: subtotalAfterFlashCents,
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

  const discountCents = Math.min(orderTotalCents, flashDiscountCents + promoResult.discountCents);
  const appliedPromoCode = [flashLabel, promoResult.appliedLabel]
    .filter(Boolean)
    .join(' + ')
    .slice(0, 80);
  const finalTotalCents = Math.max(0, orderTotalCents - discountCents);

  const now = new Date();
  const existingSessions = await db
    .select()
    .from(qrSessions)
    .where(
      and(
        eq(qrSessions.tenantId, actor.tenantId),
        eq(qrSessions.tableId, targetTable.id),
        eq(qrSessions.isClosed, false),
        gt(qrSessions.expiresAt, now),
      ),
    )
    .limit(1);

  let session = existingSessions[0];
  if (!session) {
    const [createdSess] = await db
      .insert(qrSessions)
      .values({
        id: `qrs-${crypto.randomUUID()}`,
        token: targetTable.qrToken,
        tenantId: actor.tenantId,
        branchId: targetTable.branchId,
        tableId: targetTable.id,
        tableCode: targetTable.code,
        expiresAt: new Date(now.getTime() + 12 * 60 * 60_000),
        isClosed: false,
        messagesJson: [],
      })
      .returning();
    session = createdSess;
  }

  const initialStatus: OrderStatus = input.autoAccept !== false ? 'Accepted' : 'Received';
  const { ord: createdOrder, stockSync } = await db.transaction(async (tx) => {
    const [ord] = await tx
      .insert(orders)
      .values({
        tenantId: actor.tenantId,
        branchId: targetTable.branchId,
        tableId: targetTable.id,
        tableCode: targetTable.code,
        qrSessionId: session.id,
        idempotencyKey: cleanIdempotencyKey,
        orderChannel: 'dine_in',
        discountCents,
        promoCode: appliedPromoCode,
        status: initialStatus,
        paymentStatus: 'unpaid',
        itemsJson: authoritativeItems,
        totalCents: finalTotalCents,
        customerNotes: (input.customerNotes || '').trim().slice(0, 250),
      })
      .returning();

    let syncRes = { pausedProductIds: [] as number[], restoredProductIds: [] as number[] };
    if (initialStatus === 'Accepted') {
      syncRes = await adjustOrderInventory(
        tx,
        actor.tenantId,
        ord.id,
        ord.itemsJson || [],
        'deduct',
        actor.email,
      );
    }
    return { ord, stockSync: syncRes };
  });

  if (stockSync.pausedProductIds.length > 0 || stockSync.restoredProductIds.length > 0) {
    await invalidateTenantMenuCache(actor.tenantId);
  }

  let updatedTable = targetTable;
  if (!isCounter && (targetTable.status === 'available' || targetTable.status === 'browsing')) {
    const [u] = await db
      .update(tables)
      .set({ status: 'occupied', browsingStartedAt: null })
      .where(and(eq(tables.id, targetTable.id), eq(tables.tenantId, actor.tenantId)))
      .returning();
    if (u) updatedTable = u;
  }

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'MANUAL_ORDER_CREATED',
    entityType: 'Order',
    entityId: String(createdOrder.id),
    details: `Pedido manual #${createdOrder.id} (${targetTable.code === 'MOSTRADOR' ? 'Mostrador / Take-away' : `Mesa ${targetTable.code}`}, ${initialStatus}): $${Math.round(finalTotalCents / 100)}${promoResult.appliedLabel ? ` (Promo ${promoResult.appliedLabel})` : ''}.`,
  });

  if (!isCounter) {
    await onTableActivityConfirmedForBrain({
      tenantId: actor.tenantId,
      tableId: targetTable.id,
      tableCode: targetTable.code,
      previousStatus: targetTable.status as TableStatus,
      nextStatus: 'occupied',
      triggerLabel: `pedido manual #${createdOrder.id}`,
    });
  }
  await evaluateKdsShieldForTenant(actor.tenantId);

  return { order: createdOrder, table: updatedTable, deduplicated: false };
}

export async function editOrderItems(
  actor: { uid: string; email: string; role: StaffRole; tenantId: number },
  orderId: number,
  itemsInput: OrderItemInput[],
  customerNotes?: string,
  authOpts?: { supervisorPin?: string; reason?: string },
) {
  await assertTenantFeature(actor.tenantId, 'waiterApp', 'App Mozos & Salón');
  if (!Array.isArray(itemsInput) || itemsInput.length === 0) {
    throw new Error('Un pedido activo debe tener al menos 1 ítem. Para anularlo completo, usá Cancelar.');
  }

  const [existing] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.tenantId, actor.tenantId)))
    .limit(1);

  if (!existing) throw new Error('Pedido no encontrado en este restaurante.');
  if (existing.paymentStatus === 'paid') {
    throw new Error('No se puede editar un pedido que ya fue cobrado/facturado.');
  }
  if (!['Received', 'Accepted', 'InPreparation'].includes(existing.status)) {
    throw new Error(
      `El pedido #${existing.id} ya está en estado "${existing.status}" y no admite edición de ítems.`,
    );
  }

  const { authoritativeItems, orderTotalCents } = await buildAuthoritativeOrderItems(
    actor.tenantId,
    itemsInput,
  );

  let editAuth: { authorizedBy: string; viaSupervisorPin: boolean; reason: string } | null = null;
  if (['Accepted', 'InPreparation'].includes(existing.status)) {
    const oldCounts = new Map<number, number>();
    let oldTotalUnits = 0;
    for (const oldItem of existing.itemsJson || []) {
      oldCounts.set(oldItem.productId, (oldCounts.get(oldItem.productId) || 0) + oldItem.quantity);
      oldTotalUnits += oldItem.quantity;
    }
    const newCounts = new Map<number, number>();
    let newTotalUnits = 0;
    for (const newItem of authoritativeItems) {
      newCounts.set(newItem.productId, (newCounts.get(newItem.productId) || 0) + newItem.quantity);
      newTotalUnits += newItem.quantity;
    }
    let anyProductReduced = false;
    for (const [pid, oldQ] of oldCounts.entries()) {
      if ((newCounts.get(pid) || 0) < oldQ) {
        anyProductReduced = true;
        break;
      }
    }

    const isReduction =
      orderTotalCents < existing.totalCents || newTotalUnits < oldTotalUnits || anyProductReduced;

    if (isReduction) {
      editAuth = await authorizeSensitiveOperation({
        tenantId: actor.tenantId,
        actorEmail: actor.email,
        actorRole: actor.role,
        operation: 'edit_accepted_order',
        supervisorPin: authOpts?.supervisorPin,
        reason: authOpts?.reason,
      });
    }
  }

  const [updated] = await db
    .update(orders)
    .set({
      itemsJson: authoritativeItems,
      totalCents: orderTotalCents,
      customerNotes:
        customerNotes !== undefined
          ? customerNotes.trim().slice(0, 250)
          : existing.customerNotes,
      updatedAt: new Date(),
    })
    .where(and(eq(orders.id, orderId), eq(orders.tenantId, actor.tenantId)))
    .returning();

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'ORDER_ITEMS_EDITED',
    entityType: 'Order',
    entityId: String(updated.id),
    details: `Pedido #${updated.id} (${updated.tableCode}) editado: $${Math.round(existing.totalCents / 100)} → $${Math.round(updated.totalCents / 100)} (${authoritativeItems.length} líneas).${editAuth?.viaSupervisorPin ? ` Autorizado con PIN de ${editAuth.authorizedBy} (motivo: ${editAuth.reason}).` : ''}`,
  });

  if (editAuth?.viaSupervisorPin) {
    await writeAudit({
      tenantId: actor.tenantId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'ANTIFRAUD_ORDER_EDITED',
      entityType: 'Order',
      entityId: String(updated.id),
      details: `Reducción de ítems en pedido en curso #${updated.id} autorizada por ${editAuth.authorizedBy}. Motivo: ${editAuth.reason}`,
    });
  }

  return updated;
}

export async function markOrderPaidBasic(
  actor: { uid: string; email: string; role: StaffRole; tenantId: number },
  orderId: number,
  paymentStatus: 'paid' | 'unpaid',
) {
  const ent = await getTenantEntitlements(actor.tenantId);
  if (ent.isSubscriptionBlocked) {
    throw new PlanRestrictionError(
      ent.blockReason || 'Tu suscripción no está activa.',
      'SUBSCRIPTION_EXPIRED',
      402,
    );
  }

  const [updated] = await db
    .update(orders)
    .set({ paymentStatus, updatedAt: new Date() })
    .where(and(eq(orders.id, orderId), eq(orders.tenantId, actor.tenantId)))
    .returning();

  if (!updated) throw new Error('Pedido no encontrado en este restaurante.');

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: paymentStatus === 'paid' ? 'ORDER_MARKED_PAID_BASIC' : 'ORDER_MARKED_UNPAID_BASIC',
    entityType: 'Order',
    entityId: String(updated.id),
    details: `Pedido #${updated.id} (Mesa ${updated.tableCode}) marcado como ${paymentStatus === 'paid' ? 'Cobrado' : 'Pendiente de cobro'}.`,
  });

  return updated;
}
