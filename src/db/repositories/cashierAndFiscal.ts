import { and, asc, desc, eq, gt, inArray, ne } from 'drizzle-orm';
import {
  requestAfipCae,
  testAfipConnection,
  validatePemPair,
  type AfipEnvironment,
} from '../../../server/afip.ts';
import { decryptSecret, encryptSecret } from '../../../server/cryptoSecrets.ts';
import { dispatchTransactionalEmail } from '../../../server/messaging.ts';
import { cacheGetJson, cacheSetJson } from '../../../server/redisCache.ts';
import { createPool, db } from '../index.ts';
import { runWithTenantRls } from '../rls.ts';
import {
  branches,
  cashMovements,
  cashRegisters,
  fiscalClosures,
  fiscalConfigs,
  invoices,
  orders,
  tenants,
  type CashDenominationJson,
  type InvoicePaymentPartJson,
} from '../schema.ts';
import { PAYMENT_METHOD_LABELS } from '../../types.ts';
import { authorizeSensitiveOperation } from './authAndStaff.ts';
import { isDemoSandboxSlug } from './demoSandbox.ts';
import { assertTenantFeature, getTenantEntitlements } from './plansAndEntitlements.ts';
import {
  PlanRestrictionError,
  serializeSafeFiscalConfig,
  writeAudit,
  type FiscalEmissionMode,
  type InvoiceType,
  type PaymentMethod,
  type StaffRole,
  type TaxCondition,
} from './shared.ts';

function buildDefaultFiscalConfig(tenantId: number, tenantName: string) {
  return {
    tenantId,
    legalName: tenantName || 'Restaurante',
    cuit: '',
    taxCondition: 'Responsable Inscripto' as TaxCondition,
    pointOfSale: '0001',
    emissionMode: 'electronic_wsfe' as FiscalEmissionMode,
    iibb: '',
    activityStartDate: '',
    defaultVatRate: 21,
    allowInvoiceWithoutOpenRegister: false,
    afipEnvironment: 'homologacion' as AfipEnvironment,
    hasAfipCertificate: false,
    hasAfipPrivateKey: false,
    afipWsaaExpiresAt: null,
  };
}

function getMissingArcaParameters(
  fiscalRow: typeof fiscalConfigs.$inferSelect | undefined,
): string[] {
  const missing: string[] = [];
  const cuitDigits = String(fiscalRow?.cuit || '').replace(/\D/g, '');
  const certPem = String(fiscalRow?.afipCertificatePem || '').trim();
  const keyPem = decryptSecret(fiscalRow?.afipPrivateKeyPem || '').trim();
  if (cuitDigits.length !== 11) missing.push('CUIT de 11 dígitos');
  if (!certPem) missing.push('certificado digital (.crt)');
  if (!keyPem) missing.push('clave privada (.key)');
  return missing;
}

export async function upsertFiscalConfig(
  actor: { uid: string; email: string; tenantId: number },
  input: {
    legalName: string;
    cuit: string;
    taxCondition: TaxCondition;
    pointOfSale: string;
    emissionMode: FiscalEmissionMode;
    iibb?: string;
    activityStartDate?: string;
    defaultVatRate: number;
    allowInvoiceWithoutOpenRegister?: boolean;
    afipEnvironment?: 'homologacion' | 'produccion';
    afipCertificatePem?: string;
    afipPrivateKeyPem?: string;
    clearAfipCredentials?: boolean;
  },
) {
  await assertTenantFeature(actor.tenantId, 'cashAndBilling', 'Caja Registradora y Facturación');
  const posNum = Number(String(input.pointOfSale || '1').replace(/\D/g, ''));
  const pointOfSale = String(Math.max(1, Math.min(9999, posNum || 1))).padStart(4, '0');
  const vatRate = [0, 10, 10.5, 21, 27].includes(Number(input.defaultVatRate))
    ? Math.round(Number(input.defaultVatRate))
    : 21;
  const allowExpress = Boolean(input.allowInvoiceWithoutOpenRegister);
  const afipEnvironment: AfipEnvironment =
    input.afipEnvironment === 'produccion' ? 'produccion' : 'homologacion';
  const normalizedEmissionMode: FiscalEmissionMode =
    input.emissionMode === 'internal' ? 'internal' : 'electronic_wsfe';

  const [existing] = await db
    .select()
    .from(fiscalConfigs)
    .where(eq(fiscalConfigs.tenantId, actor.tenantId))
    .limit(1);

  const [tenantRow] = await db
    .select({ slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.id, actor.tenantId))
    .limit(1);

  if (
    tenantRow &&
    isDemoSandboxSlug(tenantRow.slug) &&
    (input.clearAfipCredentials ||
      (typeof input.afipCertificatePem === 'string' && input.afipCertificatePem.trim().length > 0) ||
      (typeof input.afipPrivateKeyPem === 'string' && input.afipPrivateKeyPem.trim().length > 0))
  ) {
    throw new Error(
      'En la demo en vivo podés operar con Ticket X; los certificados AFIP reales se cargan al crear tu cuenta.',
    );
  }

  let nextCert = existing?.afipCertificatePem || '';
  let nextKey = decryptSecret(existing?.afipPrivateKeyPem);
  let resetWsaa = false;

  if (input.clearAfipCredentials) {
    nextCert = '';
    nextKey = '';
    resetWsaa = true;
  } else {
    const incomingCert = typeof input.afipCertificatePem === 'string' ? input.afipCertificatePem.trim() : '';
    const incomingKey = typeof input.afipPrivateKeyPem === 'string' ? input.afipPrivateKeyPem.trim() : '';
    if (incomingCert || incomingKey) {
      const candidateCert = incomingCert || nextCert;
      const candidateKey = incomingKey || nextKey;
      validatePemPair(candidateCert, candidateKey);
      nextCert = candidateCert;
      nextKey = candidateKey;
      resetWsaa = true;
    }
  }
  if (existing && existing.afipEnvironment !== afipEnvironment) {
    resetWsaa = true;
  }

  const encryptedKey = encryptSecret(nextKey);
  const preservedToken = resetWsaa ? '' : encryptSecret(decryptSecret(existing?.afipWsaaToken));
  const preservedSign = resetWsaa ? '' : encryptSecret(decryptSecret(existing?.afipWsaaSign));

  const [saved] = await db
    .insert(fiscalConfigs)
    .values({
      tenantId: actor.tenantId,
      legalName: input.legalName.trim(),
      cuit: input.cuit.trim(),
      taxCondition: input.taxCondition || 'Responsable Inscripto',
      pointOfSale,
      emissionMode: normalizedEmissionMode,
      iibb: (input.iibb || '').trim(),
      activityStartDate: (input.activityStartDate || '').trim(),
      defaultVatRate: vatRate,
      allowInvoiceWithoutOpenRegister: allowExpress,
      afipEnvironment,
      afipCertificatePem: nextCert,
      afipPrivateKeyPem: encryptedKey,
      afipWsaaToken: preservedToken,
      afipWsaaSign: preservedSign,
      afipWsaaExpiresAt: resetWsaa ? null : existing?.afipWsaaExpiresAt || null,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [fiscalConfigs.tenantId],
      set: {
        legalName: input.legalName.trim(),
        cuit: input.cuit.trim(),
        taxCondition: input.taxCondition || 'Responsable Inscripto',
        pointOfSale,
        emissionMode: normalizedEmissionMode,
        iibb: (input.iibb || '').trim(),
        activityStartDate: (input.activityStartDate || '').trim(),
        defaultVatRate: vatRate,
        allowInvoiceWithoutOpenRegister: allowExpress,
        afipEnvironment,
        afipCertificatePem: nextCert,
        afipPrivateKeyPem: encryptedKey,
        ...(resetWsaa
          ? { afipWsaaToken: '', afipWsaaSign: '', afipWsaaExpiresAt: null }
          : {}),
        updatedAt: new Date(),
      },
    })
    .returning();

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'FISCAL_CONFIG_UPDATED',
    entityType: 'FiscalConfig',
    entityId: String(saved.id),
    details: `Datos fiscales actualizados: PV ${saved.pointOfSale} (${saved.taxCondition}, CUIT ${saved.cuit || 'pendiente'}, ARCA ${saved.afipEnvironment}${nextCert ? ', cert. X.509 cargado' : ''}${allowExpress ? ', modo expreso sin caja' : ''}).`,
  });

  return serializeSafeFiscalConfig(saved);
}

