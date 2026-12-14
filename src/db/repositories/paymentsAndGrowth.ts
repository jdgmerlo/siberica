import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import { decryptSecret } from '../../../server/cryptoSecrets.ts';
import { db } from '../index.ts';
import {
  branches,
  cashMovements,
  cashRegisters,
  guestFeedbacks,
  orders,
  qrPaymentIntents,
  qrSessions,
  reservations,
  tableRequests,
  tables,
  tenants,
} from '../schema.ts';
import type {
  GuestFeedbackRecord,
  QrPaymentIntentRecord,
} from '../../types.ts';
import { getSaasSettings } from './saasSettings.ts';
import { assertTenantFeature, getTenantEntitlements } from './plansAndEntitlements.ts';
import { getQRSessionById } from './ordersAndFloor.ts';
import {
  PlanRestrictionError,
  serializeGuestFeedback,
  serializeSafeTenant,
  validateSafeAppOriginUrl,
  validateSafeHttpsUrl,
  writeAudit,
  type StaffRole,
} from './shared.ts';

// --- A. QR SELF-CHECKOUT + MERCADO PAGO API / WEBHOOK RECONCILIATION ---
function serializeQrPaymentIntent(row: typeof qrPaymentIntents.$inferSelect): QrPaymentIntentRecord {
  return {
    ...row,
    mode: (row.mode as QrPaymentIntentRecord['mode']) || 'full',
    provider: (row.provider as QrPaymentIntentRecord['provider']) || 'mercadopago',
    status: (row.status as QrPaymentIntentRecord['status']) || 'pending',
    orderIdsJson: Array.isArray(row.orderIdsJson) ? row.orderIdsJson : [],
    itemKeysJson: Array.isArray(row.itemKeysJson) ? row.itemKeysJson : [],
    paidAt: row.paidAt ? row.paidAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function createQrPaymentIntent(input: {
  qrSessionId: string;
  mode: 'full' | 'split_equal' | 'selected_items';
  splitPeopleCount?: number;
  itemKeys?: string[];
  tipPesos?: number;
  idempotencyKey?: string;
  publicBaseUrl?: string;
}): Promise<{
  intent: QrPaymentIntentRecord;
  deduplicated: boolean;
  remainingBalanceCents: number;
}> {
  const session = await getQRSessionById(input.qrSessionId);
  if (!session) throw new Error('Sesión QR inválida o expirada.');

  await assertTenantFeature(
    session.tenantId,
    'qrSelfCheckout',
    'Checkout QR Autogestionado en Mesa',
  );

  const [tenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, session.tenantId))
    .limit(1);
  if (!tenant || tenant.status !== 'active') {
    throw new Error('Restaurante no disponible.');
  }
  if (!tenant.mercadoPagoEnabled) {
    throw new Error('Este restaurante aún no habilitó pagos digitales en mesa.');
  }

  const idemKey = String(input.idempotencyKey || `mp-${crypto.randomUUID()}`).trim().slice(0, 80);
  const [existingIdem] = await db
    .select()
    .from(qrPaymentIntents)
    .where(
      and(
        eq(qrPaymentIntents.tenantId, tenant.id),
        eq(qrPaymentIntents.idempotencyKey, idemKey),
      ),
    )
    .limit(1);

  const sessionOrders = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.tenantId, tenant.id),
        eq(orders.qrSessionId, session.id),
        ne(orders.status, 'Rejected'),
        ne(orders.status, 'Cancelled'),
      ),
    );

  const unpaidOrders = sessionOrders.filter((o) => o.paymentStatus === 'unpaid');
  const unpaidTotalCents = unpaidOrders.reduce((acc, o) => acc + o.totalCents, 0);

  const priorApproved = await db
    .select()
    .from(qrPaymentIntents)
    .where(
      and(
        eq(qrPaymentIntents.tenantId, tenant.id),
        eq(qrPaymentIntents.qrSessionId, session.id),
        eq(qrPaymentIntents.status, 'approved'),
      ),
    );
  const priorApprovedAmountCents = priorApproved.reduce((acc, p) => acc + p.amountCents, 0);
  const remainingBalanceCents = Math.max(0, unpaidTotalCents - priorApprovedAmountCents);

  if (existingIdem) {
    return {
      intent: serializeQrPaymentIntent(existingIdem),
      deduplicated: true,
      remainingBalanceCents,
    };
  }

  if (unpaidOrders.length === 0 || remainingBalanceCents <= 0) {
    throw new Error('No hay saldo pendiente por cobrar en esta mesa.');
  }

  const mode: QrPaymentIntentRecord['mode'] =
    input.mode === 'split_equal' || input.mode === 'selected_items' ? input.mode : 'full';
  const splitPeopleCount = Math.max(1, Math.min(20, Math.round(Number(input.splitPeopleCount) || 1)));
  let amountCents = remainingBalanceCents;
  const itemKeysJson: string[] = [];

  if (mode === 'split_equal') {
    amountCents = Math.max(100, Math.ceil(remainingBalanceCents / splitPeopleCount));
  } else if (mode === 'selected_items') {
    const requestedKeys = new Set(Array.isArray(input.itemKeys) ? input.itemKeys.map(String) : []);
    let selectedSum = 0;
    for (const o of unpaidOrders) {
      for (const it of o.itemsJson || []) {
        const key = `${o.id}:${it.id}`;
        if (requestedKeys.has(key)) {
          selectedSum += it.lineTotalCents;
          itemKeysJson.push(key);
        }
      }
    }
    if (selectedSum <= 0) {
      throw new Error('Seleccioná al menos un ítem válido para pagar tu parte.');
    }
    amountCents = Math.min(remainingBalanceCents, selectedSum);
  }

  const tipCents = Math.max(0, Math.min(50_000_000, Math.round(Number(input.tipPesos || 0) * 100)));
  const totalCents = amountCents + tipCents;
  const orderIdsJson = unpaidOrders.map((o) => o.id);

  const mpAccessToken = decryptSecret(tenant.mercadoPagoAccessToken).trim();
  const hasApiToken = Boolean(mpAccessToken);
  const provider: QrPaymentIntentRecord['provider'] = hasApiToken
    ? 'mercadopago'
    : 'mercadopago_simulated';

  const [created] = await db
    .insert(qrPaymentIntents)
    .values({
      tenantId: tenant.id,
      qrSessionId: session.id,
      tableId: session.tableId,
      tableCode: session.tableCode,
      mode,
      splitPeopleCount,
      orderIdsJson,
      itemKeysJson,
      amountCents,
      tipCents,
      totalCents,
      currency: tenant.currency || 'ARS',
      provider,
      externalPreferenceId: '',
      externalPaymentId: '',
      checkoutUrl: tenant.mercadoPagoLink || '',
      status: 'pending',
      idempotencyKey: idemKey,
    })
    .returning();

  let updatedRow = created;

  if (hasApiToken) {
    let publicBase = '';
    if (input.publicBaseUrl && input.publicBaseUrl.startsWith('https://')) {
      try {
        publicBase = validateSafeAppOriginUrl(input.publicBaseUrl);
      } catch {
        publicBase = '';
      }
    }
    const preferencePayload: Record<string, unknown> = {
      items: [
        {
          id: `mesa-${session.tableCode}-${created.id}`,
          title: `${tenant.name} · Mesa ${session.tableCode} (${mode === 'full' ? 'Cuenta Completa' : mode === 'split_equal' ? `1/${splitPeopleCount} Cuenta` : 'Ítems Seleccionados'})`,
          quantity: 1,
          currency_id: tenant.currency || 'ARS',
          unit_price: Number((totalCents / 100).toFixed(2)),
        },
      ],
      external_reference: `restia:${tenant.id}:${created.id}`,
      statement_descriptor: tenant.name.slice(0, 22),
    };
    if (publicBase) {
      preferencePayload.notification_url = `${publicBase}/api/webhooks/mercadopago/${tenant.id}`;
      preferencePayload.back_urls = {
        success: `${publicBase}/qr/${encodeURIComponent(session.token)}`,
        pending: `${publicBase}/qr/${encodeURIComponent(session.token)}`,
        failure: `${publicBase}/qr/${encodeURIComponent(session.token)}`,
      };
      preferencePayload.auto_return = 'approved';
    }

    const mpResp = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${mpAccessToken}`,
        'X-Idempotency-Key': idemKey,
      },
      body: JSON.stringify(preferencePayload),
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    });

    const mpBody = (await mpResp.json().catch(() => ({}))) as {
      id?: string;
      init_point?: string;
      sandbox_init_point?: string;
      message?: string;
      error?: string;
    };

    if (!mpResp.ok || !mpBody.id) {
      await db
        .update(qrPaymentIntents)
        .set({ status: 'cancelled' })
        .where(eq(qrPaymentIntents.id, created.id));
      throw new Error(
        `Mercado Pago API rechazó la preferencia (${mpResp.status}): ${mpBody.message || mpBody.error || 'Verificá tu Access Token'}`,
      );
    }

    const rawCheckoutUrl = String(mpBody.init_point || mpBody.sandbox_init_point || '').trim();
    const checkoutUrl = /^https:\/\//i.test(rawCheckoutUrl) ? rawCheckoutUrl : '';
    const [u] = await db
      .update(qrPaymentIntents)
      .set({
        externalPreferenceId: mpBody.id,
        checkoutUrl,
      })
      .where(eq(qrPaymentIntents.id, created.id))
      .returning();
    if (u) updatedRow = u;
  } else {
    const [u] = await db
      .update(qrPaymentIntents)
      .set({
        externalPreferenceId: `SIM-PREF-${created.id}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        checkoutUrl: tenant.mercadoPagoLink || '',
      })
      .where(eq(qrPaymentIntents.id, created.id))
      .returning();
    if (u) updatedRow = u;
  }

  return {
    intent: serializeQrPaymentIntent(updatedRow),
    deduplicated: false,
    remainingBalanceCents,
  };
}