export async function runAfipConnectionTest(actor: { uid: string; email: string; tenantId: number }) {
  const fiscalRow = await runWithTenantRls(createPool(), actor.tenantId, async () => {
    await assertTenantFeature(actor.tenantId, 'cashAndBilling', 'Caja Registradora y Facturación');
    const [row] = await db
      .select()
      .from(fiscalConfigs)
      .where(eq(fiscalConfigs.tenantId, actor.tenantId))
      .limit(1);
    return row;
  });

  if (!fiscalRow) {
    throw new Error('Guardá primero la configuración fiscal del restaurante antes de probar ARCA.');
  }

  const env: AfipEnvironment =
    fiscalRow.afipEnvironment === 'produccion' ? 'produccion' : 'homologacion';

  const result = await testAfipConnection({
    environment: env,
    cuit: fiscalRow.cuit,
    pointOfSale: fiscalRow.pointOfSale,
    certPem: fiscalRow.afipCertificatePem,
    keyPem: decryptSecret(fiscalRow.afipPrivateKeyPem),
    cachedToken: decryptSecret(fiscalRow.afipWsaaToken),
    cachedSign: decryptSecret(fiscalRow.afipWsaaSign),
    cachedExpiresAt: fiscalRow.afipWsaaExpiresAt,
  });

  if (result.credentials?.refreshed) {
    const refreshed = result.credentials;
    await runWithTenantRls(createPool(), actor.tenantId, async () => {
      await db
        .update(fiscalConfigs)
        .set({
          afipWsaaToken: encryptSecret(refreshed.token),
          afipWsaaSign: encryptSecret(refreshed.sign),
          afipWsaaExpiresAt: refreshed.expiresAt,
        })
        .where(
          and(
            eq(fiscalConfigs.id, fiscalRow.id),
            eq(fiscalConfigs.tenantId, actor.tenantId),
          ),
        );
    });
  }

  return {
    ok: result.ok,
    environment: result.environment,
    wsfeDummy: result.wsfeDummy,
    wsaaAuthenticated: result.wsaaAuthenticated,
    lastAuthorizedFacturaB: result.lastAuthorizedFacturaB,
    message: result.message,
  };
}

export async function getCashierWorkspace(tenantId: number, selectedRegisterId?: number) {
  try {
    await assertTenantFeature(tenantId, 'cashAndBilling', 'Caja Registradora y Facturación');
    const [
      [tenant],
      [fiscalRow],
      allRegisters,
      allMovements,
      allInvoices,
      allClosures,
      unpaidOrders,
    ] = await Promise.all([
      db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1),
      db.select().from(fiscalConfigs).where(eq(fiscalConfigs.tenantId, tenantId)).limit(1),
      db
        .select()
        .from(cashRegisters)
        .where(eq(cashRegisters.tenantId, tenantId))
        .orderBy(desc(cashRegisters.id)),
      db
        .select()
        .from(cashMovements)
        .where(eq(cashMovements.tenantId, tenantId))
        .orderBy(desc(cashMovements.id))
        .limit(300),
      db
        .select()
        .from(invoices)
        .where(eq(invoices.tenantId, tenantId))
        .orderBy(desc(invoices.id))
        .limit(300),
      db
        .select()
        .from(fiscalClosures)
        .where(eq(fiscalClosures.tenantId, tenantId))
        .orderBy(desc(fiscalClosures.id))
        .limit(50),
      db
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.tenantId, tenantId),
            eq(orders.paymentStatus, 'unpaid'),
            ne(orders.status, 'Rejected'),
            ne(orders.status, 'Cancelled'),
          ),
        )
        .orderBy(desc(orders.id)),
    ]);

    const fiscalConfig = fiscalRow
      ? serializeSafeFiscalConfig(fiscalRow)
      : buildDefaultFiscalConfig(tenantId, tenant?.name || 'Restaurante');
    const openRegisters = allRegisters.filter((r) => r.status === 'open');
    const openRegister =
      (selectedRegisterId
        ? openRegisters.find((r) => r.id === selectedRegisterId)
        : undefined) ||
      openRegisters[0] ||
      null;
    const closedRegisters = allRegisters.filter((r) => r.status === 'closed').slice(0, 25);

    const activeMovements = openRegister
      ? allMovements.filter((m) => m.registerId === openRegister.id)
      : [];
    const activeInvoices = openRegister
      ? allInvoices.filter((inv) => inv.registerId === openRegister.id)
      : [];

    const sumBy = (type: 'income' | 'expense', method?: PaymentMethod) =>
      activeMovements
        .filter((m) => m.type === type && (!method || m.paymentMethod === method))
        .reduce((acc, m) => acc + m.amountCents, 0);

    const cashInCents = sumBy('income', 'cash');
    const cardInCents = sumBy('income', 'card');
    const transferInCents = sumBy('income', 'transfer');
    const mercadoPagoInCents = sumBy('income', 'mercadopago');
    const otherInCents = sumBy('income', 'other');
    const totalIncomeCents = sumBy('income');
    const cashExpenseCents = sumBy('expense', 'cash');
    const totalExpenseCents = sumBy('expense');
    const expectedCashCents =
      (openRegister?.openingAmountCents || 0) + cashInCents - cashExpenseCents;

    const regularInvoices = activeInvoices.filter(
      (i) => !i.invoiceType.startsWith('Nota de Crédito'),
    );
    const creditNotes = activeInvoices.filter((i) => i.invoiceType.startsWith('Nota de Crédito'));

    const tipsTotalCents = regularInvoices.reduce((acc, i) => acc + i.tipCents, 0);
    const discountsTotalCents = regularInvoices.reduce((acc, i) => acc + i.discountCents, 0);
    const netSalesCents =
      regularInvoices.reduce((acc, i) => acc + i.netAmountCents, 0) -
      creditNotes.reduce((acc, i) => acc + i.netAmountCents, 0);
    const vatSalesCents =
      regularInvoices.reduce((acc, i) => acc + i.vatAmountCents, 0) -
      creditNotes.reduce((acc, i) => acc + i.vatAmountCents, 0);
    const grossSalesCents =
      regularInvoices.reduce((acc, i) => acc + i.totalCents, 0) -
      creditNotes.reduce((acc, i) => acc + i.totalCents, 0);

    return {
      fiscalConfig,
      openRegister,
      openRegisters,
      closedRegisters,
      movements: allMovements,
      invoices: allInvoices,
      fiscalClosures: allClosures,
      unpaidOrders,
      summary: {
        cashInCents,
        cardInCents,
        transferInCents,
        mercadoPagoInCents,
        otherInCents,
        totalIncomeCents,
        cashExpenseCents,
        totalExpenseCents,
        expectedCashCents,
        tipsTotalCents,
        discountsTotalCents,
        netSalesCents,
        vatSalesCents,
        grossSalesCents,
        invoicesCount: regularInvoices.length,
        creditNotesCount: creditNotes.length,
      },
    };
  } catch (error) {
    if (error instanceof PlanRestrictionError) throw error;
    console.error('Database error loading cashier workspace:', error);
    throw new Error('No se pudo cargar el módulo de caja.', { cause: error });
  }
}

export async function openCashRegister(
  actor: { uid: string; email: string; tenantId: number },
  input: {
    branchId: number;
    shiftName?: string;
    blindDrop?: boolean;
    openingAmountPesos: number;
    notes?: string;
  },
) {
  await assertTenantFeature(actor.tenantId, 'cashAndBilling', 'Caja Registradora y Facturación');
  const openingAmountCents = Math.max(0, Math.round(Number(input.openingAmountPesos || 0) * 100));
  if (!Number.isFinite(openingAmountCents)) {
    throw new Error('Monto inicial inválido.');
  }

  const [branch] = await db
    .select()
    .from(branches)
    .where(and(eq(branches.id, input.branchId), eq(branches.tenantId, actor.tenantId)))
    .limit(1);
  if (!branch) throw new Error('Sucursal inválida para este restaurante.');

  const existingOpen = await db
    .select()
    .from(cashRegisters)
    .where(
      and(
        eq(cashRegisters.tenantId, actor.tenantId),
        eq(cashRegisters.branchId, branch.id),
        eq(cashRegisters.status, 'open'),
      ),
    )
    .limit(1);

  if (existingOpen.length > 0) {
    throw new Error(
      `Ya hay una caja abierta en "${branch.name}". Realizá el cierre de esa sucursal antes de abrir otra.`,
    );
  }

  const shiftName = (input.shiftName || 'General').trim() || 'General';

  const [register] = await db
    .insert(cashRegisters)
    .values({
      tenantId: actor.tenantId,
      branchId: branch.id,
      shiftName,
      blindDrop: Boolean(input.blindDrop),
      status: 'open',
      openedByEmail: actor.email,
      openingAmountCents,
      expectedCashCents: openingAmountCents,
      notes: (input.notes || '').trim(),
    })
    .returning();

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'CASH_REGISTER_OPENED',
    entityType: 'CashRegister',
    entityId: String(register.id),
    details: `Caja #${register.id} (${branch.name} · ${shiftName}${register.blindDrop ? ', arqueo ciego' : ''}) abierta con fondo $${Math.round(openingAmountCents / 100)}.`,
  });

  return register;
}

export async function createCashMovement(
  actor: { uid: string; email: string; tenantId: number },
  input: {
    registerId?: number | null;
    type: 'income' | 'expense';
    category: string;
    paymentMethod: PaymentMethod;
    amountPesos: number;
    description: string;
    clientOpId?: string;
  },
) {
  await assertTenantFeature(actor.tenantId, 'cashAndBilling', 'Caja Registradora y Facturación');
  const cleanClientOpId =
    typeof input.clientOpId === 'string' ? input.clientOpId.trim().slice(0, 120) : '';
  const idempKey = cleanClientOpId
    ? `siberica:idemp:mov:${actor.tenantId}:${cleanClientOpId}`
    : '';
  if (idempKey) {
    const cached = await cacheGetJson<typeof cashMovements.$inferSelect>(idempKey);
    if (cached) {
      return cached;
    }
  }

  if (!['income', 'expense'].includes(input.type)) {
    throw new Error('Tipo de movimiento inválido.');
  }
  const amountCents = Math.round(Number(input.amountPesos) * 100);
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    throw new Error('El monto debe ser mayor a 0.');
  }
  const description = input.description.trim();
  if (description.length < 2) {
    throw new Error('Ingresá una descripción del movimiento.');
  }

  const targetRegisterId = Number(input.registerId);
  const [openReg] = await db
    .select()
    .from(cashRegisters)
    .where(
      Number.isInteger(targetRegisterId) && targetRegisterId > 0
        ? and(
            eq(cashRegisters.tenantId, actor.tenantId),
            eq(cashRegisters.id, targetRegisterId),
            eq(cashRegisters.status, 'open'),
          )
        : and(eq(cashRegisters.tenantId, actor.tenantId), eq(cashRegisters.status, 'open')),
    )
    .orderBy(desc(cashRegisters.id))
    .limit(1);

  if (!openReg) {
    throw new Error(
      'No hay ninguna caja abierta en esa sucursal. Abrí la caja primero para registrar entradas o salidas.',
    );
  }

  const [movement] = await db
    .insert(cashMovements)
    .values({
      tenantId: actor.tenantId,
      registerId: openReg.id,
      type: input.type,
      category: input.category.trim() || (input.type === 'income' ? 'ingreso' : 'gasto'),
      paymentMethod: input.paymentMethod || 'cash',
      amountCents,
      description,
      actorEmail: actor.email,
    })
    .returning();

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: input.type === 'income' ? 'CASH_INCOME_RECORDED' : 'CASH_EXPENSE_RECORDED',
    entityType: 'CashMovement',
    entityId: String(movement.id),
    details: `${input.type === 'income' ? 'Entrada' : 'Salida'} $${Math.round(amountCents / 100)} (${movement.paymentMethod}, Caja #${openReg.id}): ${description}`,
  });

  if (idempKey) {
    await cacheSetJson(idempKey, movement, 86400);
  }

  return movement;
}