export async function reconcileQrPaymentIntent(params: {
  tenantId: number;
  intentId: number;
  externalPaymentId?: string;
  actorEmail?: string;
}): Promise<{
  intent: QrPaymentIntentRecord;
  alreadyProcessed: boolean;
  paidOrderIds: number[];
  closedAllUnpaid: boolean;
}> {
  const result = await db.transaction(async (tx) => {
    const [intent] = await tx
      .select()
      .from(qrPaymentIntents)
      .where(
        and(
          eq(qrPaymentIntents.id, params.intentId),
          eq(qrPaymentIntents.tenantId, params.tenantId),
        ),
      )
      .limit(1);

    if (!intent) {
      throw new Error('Intención de pago QR no encontrada.');
    }
    if (intent.status === 'approved') {
      return {
        intent,
        alreadyProcessed: true,
        paidOrderIds: [] as number[],
        closedAllUnpaid: false,
      };
    }

    const now = new Date();
    const extPayId =
      params.externalPaymentId?.trim() ||
      intent.externalPaymentId ||
      `MP-${intent.id}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

    const [updatedIntent] = await tx
      .update(qrPaymentIntents)
      .set({
        status: 'approved',
        externalPaymentId: extPayId,
        paidAt: now,
      })
      .where(eq(qrPaymentIntents.id, intent.id))
      .returning();

    const sessionOrders = await tx
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.tenantId, params.tenantId),
          eq(orders.qrSessionId, intent.qrSessionId),
          ne(orders.status, 'Rejected'),
          ne(orders.status, 'Cancelled'),
        ),
      );
    const unpaidOrders = sessionOrders.filter((o) => o.paymentStatus === 'unpaid');
    const unpaidTotalCents = unpaidOrders.reduce((acc, o) => acc + o.totalCents, 0);

    const allApprovedForSession = await tx
      .select()
      .from(qrPaymentIntents)
      .where(
        and(
          eq(qrPaymentIntents.tenantId, params.tenantId),
          eq(qrPaymentIntents.qrSessionId, intent.qrSessionId),
          eq(qrPaymentIntents.status, 'approved'),
        ),
      );
    const totalPaidOnSessionCents = allApprovedForSession.reduce((acc, p) => acc + p.amountCents, 0);

    const shouldCloseAll =
      intent.mode === 'full' ||
      (unpaidTotalCents > 0 && totalPaidOnSessionCents >= unpaidTotalCents - 100);

    let paidOrderIds: number[] = [];
    if (shouldCloseAll && unpaidOrders.length > 0) {
      paidOrderIds = unpaidOrders.map((o) => o.id);
      await tx
        .update(orders)
        .set({ paymentStatus: 'paid', updatedAt: now })
        .where(and(eq(orders.tenantId, params.tenantId), inArray(orders.id, paidOrderIds)));

      await tx
        .update(tableRequests)
        .set({ status: 'resolved', resolvedAt: now })
        .where(
          and(
            eq(tableRequests.tenantId, params.tenantId),
            eq(tableRequests.qrSessionId, intent.qrSessionId),
            eq(tableRequests.type, 'request_bill'),
            eq(tableRequests.status, 'pending'),
          ),
        );
    }

    const [sessionRow] = await tx
      .select({ branchId: qrSessions.branchId })
      .from(qrSessions)
      .where(eq(qrSessions.id, intent.qrSessionId))
      .limit(1);

    let [openReg] = sessionRow
      ? await tx
          .select()
          .from(cashRegisters)
          .where(
            and(
              eq(cashRegisters.tenantId, params.tenantId),
              eq(cashRegisters.branchId, sessionRow.branchId),
              eq(cashRegisters.status, 'open'),
            ),
          )
          .limit(1)
      : [];
    if (!openReg) {
      [openReg] = await tx
        .select()
        .from(cashRegisters)
        .where(and(eq(cashRegisters.tenantId, params.tenantId), eq(cashRegisters.status, 'open')))
        .orderBy(desc(cashRegisters.id))
        .limit(1);
    }

    if (openReg) {
      await tx.insert(cashMovements).values({
        tenantId: params.tenantId,
        registerId: openReg.id,
        type: 'income',
        category: 'venta_qr',
        paymentMethod: 'mercadopago',
        amountCents: updatedIntent.totalCents,
        description: `Cobro QR Mercado Pago Mesa ${updatedIntent.tableCode} (Ref ${extPayId})${updatedIntent.tipCents > 0 ? ` incl. propina $${Math.round(updatedIntent.tipCents / 100)}` : ''}`,
        orderId: paidOrderIds[0] || updatedIntent.orderIdsJson[0] || null,
        actorEmail: params.actorEmail || 'mercadopago_webhook',
      });
    }

    return {
      intent: updatedIntent,
      alreadyProcessed: false,
      paidOrderIds,
      closedAllUnpaid: shouldCloseAll,
    };
  });

  if (!result.alreadyProcessed) {
    await writeAudit({
      tenantId: params.tenantId,
      actorUid: params.actorEmail ? 'staff' : 'webhook',
      actorEmail: params.actorEmail || 'mercadopago@webhook',
      actorRole: params.actorEmail ? 'waiter' : 'system',
      action: 'QR_PAYMENT_APPROVED',
      entityType: 'QrPaymentIntent',
      entityId: String(result.intent.id),
      details: `Cobro QR Mesa ${result.intent.tableCode} acreditado por $${Math.round(result.intent.totalCents / 100)} (${result.intent.externalPaymentId}).`,
    });
  }

  return {
    intent: serializeQrPaymentIntent(result.intent),
    alreadyProcessed: result.alreadyProcessed,
    paidOrderIds: result.paidOrderIds,
    closedAllUnpaid: result.closedAllUnpaid,
  };
}

function verifyMercadoPagoSignatureHeader(
  secret: string,
  xSignature: string,
  xRequestId: string,
  dataId: string,
): boolean {
  if (!secret) return false;
  if (!xSignature || !dataId) return false;
  const parts = Object.fromEntries(
    xSignature.split(',').map((kv) => {
      const [k, v] = kv.trim().split('=');
      return [String(k || '').trim(), String(v || '').trim()];
    }),
  );
  const ts = parts.ts || '';
  const v1 = (parts.v1 || '').toLowerCase();
  if (!ts || !v1 || !/^\d{9,16}$/.test(ts)) return false;
  const tsNum = Number(ts);
  const tsMs = tsNum > 1e12 ? tsNum : tsNum * 1000;
  const ageMs = Date.now() - tsMs;
  if (!Number.isFinite(tsMs) || ageMs > 15 * 60_000 || ageMs < -5 * 60_000) {
    return false;
  }

  const checkId = (candidateId: string): boolean => {
    const manifest = `id:${candidateId};request-id:${xRequestId};ts:${ts};`;
    const computed = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
    try {
      const a = Buffer.from(computed, 'utf8');
      const b = Buffer.from(v1, 'utf8');
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    } catch {
      return false;
    }
  };
  return checkId(dataId) || checkId(dataId.toLowerCase());
}

export async function processMercadoPagoWebhook(params: {
  tenantId: number;
  body: Record<string, unknown>;
  queryDataId?: string;
  xSignature?: string;
  xRequestId?: string;
}) {
  const [tenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, params.tenantId))
    .limit(1);
  if (!tenant) throw new Error('Restaurante no encontrado.');

  const mpWebhookSecret = decryptSecret(tenant.mercadoPagoWebhookSecret).trim();
  const mpAccessToken = decryptSecret(tenant.mercadoPagoAccessToken).trim();

  if (!mpWebhookSecret) {
    throw new Error(
      'Cobro automático de Mercado Pago no configurado: falta la clave secreta de firma (x-signature).',
    );
  }

  const bodyData = (params.body?.data || {}) as Record<string, unknown>;
  const dataId = String(params.queryDataId || bodyData.id || params.body?.id || '').trim();

  if (!dataId) {
    throw new Error('Falta el identificador de pago para validar la notificación de Mercado Pago.');
  }
  const okSig = verifyMercadoPagoSignatureHeader(
    mpWebhookSecret,
    params.xSignature || '',
    params.xRequestId || '',
    dataId,
  );
  if (!okSig) {
    throw new Error('Firma de seguridad de Mercado Pago inválida.');
  }

  let externalRef = '';
  let paymentStatus = '';
  let externalPaymentId = dataId;
  let verifiedAmountPesos: number | undefined;
  let verifiedCurrencyId: string | undefined;

  if (mpAccessToken) {
    const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(dataId)}`, {
      headers: { Authorization: `Bearer ${mpAccessToken}` },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (!mpRes.ok) {
      throw new Error(`No se pudo verificar el pago ${dataId} en Mercado Pago (${mpRes.status}).`);
    }
    const mpJson = (await mpRes.json()) as {
      id?: string | number;
      status?: string;
      external_reference?: string;
      transaction_amount?: number;
      currency_id?: string;
      transaction_details?: { total_paid_amount?: number };
    };
    externalRef = String(mpJson.external_reference || '').trim();
    paymentStatus = String(mpJson.status || '').toLowerCase();
    externalPaymentId = String(mpJson.id || dataId);
    const rawAmount =
      mpJson.transaction_amount ?? mpJson.transaction_details?.total_paid_amount;
    verifiedAmountPesos = rawAmount !== undefined ? Number(rawAmount) : Number.NaN;
    verifiedCurrencyId = String(mpJson.currency_id || '').trim().toUpperCase();
  } else {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'Falta configurar el Access Token de Mercado Pago para verificar acreditaciones en la API oficial.',
      );
    }
    externalRef = String(params.body?.external_reference || '').trim();
    paymentStatus = String(params.body?.status || '').trim().toLowerCase();
    if (params.body?.transaction_amount !== undefined) {
      verifiedAmountPesos = Number(params.body.transaction_amount);
    }
    if (params.body?.currency_id !== undefined) {
      verifiedCurrencyId = String(params.body.currency_id).trim().toUpperCase();
    }
  }

  const match = externalRef.match(/^restia:(\d+):(\d+)$/);
  if (!match) {
    return { ignored: true, reason: 'Notificación sin referencia de cobro de SIBERICA.' };
  }
  const refTenantId = Number(match[1]);
  const intentId = Number(match[2]);
  if (refTenantId !== params.tenantId) {
    throw new Error('La referencia de pago no corresponde al restaurante.');
  }

  const [intent] = await db
    .select()
    .from(qrPaymentIntents)
    .where(
      and(
        eq(qrPaymentIntents.id, intentId),
        eq(qrPaymentIntents.tenantId, params.tenantId),
      ),
    )
    .limit(1);
  if (!intent) {
    throw new Error('Intención de pago QR no encontrada.');
  }

  const expectedCurrency = String(intent.currency || tenant.currency || 'ARS').trim().toUpperCase();
  if (mpAccessToken || verifiedCurrencyId !== undefined) {
    if (!verifiedCurrencyId || verifiedCurrencyId !== expectedCurrency) {
      throw new Error(
        `La moneda del pago (${verifiedCurrencyId || 'desconocida'}) no coincide con ${expectedCurrency}.`,
      );
    }
  }
  if (mpAccessToken || verifiedAmountPesos !== undefined) {
    const paidAmountCents = Math.round(Number(verifiedAmountPesos) * 100);
    if (!Number.isFinite(paidAmountCents) || paidAmountCents <= 0 || Math.abs(paidAmountCents - intent.totalCents) > 1) {
      throw new Error(
        'El importe acreditado en Mercado Pago no coincide con el total del cobro QR.',
      );
    }
  }

  if (paymentStatus !== 'approved') {
    await db
      .update(qrPaymentIntents)
      .set({
        status: paymentStatus === 'rejected' || paymentStatus === 'cancelled' ? paymentStatus : 'pending',
        externalPaymentId: externalPaymentId || '',
      })
      .where(and(eq(qrPaymentIntents.id, intentId), eq(qrPaymentIntents.tenantId, params.tenantId)));
    return {
      ignored: paymentStatus === '',
      status: paymentStatus || 'pending',
      reconciled: null,
    };
  }

  const reconciled = await reconcileQrPaymentIntent({
    tenantId: params.tenantId,
    intentId,
    externalPaymentId,
  });
  return { ignored: false, status: 'approved', reconciled };
}

export async function confirmQrPaymentIntentByStaff(
  actor: { uid: string; email: string; role: StaffRole; tenantId: number },
  intentId: number,
) {
  await assertTenantFeature(
    actor.tenantId,
    'qrSelfCheckout',
    'Checkout QR Autogestionado en Mesa',
  );
  return reconcileQrPaymentIntent({
    tenantId: actor.tenantId,
    intentId,
    actorEmail: actor.email,
  });
}

// --- B. ENCUESTA RELÁMPAGO 1★–5★ + RESEÑAS GOOGLE MAPS & ALERTA PRIVADA ---
export async function updateTenantReputationSettings(
  actor: { uid: string; email: string; tenantId: number },
  input: {
    googleMapsReviewUrl?: string;
    feedbackPromptEnabled?: boolean;
    publicBookingEnabled?: boolean;
    avgTurnMinutes?: number;
  },
) {
  const ent = await getTenantEntitlements(actor.tenantId);
  if (ent.isSubscriptionBlocked) {
    throw new PlanRestrictionError(
      ent.blockReason || 'Tu suscripción no está activa.',
      'SUBSCRIPTION_EXPIRED',
      402,
    );
  }
  if (!ent.plan.featuresJson.guestFeedbackAndMaps && !ent.plan.featuresJson.publicReservations) {
    throw new PlanRestrictionError(
      'Reputación Google Maps y Reservas Online requieren plan Pro o superior.',
      'PLAN_UPGRADE_REQUIRED',
      403,
    );
  }

  const googleMapsReviewUrl = validateSafeHttpsUrl(
    input.googleMapsReviewUrl,
    'El link de reseñas de Google Maps',
  );
  const avgTurnMinutes = Math.max(
    10,
    Math.min(180, Math.round(Number(input.avgTurnMinutes || 35))),
  );

  const [updated] = await db
    .update(tenants)
    .set({
      googleMapsReviewUrl,
      feedbackPromptEnabled:
        typeof input.feedbackPromptEnabled === 'boolean' ? input.feedbackPromptEnabled : true,
      publicBookingEnabled:
        typeof input.publicBookingEnabled === 'boolean' ? input.publicBookingEnabled : true,
      avgTurnMinutes,
    })
    .where(eq(tenants.id, actor.tenantId))
    .returning();
  if (!updated) throw new Error('Restaurante no encontrado.');

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'REPUTATION_SETTINGS_UPDATED',
    entityType: 'Tenant',
    entityId: String(updated.id),
    details: `Reservas y Reseñas Google actualizadas (Encuesta ${updated.feedbackPromptEnabled ? 'ON' : 'OFF'}, Reservas públicas ${updated.publicBookingEnabled ? 'ON' : 'OFF'}).`,
  });

  return serializeSafeTenant(updated);
}