export async function createInvoiceAndPayment(
  actor: { uid: string; email: string; tenantId: number; role?: StaffRole },
  input: {
    registerId?: number | null;
    orderId?: number | null;
    orderIds?: number[];
    markOrdersPaid?: boolean;
    tableCode?: string;
    invoiceType: InvoiceType;
    customerName?: string;
    customerTaxId?: string;
    customerTaxCondition?: string;
    paymentMethod: PaymentMethod;
    payments?: Array<{ method: PaymentMethod; amountPesos: number; reference?: string }>;
    subtotalPesos?: number;
    discountPercent?: number;
    tipPesos?: number;
    notes?: string;
    supervisorPin?: string;
    discountReason?: string;
    digitalReceipt?: { channel: 'whatsapp' | 'email'; recipient: string } | null;
    clientOpId?: string;
  },
) {
  const cleanClientOpId =
    typeof input.clientOpId === 'string' ? input.clientOpId.trim().slice(0, 120) : '';
  const idempKey = cleanClientOpId
    ? `siberica:idemp:inv:${actor.tenantId}:${cleanClientOpId}`
    : '';
  if (idempKey) {
    const cached = await cacheGetJson<typeof invoices.$inferSelect>(idempKey);
    if (cached) {
      return cached;
    }
  }
  const requestedOrderIds = Array.from(
    new Set(
      [
        ...(Array.isArray(input.orderIds) ? input.orderIds.map(Number) : []),
        ...(input.orderId ? [Number(input.orderId)] : []),
      ].filter((id) => Number.isInteger(id) && id > 0),
    ),
  );

  let subtotalCents = Math.round(Number(input.subtotalPesos || 0) * 100);
  const tipCents = Math.max(0, Math.round(Number(input.tipPesos || 0) * 100));
  const discountPct = Math.max(0, Math.min(100, Number(input.discountPercent || 0)));

  const preCheck = await runWithTenantRls(createPool(), actor.tenantId, async () => {
    await assertTenantFeature(actor.tenantId, 'cashAndBilling', 'Caja Registradora y Facturación');

    let discountAuthLocal: { authorizedBy: string; viaSupervisorPin: boolean; reason: string } | null =
      null;
    if (discountPct > 0) {
      discountAuthLocal = await authorizeSensitiveOperation({
        tenantId: actor.tenantId,
        actorEmail: actor.email,
        actorRole: actor.role || 'restaurant_admin',
        operation: 'apply_discount',
        discountPercentRequested: discountPct,
        supervisorPin: input.supervisorPin,
        reason: input.discountReason,
      });
    }

    let resolvedTableCodeLocal = (input.tableCode || '').trim() || 'Mostrador';
    let linkedOrderIdLocal: number | null = null;
    let linkedOrdersToPayLocal: number[] = [];
    let inferredBranchIdLocal: number | null = null;
    let resolvedSubtotalCents = subtotalCents;

    if (requestedOrderIds.length > 0) {
      const foundOrders = await db
        .select()
        .from(orders)
        .where(and(eq(orders.tenantId, actor.tenantId), inArray(orders.id, requestedOrderIds)));

      if (foundOrders.length !== requestedOrderIds.length) {
        throw new Error('Alguno de los pedidos seleccionados no pertenece a este restaurante.');
      }
      const alreadyPaid = foundOrders.find((o) => o.paymentStatus === 'paid');
      if (alreadyPaid && input.markOrdersPaid !== false) {
        throw new Error(`El pedido #${alreadyPaid.id} ya fue cobrado y facturado.`);
      }

      const authoritativeSum = foundOrders.reduce((acc, o) => acc + o.totalCents, 0);
      if (input.markOrdersPaid === false && resolvedSubtotalCents > 0 && resolvedSubtotalCents <= authoritativeSum) {
        linkedOrdersToPayLocal = [];
      } else {
        resolvedSubtotalCents = authoritativeSum;
        linkedOrdersToPayLocal = foundOrders.map((o) => o.id);
      }

      linkedOrderIdLocal = foundOrders[0].id;
      inferredBranchIdLocal = foundOrders[0].branchId;
      resolvedTableCodeLocal =
        foundOrders[0].tableCode === 'MOSTRADOR' ? 'Mostrador' : `Mesa ${foundOrders[0].tableCode}`;
    }

    const [fiscalRowPreLocal] = await db
      .select()
      .from(fiscalConfigs)
      .where(eq(fiscalConfigs.tenantId, actor.tenantId))
      .limit(1);

    return {
      discountAuth: discountAuthLocal,
      resolvedTableCode: resolvedTableCodeLocal,
      linkedOrderId: linkedOrderIdLocal,
      linkedOrdersToPay: linkedOrdersToPayLocal,
      inferredBranchId: inferredBranchIdLocal,
      subtotalCents: resolvedSubtotalCents,
      fiscalRowPre: fiscalRowPreLocal,
    };
  });

  const {
    discountAuth,
    resolvedTableCode,
    linkedOrderId,
    linkedOrdersToPay,
    inferredBranchId,
    fiscalRowPre,
  } = preCheck;
  subtotalCents = preCheck.subtotalCents;

  if (!Number.isFinite(subtotalCents) || subtotalCents <= 0) {
    throw new Error('El importe a cobrar debe ser mayor a 0.');
  }

  const discountCents = Math.round((subtotalCents * discountPct) / 100);
  const netAfterDiscountCents = Math.max(0, subtotalCents - discountCents);
  const totalCents = netAfterDiscountCents + tipCents;

  if (totalCents <= 0) {
    throw new Error('El total final a cobrar debe ser mayor a 0.');
  }

  const ALLOWED_PAYMENT_METHODS: PaymentMethod[] = ['cash', 'card', 'transfer', 'mercadopago', 'other'];
  const normalizeMethod = (m: unknown): PaymentMethod =>
    ALLOWED_PAYMENT_METHODS.includes(m as PaymentMethod) ? (m as PaymentMethod) : 'cash';

  let paymentParts: InvoicePaymentPartJson[] = [];
  if (Array.isArray(input.payments) && input.payments.length > 0) {
    paymentParts = input.payments
      .map((p) => ({
        method: normalizeMethod(p.method),
        amountCents: Math.max(0, Math.round(Number(p.amountPesos || 0) * 100)),
        reference: (p.reference || '').trim(),
      }))
      .filter((p) => Number.isFinite(p.amountCents) && p.amountCents > 0);
  }
  if (paymentParts.length === 0) {
    paymentParts = [{ method: normalizeMethod(input.paymentMethod), amountCents: totalCents }];
  } else {
    const partsSum = paymentParts.reduce((acc, p) => acc + p.amountCents, 0);
    if (Math.abs(partsSum - totalCents) > 100) {
      throw new Error(
        `La suma de los medios de pago ($${Math.round(partsSum / 100)}) debe coincidir con el total ($${Math.round(totalCents / 100)}).`,
      );
    }
  }

  const pointOfSale = fiscalRowPre?.pointOfSale || '0001';
  const defaultVatRate = fiscalRowPre?.defaultVatRate ?? 21;
  const invoiceType = input.invoiceType || 'Ticket X';
  const isFiscalDiscriminatedVat =
    (invoiceType === 'Factura A' || invoiceType === 'Factura B') &&
    (fiscalRowPre?.taxCondition || 'Responsable Inscripto') === 'Responsable Inscripto';

  const vatRate = isFiscalDiscriminatedVat ? defaultVatRate : 0;
  const netAmountCents =
    vatRate > 0 ? Math.round(netAfterDiscountCents / (1 + vatRate / 100)) : netAfterDiscountCents;
  const vatAmountCents = netAfterDiscountCents - netAmountCents;

  const effectiveEmissionMode: FiscalEmissionMode =
    fiscalRowPre?.emissionMode === 'internal' ? 'internal' : 'electronic_wsfe';
  const isElectronicReceipt =
    ['Factura A', 'Factura B', 'Factura C'].includes(invoiceType) &&
    effectiveEmissionMode !== 'internal';

  let caeInfo = { cae: '', caeDueDate: '' };
  let afipCbteNro: number | null = null;
  let refreshedCredentials: { token: string; sign: string; expiresAt: Date } | null = null;

  if (isElectronicReceipt) {
    const missing = getMissingArcaParameters(fiscalRowPre);
    if (missing.length > 0 || !fiscalRowPre) {
      throw new Error(
        `Faltan configurar parámetros de ARCA/AFIP para emitir ${invoiceType}: ${missing.join(', ')}. Configuralos en "Configuración Fiscal" o emití Ticket X.`,
      );
    }
    const afipRes = await requestAfipCae({
      environment: fiscalRowPre.afipEnvironment === 'produccion' ? 'produccion' : 'homologacion',
      cuit: fiscalRowPre.cuit,
      pointOfSale,
      invoiceType,
      netAmountCents,
      vatAmountCents,
      vatRate,
      totalCents,
      customerTaxId: input.customerTaxId?.trim() || '',
      customerTaxCondition: input.customerTaxCondition?.trim() || 'Consumidor Final',
      certPem: fiscalRowPre.afipCertificatePem,
      keyPem: decryptSecret(fiscalRowPre.afipPrivateKeyPem),
      cachedToken: decryptSecret(fiscalRowPre.afipWsaaToken),
      cachedSign: decryptSecret(fiscalRowPre.afipWsaaSign),
      cachedExpiresAt: fiscalRowPre.afipWsaaExpiresAt,
    });
    caeInfo = { cae: afipRes.cae, caeDueDate: afipRes.caeDueDate };
    afipCbteNro = afipRes.cbteNro;
    if (afipRes.credentials.refreshed) {
      refreshedCredentials = {
        token: afipRes.credentials.token,
        sign: afipRes.credentials.sign,
        expiresAt: afipRes.credentials.expiresAt,
      };
    }
  }

  const createdInvoice = await runWithTenantRls(createPool(), actor.tenantId, () =>
    db.transaction(async (tx) => {
      const [fiscalRow] = await tx
        .select()
        .from(fiscalConfigs)
        .where(eq(fiscalConfigs.tenantId, actor.tenantId))
        .limit(1);

      if (refreshedCredentials && fiscalRow) {
        await tx
          .update(fiscalConfigs)
          .set({
            afipWsaaToken: encryptSecret(refreshedCredentials.token),
            afipWsaaSign: encryptSecret(refreshedCredentials.sign),
            afipWsaaExpiresAt: refreshedCredentials.expiresAt,
          })
          .where(
            and(
              eq(fiscalConfigs.id, fiscalRow.id),
              eq(fiscalConfigs.tenantId, actor.tenantId),
            ),
          );
      }

      const targetRegId = Number(input.registerId);
      let openReg: typeof cashRegisters.$inferSelect | undefined;
      if (Number.isInteger(targetRegId) && targetRegId > 0) {
        const [explicit] = await tx
          .select()
          .from(cashRegisters)
          .where(
            and(
              eq(cashRegisters.tenantId, actor.tenantId),
              eq(cashRegisters.id, targetRegId),
              eq(cashRegisters.status, 'open'),
            ),
          )
          .limit(1);
        if (!explicit) {
          throw new Error('La caja seleccionada no se encuentra abierta.');
        }
        openReg = explicit;
      } else if (inferredBranchId) {
        const [byBranch] = await tx
          .select()
          .from(cashRegisters)
          .where(
            and(
              eq(cashRegisters.tenantId, actor.tenantId),
              eq(cashRegisters.branchId, inferredBranchId),
              eq(cashRegisters.status, 'open'),
            ),
          )
          .limit(1);
        openReg = byBranch;
      }
      if (!openReg && !(Number.isInteger(targetRegId) && targetRegId > 0)) {
        const [fallback] = await tx
          .select()
          .from(cashRegisters)
          .where(and(eq(cashRegisters.tenantId, actor.tenantId), eq(cashRegisters.status, 'open')))
          .orderBy(desc(cashRegisters.id))
          .limit(1);
        openReg = fallback;
      }

      if (!openReg && !fiscalRow?.allowInvoiceWithoutOpenRegister) {
        throw new Error(
          'No hay ninguna caja abierta para imputar el cobro. Abrí un turno de caja primero o activá el Modo Expreso sin caja en Configuración Fiscal.',
        );
      }

      const [latestSameType] = await tx
        .select({ invoiceNumber: invoices.invoiceNumber })
        .from(invoices)
        .where(
          and(
            eq(invoices.tenantId, actor.tenantId),
            eq(invoices.invoiceType, invoiceType),
            eq(invoices.pointOfSale, pointOfSale),
          ),
        )
        .orderBy(desc(invoices.id))
        .limit(1);
      const prevSeq = latestSameType?.invoiceNumber
        ? Number(latestSameType.invoiceNumber.split('-').pop() || '0')
        : 0;
      const nextSeq = afipCbteNro ?? (Number.isFinite(prevSeq) && prevSeq >= 0 ? prevSeq : 0) + 1;
      const invoiceNumber = `${pointOfSale}-${String(nextSeq).padStart(8, '0')}`;
      const primaryMethod = paymentParts[0].method;
      const combinedNotes = (input.notes || '').trim();

      const [inserted] = await tx
        .insert(invoices)
        .values({
          tenantId: actor.tenantId,
          registerId: openReg ? openReg.id : null,
          orderId: linkedOrderId,
          tableCode: resolvedTableCode,
          pointOfSale,
          invoiceType,
          invoiceNumber,
          customerName: input.customerName?.trim() || 'Consumidor Final',
          customerTaxId: input.customerTaxId?.trim() || '',
          customerTaxCondition: input.customerTaxCondition?.trim() || 'Consumidor Final',
          paymentMethod: primaryMethod,
          paymentsJson: paymentParts,
          subtotalCents,
          discountCents,
          netAmountCents,
          vatRate,
          vatAmountCents,
          tipCents,
          totalCents,
          cae: caeInfo.cae,
          caeDueDate: caeInfo.caeDueDate,
          status: 'issued',
          paymentStatus: 'paid',
          notes: combinedNotes,
          issuedByEmail: actor.email,
        })
        .returning();

      if (linkedOrdersToPay.length > 0) {
        await tx
          .update(orders)
          .set({ paymentStatus: 'paid', updatedAt: new Date() })
          .where(and(inArray(orders.id, linkedOrdersToPay), eq(orders.tenantId, actor.tenantId)));
      }

      if (openReg) {
        for (const part of paymentParts) {
          await tx.insert(cashMovements).values({
            tenantId: actor.tenantId,
            registerId: openReg.id,
            type: 'income',
            category: 'venta',
            paymentMethod: part.method,
            amountCents: part.amountCents,
            description: `${inserted.invoiceType} ${invoiceNumber} · ${resolvedTableCode}${part.reference ? ` (${part.reference})` : ''}`,
            orderId: linkedOrderId,
            actorEmail: actor.email,
          });
        }
      }

      return { inserted, cae: caeInfo.cae };
    }),
  );

  await runWithTenantRls(createPool(), actor.tenantId, async () => {
    await writeAudit({
      tenantId: actor.tenantId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role || 'restaurant_admin',
      action: 'INVOICE_ISSUED',
      entityType: 'Invoice',
      entityId: String(createdInvoice.inserted.id),
      details: `${createdInvoice.inserted.invoiceType} ${createdInvoice.inserted.invoiceNumber} por $${Math.round(totalCents / 100)}${createdInvoice.cae ? ` · CAE ${createdInvoice.cae}` : ''}.`,
    });
    if (discountAuth && (discountAuth.viaSupervisorPin || discountPct >= 20)) {
      await writeAudit({
        tenantId: actor.tenantId,
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role || 'restaurant_admin',
        action: 'ANTIFRAUD_DISCOUNT_APPLIED',
        entityType: 'Invoice',
        entityId: String(createdInvoice.inserted.id),
        details: `Descuento ${discountPct}% ($${Math.round(discountCents / 100)}) en ${createdInvoice.inserted.invoiceType} ${createdInvoice.inserted.invoiceNumber}${discountAuth.viaSupervisorPin ? ` autorizado por supervisor ${discountAuth.authorizedBy}` : ''}${discountAuth.reason ? ` · Motivo: ${discountAuth.reason}` : ''}.`,
      });
    }
  });

  if (input.digitalReceipt?.recipient?.trim()) {
    const ent = await runWithTenantRls(createPool(), actor.tenantId, () =>
      getTenantEntitlements(actor.tenantId),
    );
    if (ent.plan.featuresJson.automatedMessaging) {
      await sendDigitalInvoiceReceipt(actor, createdInvoice.inserted.id, input.digitalReceipt).catch(
        (err) => {
          console.warn('[SIBERICA Digital Receipt] Error enviando ticket sin papel:', err);
        },
      );
    }
  }

  if (idempKey) {
    await cacheSetJson(idempKey, createdInvoice.inserted, 86400);
  }

  return createdInvoice.inserted;
}