export async function submitGuestFeedback(input: {
  qrSessionId: string;
  rating: number;
  comment?: string;
  guestName?: string;
  guestContact?: string;
}): Promise<{
  feedback: GuestFeedbackRecord;
  googleMapsReviewUrl: string;
  isNegativeAlert: boolean;
}> {
  const session = await getQRSessionById(input.qrSessionId);
  if (!session) throw new Error('Sesión QR inválida o expirada.');

  await assertTenantFeature(
    session.tenantId,
    'guestFeedbackAndMaps',
    'Encuesta Relámpago & Reseñas Google Maps',
  );

  const rating = Math.round(Number(input.rating));
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new Error('Elegí una calificación entre 1 y 5 estrellas.');
  }

  const [tenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, session.tenantId))
    .limit(1);
  if (!tenant) throw new Error('Restaurante no encontrado.');

  const routedTo = rating >= 4 ? 'google_maps' : 'private_alert';
  const comment = String(input.comment || '').trim().slice(0, 600);
  const guestName = String(input.guestName || '').trim().slice(0, 80);
  const guestContact = String(input.guestContact || '').trim().slice(0, 120);

  const [saved] = await db
    .insert(guestFeedbacks)
    .values({
      tenantId: session.tenantId,
      tableId: session.tableId,
      tableCode: session.tableCode,
      qrSessionId: session.id,
      rating,
      comment,
      guestName,
      guestContact,
      routedTo,
      status: routedTo === 'private_alert' ? 'new' : 'resolved',
    })
    .onConflictDoUpdate({
      target: [guestFeedbacks.qrSessionId],
      set: {
        rating,
        comment,
        guestName,
        guestContact,
        routedTo,
        status: routedTo === 'private_alert' ? 'new' : 'resolved',
      },
    })
    .returning();

  return {
    feedback: serializeGuestFeedback(saved),
    googleMapsReviewUrl: rating >= 4 ? tenant.googleMapsReviewUrl || '' : '',
    isNegativeAlert: routedTo === 'private_alert',
  };
}

export async function updateGuestFeedbackStatus(
  actor: { uid: string; email: string; role: StaffRole; tenantId: number },
  feedbackId: number,
  status: 'new' | 'acknowledged' | 'resolved',
  staffNotes?: string,
): Promise<GuestFeedbackRecord> {
  await assertTenantFeature(
    actor.tenantId,
    'guestFeedbackAndMaps',
    'Encuesta Relámpago & Reseñas Google Maps',
  );
  if (actor.role === 'waiter') {
    await assertTenantFeature(actor.tenantId, 'waiterApp', 'App Mozos & Salón');
  }
  if (!['new', 'acknowledged', 'resolved'].includes(status)) {
    throw new Error('Estado de feedback inválido.');
  }
  const [updated] = await db
    .update(guestFeedbacks)
    .set({
      status,
      ...(staffNotes !== undefined ? { staffNotes: staffNotes.trim().slice(0, 500) } : {}),
      resolvedByEmail: status === 'resolved' ? actor.email : '',
      resolvedAt: status === 'resolved' ? new Date() : null,
    })
    .where(and(eq(guestFeedbacks.id, feedbackId), eq(guestFeedbacks.tenantId, actor.tenantId)))
    .returning();
  if (!updated) throw new Error('Encuesta no encontrada.');

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'GUEST_FEEDBACK_UPDATED',
    entityType: 'GuestFeedback',
    entityId: String(updated.id),
    details: `Feedback Mesa ${updated.tableCode} (${updated.rating}★) → ${status}.`,
  });

  return serializeGuestFeedback(updated);
}