export async function sendDigitalInvoiceReceipt(
  actor: { uid: string; email: string; tenantId: number; role?: StaffRole },
  invoiceId: number,
  input: { channel: 'whatsapp' | 'email'; recipient: string },
) {
  const channel = input.channel === 'email' ? 'email' : 'whatsapp';
  const recipient = String(input.recipient || '').trim();

  const { invoice, tenant, fiscalRow, linkedOrder } = await runWithTenantRls(
    createPool(),
    actor.tenantId,
    async () => {
      await assertTenantFeature(actor.tenantId, 'cashAndBilling', 'Caja Registradora y Facturación');
      await assertTenantFeature(
        actor.tenantId,
        'automatedMessaging',
        'Email & WhatsApp Automáticos (Ticket Sin Papel)',
      );
      if (channel === 'email') {
        if (!recipient.includes('@') || recipient.length < 5) {
          throw new Error('Ingresá un correo electrónico válido para enviar el comprobante.');
        }
      } else if (recipient.replace(/[^\d]/g, '').length < 6) {
        throw new Error('Ingresá un número de WhatsApp válido (mín. 6 dígitos).');
      }

      const [inv] = await db
        .select()
        .from(invoices)
        .where(and(eq(invoices.id, invoiceId), eq(invoices.tenantId, actor.tenantId)))
        .limit(1);
      if (!inv) throw new Error('Comprobante no encontrado en este restaurante.');

      const [ten] = await db.select().from(tenants).where(eq(tenants.id, actor.tenantId)).limit(1);
      const [fisc] = await db
        .select()
        .from(fiscalConfigs)
        .where(eq(fiscalConfigs.tenantId, actor.tenantId))
        .limit(1);
      const [ord] = inv.orderId
        ? await db
            .select()
            .from(orders)
            .where(and(eq(orders.id, inv.orderId), eq(orders.tenantId, actor.tenantId)))
            .limit(1)
        : [];

      return {
        invoice: inv,
        tenant: ten ?? null,
        fiscalRow: fisc ?? null,
        linkedOrder: ord ?? null,
      };
    },
  );

  const localName = fiscalRow?.legalName || tenant?.name || 'Restaurante';
  const dateLabel = new Date(invoice.createdAt).toLocaleString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const formatMoney = (cents: number) =>
    `$${Math.round(cents / 100).toLocaleString('es-AR')}`;

  const lines: string[] = [
    `*${localName}*`,
    fiscalRow?.cuit ? `CUIT: ${fiscalRow.cuit} · ${fiscalRow.taxCondition}` : '',
    `Comprobante digital sin papel`,
    `--------------------------------`,
    `${invoice.invoiceType} Nº ${invoice.invoiceNumber}`,
    `Fecha: ${dateLabel} · ${invoice.tableCode}`,
    `Cliente: ${invoice.customerName}${invoice.customerTaxId ? ` (${invoice.customerTaxId})` : ''}`,
  ].filter(Boolean);

  if (linkedOrder?.itemsJson?.length) {
    lines.push(`--------------------------------`, `Detalle:`);
    for (const item of linkedOrder.itemsJson) {
      const extras = [
        item.variantName || '',
        ...(item.modifiersSummary || []),
        ...(item.comboSummary || []),
      ]
        .filter(Boolean)
        .join(', ');
      lines.push(
        `${item.quantity}x ${item.productName}${extras ? ` (${extras})` : ''}  ${formatMoney(item.lineTotalCents)}`,
      );
    }
  }

  lines.push(`--------------------------------`);
  lines.push(`Subtotal: ${formatMoney(invoice.subtotalCents)}`);
  if (invoice.discountCents > 0) {
    lines.push(`Descuento: -${formatMoney(invoice.discountCents)}`);
  }
  if (invoice.vatAmountCents > 0) {
    lines.push(
      `Neto gravado: ${formatMoney(invoice.netAmountCents)} · IVA (${invoice.vatRate}%): ${formatMoney(invoice.vatAmountCents)}`,
    );
  }
  if (invoice.tipCents > 0) {
    lines.push(`Propina: ${formatMoney(invoice.tipCents)}`);
  }
  lines.push(`TOTAL ABONADO: ${formatMoney(invoice.totalCents)}`);
  lines.push(`Medio de pago: ${PAYMENT_METHOD_LABELS[invoice.paymentMethod as PaymentMethod] || invoice.paymentMethod}`);
  if (invoice.cae) {
    lines.push(`CAE: ${invoice.cae}${invoice.caeDueDate ? ` · Vto: ${invoice.caeDueDate}` : ''}`);
  }
  lines.push(`Gracias por elegirnos — Comprobante ecológico sin papel.`);

  const bodyText = lines.join('\n');

  const cleanDigits = recipient.replace(/[^\d]/g, '');
  const whatsappUrl =
    channel === 'whatsapp'
      ? `https://wa.me/${cleanDigits}?text=${encodeURIComponent(bodyText)}`
      : null;

  const delivery =
    channel === 'whatsapp'
      ? {
          id: 0,
          tenantId: actor.tenantId,
          channel: 'whatsapp' as const,
          recipient: cleanDigits,
          subject: '',
          body: bodyText,
          eventType: 'digital_receipt_wa_me',
          status: 'sent' as const,
          providerMessageId: 'wa_me_free',
          errorMessage: '',
          createdAt: new Date().toISOString(),
        }
      : await dispatchTransactionalEmail({
          tenantId: actor.tenantId,
          to: recipient,
          subject: `${tenant?.name || localName} — ${invoice.invoiceType} ${invoice.invoiceNumber}`,
          text: bodyText,
          eventType: 'digital_receipt',
        });

  await runWithTenantRls(createPool(), actor.tenantId, async () => {
    await writeAudit({
      tenantId: actor.tenantId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role || 'restaurant_admin',
      action: 'DIGITAL_RECEIPT_SENT',
      entityType: 'Invoice',
      entityId: String(invoice.id),
      details: `${invoice.invoiceType} ${invoice.invoiceNumber} generado sin papel vía ${channel === 'whatsapp' ? 'WhatsApp Web ($0)' : 'Email'} para ${recipient} (${delivery.status}).`,
    });
  });

  return { delivery, previewText: bodyText, whatsappUrl };
}