// --- C. RESERVAS ONLINE PÚBLICAS ---
export async function getPublicVenueBySlug(slug: string) {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, cleanSlug)).limit(1);
  if (!tenant || tenant.status !== 'active') {
    throw new Error('Restaurante no encontrado o inactivo.');
  }
  await assertTenantFeature(
    tenant.id,
    'publicReservations',
    'Reservas Online',
  );
  if (!tenant.publicBookingEnabled) {
    throw new Error('Este local pausó momentáneamente las reservas online.');
  }

  const [tenantBranches, tenantTables] = await Promise.all([
    db
      .select()
      .from(branches)
      .where(and(eq(branches.tenantId, tenant.id), eq(branches.isActive, true)))
      .orderBy(asc(branches.id)),
    db.select().from(tables).where(eq(tables.tenantId, tenant.id)),
  ]);

  const serviceTables = tenantTables.filter((t) => t.code !== 'MOSTRADOR');
  const availableTablesCount = serviceTables.filter((t) => t.status === 'available').length;
  const totalTablesCount = serviceTables.length;
  const maxTableSeats = serviceTables.reduce((m, t) => Math.max(m, t.seats), 4);
  const avgTurn = Math.max(10, tenant.avgTurnMinutes || 35);

  return {
    tenant: {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      city: tenant.city,
      avgTurnMinutes: avgTurn,
      googleMapsReviewUrl: tenant.googleMapsReviewUrl,
    },
    branches: tenantBranches.map((b) => ({
      id: b.id,
      name: b.name,
      address: b.address,
      phone: b.phone,
    })),
    occupancy: {
      totalTablesCount,
      availableTablesCount,
      maxTableSeats,
    },
  };
}