export async function createCreditNoteForInvoice(
  actor: { uid: string; email: string; tenantId: number; role?: StaffRole },
  invoiceId: number,
  reason = 'Anulación de comprobante',
  registerId?: number | null,
  supervisorPin?: string,
) {
  const prePhase = await runWithTenantRls(createPool(), actor.tenantId, async () => {
    await assertTenantFeature(actor.tenantId, 'cashAndBilling', 'Caja Registradora y Facturación');
    const authResLocal = await authorizeSensitiveOperation({
      tenantId: actor.tenantId,
      actorEmail: actor.email,
      actorRole: actor.role || 'restaurant_admin',
      operation: 'issue_credit_note',
      supervisorPin,
      reason,
    });

    const [orig] = await db
      .select()
      .from(invoices)
      .where(and(eq(invoices.id, invoiceId), eq(invoices.tenantId, actor.tenantId)))
      .limit(1);

    if (!orig) throw new Error('Comprobante original no encontrado.');
    if (orig.status === 'credited') {
      throw new Error(`El comprobante ${orig.invoiceNumber} ya fue anulado con Nota de Crédito.`);
    }
    if (orig.invoiceType.startsWith('Nota de Crédito')) {
      throw new Error('No se puede anular una Nota de Crédito.');
    }

    const ncTypeLocal: InvoiceType =
      orig.invoiceType === 'Factura A'
        ? 'Nota de Crédito A'
        : orig.invoiceType === 'Factura B'
          ? 'Nota de Crédito B'
          : 'Nota de Crédito C';

    const [fiscalRow] = await db
      .select()
      .from(fiscalConfigs)
      .where(eq(fiscalConfigs.tenantId, actor.tenantId))
      .limit(1);

    const isFiscalOriginal = ['Factura A', 'Factura B', 'Factura C'].includes(orig.invoiceType);
    const effectiveMode: FiscalEmissionMode =
      fiscalRow?.emissionMode === 'internal' ? 'internal' : 'electronic_wsfe';

    if (isFiscalOriginal && effectiveMode !== 'internal') {
      const missing = getMissingArcaParameters(fiscalRow);
      if (missing.length > 0 || !fiscalRow) {
        throw new Error(
          `Faltan configurar parámetros de ARCA/AFIP para emitir ${ncTypeLocal}: ${missing.join(', ')}. Configuralos en "Configuración Fiscal".`,
        );
      }
    }

    return {
      authRes: authResLocal,
      origPre: orig,
      ncType: ncTypeLocal,
      fiscalRowPre: fiscalRow ?? null,
      needsAfip: isFiscalOriginal && effectiveMode !== 'internal',
    };
  });

  const { authRes, origPre, ncType, fiscalRowPre, needsAfip } = prePhase;

  let caeInfo = { cae: '', caeDueDate: '' };
  let afipCbteNro: number | null = null;
  let refreshedCredentials: { token: string; sign: string; expiresAt: Date } | null = null;

  if (needsAfip && fiscalRowPre) {
    const afipRes = await requestAfipCae({
      environment: fiscalRowPre.afipEnvironment === 'produccion' ? 'produccion' : 'homologacion',
      cuit: fiscalRowPre.cuit,
      pointOfSale: origPre.pointOfSale,
      invoiceType: ncType,
      netAmountCents: origPre.netAmountCents,
      vatAmountCents: origPre.vatAmountCents,
      vatRate: origPre.vatRate,
      totalCents: origPre.totalCents,
      customerTaxId: origPre.customerTaxId,
      customerTaxCondition: origPre.customerTaxCondition,
      certPem: fiscalRowPre.afipCertificatePem,
      keyPem: decryptSecret(fiscalRowPre.afipPrivateKeyPem),
      cachedToken: decryptSecret(fiscalRowPre.afipWsaaToken),
      cachedSign: decryptSecret(fiscalRowPre.afipWsaaSign),
      cachedExpiresAt: fiscalRowPre.afipWsaaExpiresAt,
      associatedInvoice: {
        invoiceType: origPre.invoiceType as InvoiceType,
        pointOfSale: origPre.pointOfSale,
        invoiceNumber: origPre.invoiceNumber,
        issueDate: origPre.createdAt,
        cuit: fiscalRowPre.cuit,
      },
    });
    caeInfo = { cae: afipRes.cae, caeDueDate: afipRes.caeDueDate };
    afipCbteNro = afipRes.cbteNro;
    if (afipRes.credentials.refreshed) {
      refreshedCredentials = {
        token: afipRes.credentials.token,
        sign: afipRes.credentials.sign,
        expiresAt: afipRes.credentials.expiresAt,
      };
    }
  }

  const { creditNote, original } = await runWithTenantRls(createPool(), actor.tenantId, () =>
    db.transaction(async (tx) => {
      const [orig] = await tx
        .select()
        .from(invoices)
        .where(and(eq(invoices.id, invoiceId), eq(invoices.tenantId, actor.tenantId)))
        .limit(1);

      if (!orig) throw new Error('Comprobante original no encontrado.');
      if (orig.status === 'credited') {
        throw new Error(`El comprobante ${orig.invoiceNumber} ya fue anulado con Nota de Crédito.`);
      }

      if (refreshedCredentials && fiscalRowPre) {
        await tx
          .update(fiscalConfigs)
          .set({
            afipWsaaToken: encryptSecret(refreshedCredentials.token),
            afipWsaaSign: encryptSecret(refreshedCredentials.sign),
            afipWsaaExpiresAt: refreshedCredentials.expiresAt,
          })
          .where(
            and(
              eq(fiscalConfigs.id, fiscalRowPre.id),
              eq(fiscalConfigs.tenantId, actor.tenantId),
            ),
          );
      }

      const [latestNc] = await tx
        .select({ invoiceNumber: invoices.invoiceNumber })
        .from(invoices)
        .where(
          and(
            eq(invoices.tenantId, actor.tenantId),
            eq(invoices.invoiceType, ncType),
            eq(invoices.pointOfSale, orig.pointOfSale),
          ),
        )
        .orderBy(desc(invoices.id))
        .limit(1);
      const prevSeq = latestNc?.invoiceNumber
        ? Number(latestNc.invoiceNumber.split('-').pop() || '0')
        : 0;
      const nextSeq = afipCbteNro ?? (Number.isFinite(prevSeq) && prevSeq >= 0 ? prevSeq : 0) + 1;
      const invoiceNumber = `${orig.pointOfSale}-${String(nextSeq).padStart(8, '0')}`;

      const targetRegId = Number(registerId ?? orig.registerId);
      let [openReg] =
        Number.isInteger(targetRegId) && targetRegId > 0
          ? await tx
              .select()
              .from(cashRegisters)
              .where(
                and(
                  eq(cashRegisters.tenantId, actor.tenantId),
                  eq(cashRegisters.id, targetRegId),
                  eq(cashRegisters.status, 'open'),
                ),
              )
              .limit(1)
          : [];
      if (!openReg) {
        [openReg] = await tx
          .select()
          .from(cashRegisters)
          .where(and(eq(cashRegisters.tenantId, actor.tenantId), eq(cashRegisters.status, 'open')))
          .orderBy(desc(cashRegisters.id))
          .limit(1);
      }

      const [insertedNc] = await tx
        .insert(invoices)
        .values({
          tenantId: actor.tenantId,
          registerId: openReg ? openReg.id : orig.registerId,
          orderId: orig.orderId,
          relatedInvoiceId: orig.id,
          tableCode: orig.tableCode,
          pointOfSale: orig.pointOfSale,
          invoiceType: ncType,
          invoiceNumber,
          customerName: orig.customerName,
          customerTaxId: orig.customerTaxId,
          customerTaxCondition: orig.customerTaxCondition,
          paymentMethod: orig.paymentMethod,
          paymentsJson: orig.paymentsJson,
          subtotalCents: orig.subtotalCents,
          discountCents: orig.discountCents,
          netAmountCents: orig.netAmountCents,
          vatRate: orig.vatRate,
          vatAmountCents: orig.vatAmountCents,
          tipCents: orig.tipCents,
          totalCents: orig.totalCents,
          cae: caeInfo.cae,
          caeDueDate: caeInfo.caeDueDate,
          status: 'issued',
          paymentStatus: 'refunded',
          notes: `${reason.trim()} (Ref: ${orig.invoiceType} ${orig.invoiceNumber})`,
          issuedByEmail: actor.email,
        })
        .returning();

      await tx
        .update(invoices)
        .set({ status: 'credited', paymentStatus: 'refunded' })
        .where(and(eq(invoices.id, orig.id), eq(invoices.tenantId, actor.tenantId)));

      if (openReg) {
        await tx.insert(cashMovements).values({
          tenantId: actor.tenantId,
          registerId: openReg.id,
          type: 'expense',
          category: 'nota_credito',
          paymentMethod: orig.paymentMethod,
          amountCents: orig.totalCents,
          description: `${ncType} ${invoiceNumber} · Anula ${orig.invoiceNumber}`,
          orderId: orig.orderId,
          actorEmail: actor.email,
        });
      }

      return { creditNote: insertedNc, original: orig };
    }),
  );

  await runWithTenantRls(createPool(), actor.tenantId, async () => {
    await writeAudit({
      tenantId: actor.tenantId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: 'restaurant_admin',
      action: 'CREDIT_NOTE_ISSUED',
      entityType: 'Invoice',
      entityId: String(creditNote.id),
      details: `${creditNote.invoiceType} ${creditNote.invoiceNumber} emitida anulando ${original.invoiceType} ${original.invoiceNumber}.${authRes.viaSupervisorPin ? ` Autorizado con PIN de ${authRes.authorizedBy} (motivo: ${authRes.reason}).` : ''}`,
    });

    if (authRes.viaSupervisorPin) {
      await writeAudit({
        tenantId: actor.tenantId,
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role || 'restaurant_admin',
        action: 'ANTIFRAUD_CREDIT_NOTE_AUTHORIZED',
        entityType: 'Invoice',
        entityId: String(creditNote.id),
        details: `Autorización de Nota de Crédito ${creditNote.invoiceNumber} vía PIN supervisor (${authRes.authorizedBy}). Motivo: ${authRes.reason}`,
      });
    }
  });

  return creditNote;
}

export async function closeCashRegister(
  actor: { uid: string; email: string; tenantId: number },
  input: {
    registerId: number;
    declaredCashPesos: number;
    denominations?: CashDenominationJson[];
    notes?: string;
  },
) {
  const cleanDenoms: CashDenominationJson[] = Array.isArray(input.denominations)
    ? input.denominations
        .map((d) => ({
          denominationPesos: Math.max(0, Math.round(Number(d.denominationPesos || 0))),
          quantity: Math.max(0, Math.round(Number(d.quantity || 0))),
        }))
        .filter((d) => d.denominationPesos > 0 && d.quantity > 0)
    : [];

  const denomSumCents = cleanDenoms.reduce(
    (acc, d) => acc + d.denominationPesos * d.quantity * 100,
    0,
  );
  const declaredCashCents =
    cleanDenoms.length > 0
      ? denomSumCents
      : Math.max(0, Math.round(Number(input.declaredCashPesos || 0) * 100));

  if (!Number.isFinite(declaredCashCents)) {
    throw new Error('El monto de arqueo es inválido.');
  }

  const [register] = await db
    .select()
    .from(cashRegisters)
    .where(
      and(
        eq(cashRegisters.id, Number(input.registerId)),
        eq(cashRegisters.tenantId, actor.tenantId),
        eq(cashRegisters.status, 'open'),
      ),
    )
    .limit(1);

  if (!register) {
    throw new Error('Caja abierta no encontrada.');
  }

  const [regMovements, regInvoices] = await Promise.all([
    db
      .select()
      .from(cashMovements)
      .where(and(eq(cashMovements.registerId, register.id), eq(cashMovements.tenantId, actor.tenantId))),
    db
      .select()
      .from(invoices)
      .where(and(eq(invoices.registerId, register.id), eq(invoices.tenantId, actor.tenantId))),
  ]);

  const cashIn = regMovements
    .filter((m) => m.type === 'income' && m.paymentMethod === 'cash')
    .reduce((acc, m) => acc + m.amountCents, 0);
  const cashOut = regMovements
    .filter((m) => m.type === 'expense' && m.paymentMethod === 'cash')
    .reduce((acc, m) => acc + m.amountCents, 0);
  const cardTotalCents = regMovements
    .filter((m) => m.type === 'income' && m.paymentMethod === 'card')
    .reduce((acc, m) => acc + m.amountCents, 0);
  const digitalTotalCents = regMovements
    .filter(
      (m) =>
        m.type === 'income' &&
        (m.paymentMethod === 'transfer' ||
          m.paymentMethod === 'mercadopago' ||
          m.paymentMethod === 'other'),
    )
    .reduce((acc, m) => acc + m.amountCents, 0);

  const regularInvs = regInvoices.filter((i) => !i.invoiceType.startsWith('Nota de Crédito'));
  const tipsTotalCents = regularInvs.reduce((acc, i) => acc + i.tipCents, 0);
  const discountsTotalCents = regularInvs.reduce((acc, i) => acc + i.discountCents, 0);

  const expectedCashCents = register.openingAmountCents + cashIn - cashOut;
  const differenceCents = declaredCashCents - expectedCashCents;

  const [closed] = await db
    .update(cashRegisters)
    .set({
      status: 'closed',
      closedByEmail: actor.email,
      expectedCashCents,
      declaredCashCents,
      differenceCents,
      cardTotalCents,
      digitalTotalCents,
      tipsTotalCents,
      discountsTotalCents,
      denominationsJson: cleanDenoms,
      notes: [register.notes, (input.notes || '').trim()].filter(Boolean).join(' | '),
      closedAt: new Date(),
    })
    .where(eq(cashRegisters.id, register.id))
    .returning();

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'CASH_REGISTER_CLOSED',
    entityType: 'CashRegister',
    entityId: String(closed.id),
    details: `Cierre caja #${closed.id} (${closed.shiftName}): esperado $${Math.round(expectedCashCents / 100)}, contado $${Math.round(declaredCashCents / 100)}, dif $${Math.round(differenceCents / 100)}.`,
  });

  return closed;
}