export async function createPublicReservation(
  slug: string,
  input: {
    branchId?: number;
    customerName: string;
    customerPhone?: string;
    partySize: number;
    reservedFor: string;
    notes?: string;
  },
) {
  const venue = await getPublicVenueBySlug(slug);
  const customerName = String(input.customerName || '').trim().slice(0, 80);
  if (customerName.length < 2) throw new Error('Ingresá tu nombre para la reserva.');
  const customerPhone = String(input.customerPhone || '').trim().slice(0, 40);
  if (customerPhone.length < 6) {
    throw new Error('Ingresá un WhatsApp o teléfono de contacto válido.');
  }

  const partySize = Math.max(1, Math.min(24, Math.round(Number(input.partySize) || 2)));
  const reservedDate = new Date(input.reservedFor);
  if (Number.isNaN(reservedDate.getTime()) || reservedDate.getTime() < Date.now() - 10 * 60_000) {
    throw new Error('Elegí una fecha y horario futuros válidos para tu reserva.');
  }

  const branchId =
    venue.branches.find((b) => b.id === Number(input.branchId))?.id || venue.branches[0]?.id;
  if (!branchId) throw new Error('No hay sucursal disponible para reservas.');

  const candidateTables = await db
    .select()
    .from(tables)
    .where(and(eq(tables.tenantId, venue.tenant.id), eq(tables.branchId, branchId)))
    .orderBy(asc(tables.seats), asc(tables.code));

  const eligibleTables = candidateTables.filter(
    (t) => t.code !== 'MOSTRADOR' && t.seats >= partySize,
  );
  if (eligibleTables.length === 0) {
    throw new Error(
      `No hay mesas individuales para ${partySize} personas en esa sucursal. Comunicate con el local para coordinar mesas especiales.`,
    );
  }

  const settings = await getSaasSettings();
  const blockMs = Math.max(30, settings.reservationBlockMinutes || 90) * 60_000;
  const existingRes = await db
    .select()
    .from(reservations)
    .where(
      and(
        eq(reservations.tenantId, venue.tenant.id),
        eq(reservations.status, 'confirmed'),
      ),
    );

  const freeTable = eligibleTables.find((t) => {
    const conflicts = existingRes.some(
      (r) =>
        r.tableId === t.id &&
        Math.abs(new Date(r.reservedFor).getTime() - reservedDate.getTime()) < blockMs,
    );
    return !conflicts;
  });

  if (!freeTable) {
    throw new Error(
      'No quedan mesas disponibles en ese horario exacto. Probá otro horario cercano o contactá al local.',
    );
  }

  const [created] = await db
    .insert(reservations)
    .values({
      tenantId: venue.tenant.id,
      branchId: freeTable.branchId,
      tableId: freeTable.id,
      tableCode: freeTable.code,
      customerName,
      customerPhone,
      partySize,
      reservedFor: reservedDate,
      status: 'confirmed',
      notes: String(input.notes || '').trim().slice(0, 250) || 'Reserva online web',
      createdByEmail: `web:${customerPhone}`,
    })
    .returning();

  const msDiff = reservedDate.getTime() - Date.now();
  let updatedTable = freeTable;
  if (msDiff <= blockMs && freeTable.status === 'available') {
    const [u] = await db
      .update(tables)
      .set({ status: 'reserved' })
      .where(eq(tables.id, freeTable.id))
      .returning();
    if (u) updatedTable = u;
  }

  return { reservation: created, table: updatedTable, tenantId: venue.tenant.id };
}