export async function createFiscalClosure(
  actor: { uid: string; email: string; tenantId: number },
  closureType: 'X' | 'Z',
  registerId?: number | null,
) {
  await assertTenantFeature(actor.tenantId, 'cashAndBilling', 'Caja Registradora y Facturación');
  const [fiscalRow] = await db
    .select()
    .from(fiscalConfigs)
    .where(eq(fiscalConfigs.tenantId, actor.tenantId))
    .limit(1);

  const pointOfSale = fiscalRow?.pointOfSale || '0001';
  const targetRegId = Number(registerId);

  const [existingClosures, lastZRows, openRegRows] = await Promise.all([
    db
      .select()
      .from(fiscalClosures)
      .where(eq(fiscalClosures.tenantId, actor.tenantId))
      .orderBy(desc(fiscalClosures.id)),
    db
      .select()
      .from(fiscalClosures)
      .where(and(eq(fiscalClosures.tenantId, actor.tenantId), eq(fiscalClosures.closureType, 'Z')))
      .orderBy(desc(fiscalClosures.id))
      .limit(1),
    db
      .select()
      .from(cashRegisters)
      .where(
        Number.isInteger(targetRegId) && targetRegId > 0
          ? and(
              eq(cashRegisters.tenantId, actor.tenantId),
              eq(cashRegisters.id, targetRegId),
              eq(cashRegisters.status, 'open'),
            )
          : and(eq(cashRegisters.tenantId, actor.tenantId), eq(cashRegisters.status, 'open')),
      )
      .orderBy(desc(cashRegisters.id))
      .limit(1),
  ]);

  const sinceDate = lastZRows[0]?.createdAt || new Date(0);
  const allTenantInvoices = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.tenantId, actor.tenantId), gt(invoices.createdAt, sinceDate)))
    .orderBy(asc(invoices.id));

  const regularInvs = allTenantInvoices.filter(
    (i) => !i.invoiceType.startsWith('Nota de Crédito'),
  );
  const creditNotes = allTenantInvoices.filter((i) =>
    i.invoiceType.startsWith('Nota de Crédito'),
  );

  const netCents =
    regularInvs.reduce((acc, i) => acc + i.netAmountCents, 0) -
    creditNotes.reduce((acc, i) => acc + i.netAmountCents, 0);
  const vatCents =
    regularInvs.reduce((acc, i) => acc + i.vatAmountCents, 0) -
    creditNotes.reduce((acc, i) => acc + i.vatAmountCents, 0);
  const totalCents =
    regularInvs.reduce((acc, i) => acc + i.totalCents, 0) -
    creditNotes.reduce((acc, i) => acc + i.totalCents, 0);
  const tipsCents = regularInvs.reduce((acc, i) => acc + i.tipCents, 0);

  let cashCents = 0;
  let cardCents = 0;
  let digitalCents = 0;

  for (const inv of regularInvs) {
    const parts =
      Array.isArray(inv.paymentsJson) && inv.paymentsJson.length > 0
        ? inv.paymentsJson
        : [{ method: inv.paymentMethod as PaymentMethod, amountCents: inv.totalCents }];
    for (const p of parts) {
      if (p.method === 'cash') cashCents += p.amountCents;
      else if (p.method === 'card') cardCents += p.amountCents;
      else digitalCents += p.amountCents;
    }
  }

  const nextNum =
    closureType === 'Z'
      ? (lastZRows[0]?.zNumber || 0) + 1
      : existingClosures.filter((c) => c.closureType === 'X').length + 1;

  const [created] = await db
    .insert(fiscalClosures)
    .values({
      tenantId: actor.tenantId,
      registerId: openRegRows[0]?.id || null,
      closureType,
      zNumber: nextNum,
      pointOfSale,
      fromInvoiceNumber: allTenantInvoices[0]?.invoiceNumber || '-',
      toInvoiceNumber: allTenantInvoices[allTenantInvoices.length - 1]?.invoiceNumber || '-',
      invoicesCount: regularInvs.length,
      creditNotesCount: creditNotes.length,
      netCents,
      vatCents,
      totalCents,
      cashCents,
      cardCents,
      digitalCents,
      tipsCents,
      issuedByEmail: actor.email,
    })
    .returning();

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: closureType === 'Z' ? 'FISCAL_CLOSURE_Z' : 'FISCAL_CLOSURE_X',
    entityType: 'FiscalClosure',
    entityId: String(created.id),
    details: `Cierre ${closureType} #${String(created.zNumber).padStart(4, '0')} (PV ${pointOfSale}): ${created.invoicesCount} comp., total $${Math.round(totalCents / 100)}.`,
  });

  return created;
}
