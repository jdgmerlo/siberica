import crypto from 'node:crypto';
import { and, asc, desc, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { hashPassword } from '../../../server/authSession.ts';
import { decryptSecret } from '../../../server/cryptoSecrets.ts';
import { dispatchTransactionalEmail } from '../../../server/messaging.ts';
import {
  invalidateTenantEntitlementsCache,
  invalidateTenantMenuCache,
} from '../../../server/redisCache.ts';
import { createPool, db } from '../index.ts';
import { runWithGlobalRls } from '../rls.ts';
import {
  branches,
  categories,
  diningRooms,
  fiscalConfigs,
  memberships,
  onboardingVerifications,
  planChangeRequests,
  saasSettings,
  subscriptionInvoices,
  tables,
  tenants,
  users,
  type PendingOnboardingPayloadJson,
} from '../schema.ts';
import type { SubscriptionInvoiceRecord } from '../../types.ts';
import {
  canonicalizePhoneForUniqueness,
  normalizeCuitDigits,
  validateArgentineCuit,
  validateOnboardingPhone,
} from '../../utils/argentinaValidation.ts';
import { DEMO_SANDBOX_SLUG } from './demoSandbox.ts';
import { getSaasSettings } from './saasSettings.ts';
import {
  ensureDefaultSaasPlans,
  getSaasPlanByCode,
  getTenantEntitlements,
  listSaasPlans,
} from './plansAndEntitlements.ts';
import {
  serializePlanChangeRequest,
  serializeSafeTenant,
  validateSafeAppOriginUrl,
  writeAudit,
  type BillingCycle,
  type StaffRole,
  type SubscriptionStatus,
  type TenantStatus,
} from './shared.ts';

async function assertUniqueOnboardingIdentity(
  executor: Pick<typeof db, 'select'>,
  params: {
    cuitDigits?: string;
    phoneCanonical: string;
    excludeEmail?: string;
  },
) {
  const now = new Date();

  const existingBranchPhones = await executor
    .select({ phone: branches.phone })
    .from(branches)
    .innerJoin(tenants, eq(branches.tenantId, tenants.id))
    .where(ne(tenants.slug, DEMO_SANDBOX_SLUG));

  const phoneTaken = existingBranchPhones.some((row) => {
    const normalized = canonicalizePhoneForUniqueness(row.phone);
    return normalized.length >= 8 && normalized === params.phoneCanonical;
  });
  if (phoneTaken) {
    throw new Error(
      'Ya existe un restaurante o período de prueba registrado con ese WhatsApp/teléfono. Iniciá sesión con tu cuenta existente o usá otro número comercial.',
    );
  }

  const activePendings = await executor
    .select({
      email: onboardingVerifications.email,
      payloadJson: onboardingVerifications.payloadJson,
    })
    .from(onboardingVerifications)
    .where(
      and(
        isNull(onboardingVerifications.verifiedAt),
        gt(onboardingVerifications.expiresAt, now),
        ...(params.excludeEmail ? [ne(onboardingVerifications.email, params.excludeEmail)] : []),
      ),
    );

  if (
    activePendings.some((p) => {
      const normalized = canonicalizePhoneForUniqueness(p.payloadJson?.phone);
      return normalized.length >= 8 && normalized === params.phoneCanonical;
    })
  ) {
    throw new Error(
      'Ese WhatsApp/teléfono ya tiene una verificación de alta en curso con otro correo. Revisá el correo original o aguardá unos minutos.',
    );
  }

  if (params.cuitDigits) {
    const existingFiscalCuits = await executor
      .select({ cuit: fiscalConfigs.cuit })
      .from(fiscalConfigs)
      .innerJoin(tenants, eq(fiscalConfigs.tenantId, tenants.id))
      .where(ne(tenants.slug, DEMO_SANDBOX_SLUG));

    const cuitTaken = existingFiscalCuits.some(
      (row) => normalizeCuitDigits(row.cuit) === params.cuitDigits,
    );
    if (cuitTaken) {
      throw new Error(
        'Ya existe un restaurante registrado con ese CUIT. Iniciá sesión en Acceso Staff o contactanos para agregar una sucursal.',
      );
    }

    if (
      activePendings.some(
        (p) => normalizeCuitDigits(p.payloadJson?.cuit) === params.cuitDigits,
      )
    ) {
      throw new Error(
        'Ese CUIT ya tiene una verificación de alta en curso con otro correo. Revisá el correo original o aguardá unos minutos.',
      );
    }
  }
}

// --- SELF-SERVICE PUBLIC ONBOARDING ---
export async function startPublicOnboarding(input: {
  restaurantName: string;
  city: string;
  branchName?: string;
  branchAddress?: string;
  cuit?: string;
  phone: string;
  adminName?: string;
  adminEmail: string;
  password: string;
  planCode: string;
  billingCycle?: BillingCycle;
  startMode?: 'trial' | 'pay_now';
  paymentGateway?: 'mercadopago_saas' | 'card_recurring' | 'transfer';
  cardLast4?: string;
}) {
  const restaurantName = String(input.restaurantName || '').trim().slice(0, 90);
  if (restaurantName.length < 2) {
    throw new Error('Ingresá el nombre comercial del restaurante (mínimo 2 caracteres).');
  }
  const city = String(input.city || '').trim().slice(0, 80) || 'Buenos Aires';

  const rawCuit = String(input.cuit || '').trim();
  let formattedCuit: string | undefined;
  let cuitDigits: string | undefined;
  if (rawCuit.length > 0) {
    const cuitCheck = validateArgentineCuit(rawCuit);
    if (!cuitCheck.valid) {
      throw new Error(cuitCheck.error);
    }
    formattedCuit = cuitCheck.formatted;
    cuitDigits = cuitCheck.digits;
  }

  const phoneCheck = validateOnboardingPhone(input.phone);
  if (!phoneCheck.valid) {
    throw new Error(phoneCheck.error);
  }

  const adminEmail = String(input.adminEmail || '').trim().toLowerCase();
  if (!adminEmail || !adminEmail.includes('@')) {
    throw new Error('Ingresá un correo electrónico válido para la administración.');
  }
  if (!input.password || input.password.length < 6) {
    throw new Error('La contraseña debe tener al menos 6 caracteres.');
  }

  const verificationCode = String(crypto.randomInt(100000, 999999));
  const codeHash = crypto.createHash('sha256').update(verificationCode).digest('hex');
  const expiresAt = new Date(Date.now() + 15 * 60_000);

  const { row, chosenPlan } = await runWithGlobalRls(createPool(), async () => {
    const [existingUser] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, adminEmail))
      .limit(1);
    if (existingUser) {
      throw new Error(
        'Ya existe una cuenta registrada con ese correo. Iniciá sesión desde Acceso Staff o utilizá otro correo.',
      );
    }

    await assertUniqueOnboardingIdentity(db, {
      cuitDigits,
      phoneCanonical: phoneCheck.canonicalKey,
      excludeEmail: adminEmail,
    });

    const activePlans = await listSaasPlans(true);
    const planFound = activePlans.find(
      (p) => p.code.toLowerCase() === String(input.planCode || 'Pro').trim().toLowerCase(),
    );
    if (!planFound) {
      throw new Error('El plan seleccionado no se encuentra disponible.');
    }

    const billingCycle: BillingCycle = input.billingCycle === 'annual' ? 'annual' : 'monthly';
    const startMode = input.startMode === 'pay_now' ? 'pay_now' : 'trial';
    const { salt, hash } = hashPassword(input.password);
    const adminName =
      String(input.adminName || '').trim().slice(0, 80) || `Admin ${restaurantName}`;

    const payloadJson: PendingOnboardingPayloadJson = {
      restaurantName,
      city,
      branchName: String(input.branchName || '').trim().slice(0, 80) || 'Casa Central',
      branchAddress: String(input.branchAddress || '').trim().slice(0, 140) || city,
      ...(formattedCuit ? { cuit: formattedCuit } : {}),
      phone: phoneCheck.storagePhone,
      adminName,
      adminEmail,
      passwordSalt: salt,
      passwordHash: hash,
      planCode: planFound.code,
      billingCycle,
      startMode,
      paymentGateway: input.paymentGateway || 'card_recurring',
      cardLast4: String(input.cardLast4 || '').replace(/\D/g, '').slice(-4),
    };

    await db
      .delete(onboardingVerifications)
      .where(
        and(eq(onboardingVerifications.email, adminEmail), isNull(onboardingVerifications.verifiedAt)),
      );

    const [insertedRow] = await db
      .insert(onboardingVerifications)
      .values({
        email: adminEmail,
        codeHash,
        payloadJson,
        expiresAt,
      })
      .returning();

    return { row: insertedRow, chosenPlan: planFound };
  });

  const emailDispatch = await dispatchTransactionalEmail({
    tenantId: null,
    to: adminEmail,
    subject: `SIBERICA — Tu código de activación (${verificationCode})`,
    text: `¡Bienvenido a SIBERICA!\n\nTu código de verificación de 6 dígitos para "${restaurantName}" (Plan ${chosenPlan.code}) es: ${verificationCode}\nExpira en 15 minutos.`,
    eventType: 'onboarding_otp',
  });

  console.log(
    `[SIBERICA Onboarding] Código de verificación para ${adminEmail} (${restaurantName} · WhatsApp ${phoneCheck.storagePhone} · Plan ${chosenPlan.code}): ${verificationCode} [Email status: ${emailDispatch.status}]`,
  );

  return {
    verificationId: row.id,
    email: adminEmail,
    planCode: chosenPlan.code,
    expiresAt: expiresAt.toISOString(),
    emailDeliveryStatus: emailDispatch.status,
    verificationCodePreview: emailDispatch.status === 'sent' ? undefined : verificationCode,
  };
}

export async function verifyAndProvisionOnboarding(input: {
  verificationId: number;
  email: string;
  code: string;
}) {
  const cleanEmail = String(input.email || '').trim().toLowerCase();
  const cleanCode = String(input.code || '').replace(/\D/g, '').slice(0, 6);
  const verificationId = Number(input.verificationId);

  if (!Number.isInteger(verificationId) || verificationId <= 0 || !cleanEmail) {
    throw new Error('Solicitud de verificación inválida.');
  }
  if (cleanCode.length !== 6) {
    throw new Error('Ingresá el código numérico de 6 dígitos.');
  }

  const codeHash = crypto.createHash('sha256').update(cleanCode).digest('hex');
  const now = new Date();

  const provisioned = await runWithGlobalRls(createPool(), async () =>
    db.transaction(async (tx) => {
      const [pending] = await tx
        .select()
        .from(onboardingVerifications)
        .where(
          and(
            eq(onboardingVerifications.id, verificationId),
            eq(onboardingVerifications.email, cleanEmail),
            isNull(onboardingVerifications.verifiedAt),
            gt(onboardingVerifications.expiresAt, now),
          ),
        )
        .limit(1);

      if (!pending) {
        throw new Error('El código de verificación expiró o no existe. Solicitá uno nuevo.');
      }
      if (pending.codeHash !== codeHash) {
        throw new Error('El código de verificación ingresado es incorrecto.');
      }

      const [dupUser] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, cleanEmail))
        .limit(1);
      if (dupUser) {
        throw new Error('Este correo ya completó un registro anteriormente.');
      }

      const payload = pending.payloadJson;
      const phoneCheck = validateOnboardingPhone(payload.phone);
      if (!phoneCheck.valid) {
        throw new Error(phoneCheck.error);
      }

      let optionalCuitFormatted: string | undefined;
      let optionalCuitDigits: string | undefined;
      if (payload.cuit && String(payload.cuit).trim().length > 0) {
        const cuitCheck = validateArgentineCuit(payload.cuit);
        if (!cuitCheck.valid) {
          throw new Error(cuitCheck.error);
        }
        optionalCuitFormatted = cuitCheck.formatted;
        optionalCuitDigits = cuitCheck.digits;
      }

      // Deterministic transaction-scoped advisory locks prevent concurrent race registrations
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`siberica_onboard_phone:${phoneCheck.canonicalKey}`})::bigint)`,
      );
      if (optionalCuitDigits) {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${`siberica_onboard_cuit:${optionalCuitDigits}`})::bigint)`,
        );
      }

      await assertUniqueOnboardingIdentity(tx, {
        cuitDigits: optionalCuitDigits,
        phoneCanonical: phoneCheck.canonicalKey,
        excludeEmail: cleanEmail,
      });

      const plan = await getSaasPlanByCode(payload.planCode);

      const baseSlug = payload.restaurantName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const slug = `${baseSlug || 'restaurante'}-${crypto.randomUUID().slice(0, 4)}`;

      const isFreePlan = plan.monthlyPriceCents === 0 && plan.annualPriceCents === 0;
      const isTrial = !isFreePlan && payload.startMode !== 'pay_now' && plan.trialDays > 0;
      const trialEndsAt = isTrial
        ? new Date(now.getTime() + plan.trialDays * 24 * 60 * 60_000)
        : null;
      const periodDays = payload.billingCycle === 'annual' ? 365 : 30;
      const currentPeriodEnd = isFreePlan
        ? null
        : isTrial
          ? trialEndsAt
          : new Date(now.getTime() + periodDays * 24 * 60 * 60_000);

      const gwLabel = isFreePlan
        ? 'Starter Free ($0/mes · sin tarjeta)'
        : payload.paymentGateway === 'mercadopago_saas'
          ? 'Mercado Pago Suscripciones'
          : payload.paymentGateway === 'transfer'
            ? 'Transferencia Bancaria'
            : `Tarjeta Débito/Crédito${payload.cardLast4 ? ` •••• ${payload.cardLast4}` : ''}`;

      const activeSettings = await getSaasSettings();
      const [tenant] = await tx
        .insert(tenants)
        .values({
          name: payload.restaurantName,
          slug,
          city: payload.city,
          currency: 'ARS',
          plan: plan.code,
          status: 'active',
          billingCycle: payload.billingCycle,
          subscriptionStatus: isTrial ? 'trialing' : 'active',
          trialEndsAt,
          currentPeriodEnd,
          autoRenew: isFreePlan ? false : true,
          billingEmail: payload.adminEmail,
          paymentMethodLabel: isTrial ? 'Período de prueba (sin cargo aún)' : gwLabel,
          onboardingStep: 1,
          onboardingCompleted: false,
          appVersion: activeSettings.systemVersion || '1.0.0',
        })
        .returning();

      const [branch] = await tx
        .insert(branches)
        .values({
          tenantId: tenant.id,
          name: payload.branchName || 'Casa Central',
          address: payload.branchAddress || payload.city,
          phone: phoneCheck.storagePhone,
          isActive: true,
        })
        .returning();

      if (optionalCuitFormatted) {
        await tx.insert(fiscalConfigs).values({
          tenantId: tenant.id,
          legalName: payload.restaurantName,
          cuit: optionalCuitFormatted,
          taxCondition: 'Responsable Inscripto',
          pointOfSale: '0001',
          emissionMode: 'electronic_wsfe',
          defaultVatRate: 21,
          allowInvoiceWithoutOpenRegister: false,
          afipEnvironment: 'homologacion',
        });
      }

      const [room] = await tx
        .insert(diningRooms)
        .values({
          tenantId: tenant.id,
          branchId: branch.id,
          name: 'Salón Principal',
        })
        .returning();

      const [initialTable] = await tx
        .insert(tables)
        .values({
          tenantId: tenant.id,
          branchId: branch.id,
          diningRoomId: room.id,
          code: 'M-01',
          seats: 4,
          qrToken: `qr-${tenant.id}-m-01-${crypto.randomUUID().slice(0, 6)}`,
          status: 'available',
        })
        .returning();

      await tx.insert(categories).values({
        tenantId: tenant.id,
        name: 'Platos Principales',
        sortOrder: 1,
      });

      const userUid = `usr-${crypto.randomUUID()}`;
      const [createdUser] = await tx
        .insert(users)
        .values({
          uid: userUid,
          email: payload.adminEmail,
          displayName: payload.adminName,
          passwordSalt: payload.passwordSalt,
          passwordHash: payload.passwordHash,
          isActive: true,
          isGlobalOwner: false,
        })
        .returning();

      const [createdMembership] = await tx
        .insert(memberships)
        .values({
          tenantId: tenant.id,
          branchId: branch.id,
          email: payload.adminEmail,
          userUid,
          role: 'restaurant_admin',
          isActive: true,
        })
        .returning();

      let initialInvoice: typeof subscriptionInvoices.$inferSelect | null = null;
      if (!isTrial && !isFreePlan) {
        const amountCents =
          payload.billingCycle === 'annual' ? plan.annualPriceCents : plan.monthlyPriceCents;
        const [inv] = await tx
          .insert(subscriptionInvoices)
          .values({
            tenantId: tenant.id,
            planCode: plan.code,
            billingCycle: payload.billingCycle,
            amountCents,
            currency: 'ARS',
            status: 'paid',
            paymentGateway: payload.paymentGateway || 'card_recurring',
            externalReference: `SUB-${tenant.id}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
            periodStart: now,
            periodEnd: currentPeriodEnd!,
            paidAt: now,
          })
          .returning();
        initialInvoice = inv;
      }

      await tx
        .update(onboardingVerifications)
        .set({ verifiedAt: now })
        .where(eq(onboardingVerifications.id, pending.id));

      return {
        tenant: serializeSafeTenant(tenant),
        branch,
        room,
        initialTable,
        initialInvoice,
        cuit: optionalCuitFormatted || '',
        user: {
          uid: createdUser.uid,
          email: createdUser.email,
          displayName: createdUser.displayName,
        },
        memberships: [
          {
            id: createdMembership.id,
            tenantId: tenant.id,
            branchId: branch.id,
            role: 'restaurant_admin' as StaffRole,
            isActive: true,
            tenantName: tenant.name,
            tenantStatus: tenant.status as TenantStatus,
          },
        ],
      };
    }),
  );

  await writeAudit({
    tenantId: provisioned.tenant.id,
    actorUid: provisioned.user.uid,
    actorEmail: provisioned.user.email,
    actorRole: 'restaurant_admin',
    action: 'SELF_SERVICE_ONBOARDING_COMPLETED',
    entityType: 'Tenant',
    entityId: String(provisioned.tenant.id),
    details: `Alta autogestionada completada para "${provisioned.tenant.name}" (WhatsApp ${provisioned.branch.phone}${provisioned.cuit ? ` · CUIT ${provisioned.cuit}` : ''}) en plan ${provisioned.tenant.plan} (${provisioned.tenant.subscriptionStatus}).`,
  });

  return provisioned;
}

export async function updateTenantOnboardingProgress(
  actor: { uid: string; email: string; tenantId: number },
  input: { step?: number; completed?: boolean },
) {
  const [existing] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, actor.tenantId))
    .limit(1);
  if (!existing) throw new Error('Restaurante no encontrado.');

  const nextStep =
    input.step !== undefined
      ? Math.max(1, Math.min(5, Math.round(Number(input.step) || 1)))
      : existing.onboardingStep;
  const nextCompleted =
    typeof input.completed === 'boolean' ? input.completed : existing.onboardingCompleted;

  const [updated] = await db
    .update(tenants)
    .set({
      onboardingStep: nextStep,
      onboardingCompleted: nextCompleted,
    })
    .where(eq(tenants.id, actor.tenantId))
    .returning();

  return updated;
}

// --- SUBSCRIPTIONS, CHECKOUT & RENEWAL ENGINE ---
export async function getTenantSubscriptionDetails(tenantId: number) {
  const [entitlements, rawInvoices, availablePlans, rawPlanRequests] = await Promise.all([
    getTenantEntitlements(tenantId),
    db
      .select()
      .from(subscriptionInvoices)
      .where(eq(subscriptionInvoices.tenantId, tenantId))
      .orderBy(desc(subscriptionInvoices.id))
      .limit(30),
    listSaasPlans(true),
    db
      .select()
      .from(planChangeRequests)
      .where(eq(planChangeRequests.tenantId, tenantId))
      .orderBy(desc(planChangeRequests.id))
      .limit(10),
  ]);

  const invoicesList: SubscriptionInvoiceRecord[] = rawInvoices.map((inv) => ({
    id: inv.id,
    tenantId: inv.tenantId,
    planCode: inv.planCode,
    billingCycle: inv.billingCycle === 'annual' ? 'annual' : 'monthly',
    amountCents: inv.amountCents,
    currency: inv.currency,
    status: inv.status as SubscriptionInvoiceRecord['status'],
    paymentGateway: inv.paymentGateway,
    externalReference: inv.externalReference,
    periodStart: inv.periodStart.toISOString(),
    periodEnd: inv.periodEnd.toISOString(),
    paidAt: inv.paidAt ? inv.paidAt.toISOString() : null,
    createdAt: inv.createdAt.toISOString(),
  }));

  const planRequests = rawPlanRequests.map(serializePlanChangeRequest);
  const pendingPlanRequest = planRequests.find((r) => r.status === 'pending') || null;

  return {
    entitlements,
    invoices: invoicesList,
    availablePlans,
    pendingPlanRequest,
    planChangeRequests: planRequests,
  };
}

export async function checkoutTenantSubscription(
  actor: { uid: string; email: string; tenantId: number },
  input: {
    planCode: string;
    billingCycle: BillingCycle;
    paymentGateway: 'card_recurring' | 'mercadopago_saas' | 'transfer';
    cardLast4?: string;
    billingEmail?: string;
    autoRenew?: boolean;
    appOriginUrl?: string;
    notes?: string;
    bypassOwnerApproval?: boolean;
  },
) {
  const plan = await getSaasPlanByCode(input.planCode);
  if (!plan.isActive) {
    throw new Error(`El plan ${plan.name} ya no acepta nuevas suscripciones.`);
  }

  const [currentTenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, actor.tenantId))
    .limit(1);
  if (!currentTenant) {
    throw new Error('Restaurante no encontrado.');
  }

  const billingCycle: BillingCycle = input.billingCycle === 'annual' ? 'annual' : 'monthly';
  const last4 = String(input.cardLast4 || '').replace(/\D/g, '').slice(-4);
  const billingEmail =
    String(input.billingEmail || '').trim().toLowerCase() || actor.email;

  const isPlanChange = plan.code.toLowerCase() !== currentTenant.plan.toLowerCase();
  if (isPlanChange && !input.bypassOwnerApproval) {
    const cleanNotes = String(input.notes || '').trim().slice(0, 300);
    const createdReq = await db.transaction(async (tx) => {
      await tx
        .update(planChangeRequests)
        .set({
          status: 'cancelled',
          reviewNotes: 'Reemplazada por una nueva solicitud de cambio de plan.',
          reviewedAt: new Date(),
        })
        .where(
          and(
            eq(planChangeRequests.tenantId, actor.tenantId),
            eq(planChangeRequests.status, 'pending'),
          ),
        );

      const [inserted] = await tx
        .insert(planChangeRequests)
        .values({
          tenantId: currentTenant.id,
          tenantName: currentTenant.name,
          currentPlanCode: currentTenant.plan,
          requestedPlanCode: plan.code,
          billingCycle,
          paymentGateway: input.paymentGateway || 'card_recurring',
          cardLast4: last4,
          billingEmail,
          autoRenew: typeof input.autoRenew === 'boolean' ? input.autoRenew : true,
          requestedByEmail: actor.email,
          notes: cleanNotes,
          status: 'pending',
        })
        .returning();

      return inserted;
    });

    const [saasCfg] = await db.select().from(saasSettings).orderBy(asc(saasSettings.id)).limit(1);
    if (saasCfg?.supportEmail) {
      await dispatchTransactionalEmail({
        tenantId: actor.tenantId,
        to: saasCfg.supportEmail,
        subject: `SIBERICA Owner — Solicitud de cambio de plan (${currentTenant.name}: ${currentTenant.plan} → ${plan.code})`,
        text: `El restaurante "${currentTenant.name}" (ID #${currentTenant.id}) solicitó cambiar del plan ${currentTenant.plan} al plan ${plan.code} (${billingCycle === 'annual' ? 'Anual' : 'Mensual'}). Solicitado por ${actor.email}. Ingresá a /owner para confirmar o rechazar.`,
        eventType: 'plan_change_requested',
      });
    }

    await writeAudit({
      tenantId: actor.tenantId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: 'restaurant_admin',
      action: 'PLAN_CHANGE_REQUESTED',
      entityType: 'PlanChangeRequest',
      entityId: String(createdReq.id),
      details: `Solicitud #${createdReq.id}: cambio de plan ${currentTenant.plan} → ${plan.code} (${billingCycle === 'annual' ? 'Anual' : 'Mensual'}) enviada para confirmación del Owner SaaS.`,
    });

    const entitlements = await getTenantEntitlements(actor.tenantId);
    return {
      pendingApproval: true,
      planChangeRequest: serializePlanChangeRequest(createdReq),
      tenant: serializeSafeTenant(currentTenant),
      invoice: null,
      entitlements,
      gatewayMode: 'owner_approval_required' as const,
      checkoutUrl: null,
    };
  }

  const amountCents =
    billingCycle === 'annual' ? plan.annualPriceCents : plan.monthlyPriceCents;
  const now = new Date();
  const periodEnd = new Date(
    now.getTime() + (billingCycle === 'annual' ? 365 : 30) * 24 * 60 * 60_000,
  );
  const paymentMethodLabel =
    input.paymentGateway === 'mercadopago_saas'
      ? 'Mercado Pago Suscripciones'
      : input.paymentGateway === 'transfer'
        ? 'Transferencia Bancaria Verificada'
        : `Tarjeta${last4 ? ` •••• ${last4}` : ' Recurrente'}`;

  const [saasCfg] = await db.select().from(saasSettings).orderBy(asc(saasSettings.id)).limit(1);
  const mpSaasToken = (
    decryptSecret(saasCfg?.saasMpAccessToken) ||
    process.env.SAAS_MP_ACCESS_TOKEN ||
    ''
  ).trim();

  let preapprovalInitPoint = '';
  let preapprovalId = '';
  let gatewayMode: 'mercadopago_live' | 'simulated' = 'simulated';

  if (input.paymentGateway === 'mercadopago_saas' && amountCents > 0) {
    if (!mpSaasToken) {
      if (process.env.NODE_ENV === 'production') {
        throw new Error(
          'Mercado Pago Suscripciones no está configurado en el servidor (falta SAAS_MP_ACCESS_TOKEN).',
        );
      }
    } else {
      const origin = validateSafeAppOriginUrl(
        input.appOriginUrl,
        process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
          ? process.env.APP_URL
          : 'http://127.0.0.1:3000',
      );
      const mpResp = await fetch('https://api.mercadopago.com/preapproval', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${mpSaasToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          reason: `SIBERICA Plan ${plan.name} (${billingCycle === 'annual' ? 'Anual' : 'Mensual'})`,
          external_reference: `saas-tenant:${actor.tenantId}:${plan.code}:${billingCycle}`,
          payer_email: billingEmail,
          auto_recurring: {
            frequency: billingCycle === 'annual' ? 12 : 1,
            frequency_type: 'months',
            transaction_amount: Math.round(amountCents / 100),
            currency_id: 'ARS',
          },
          back_url: `${origin}/admin?tenantId=${actor.tenantId}&tab=subscription`,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(12_000),
      });
      if (!mpResp.ok) {
        throw new Error(
          `Mercado Pago rechazó la creación de la suscripción (${mpResp.status}). No se activó el plan.`,
        );
      }
      const mpData = (await mpResp.json()) as { id?: string; init_point?: string };
      const safeInitPoint =
        mpData?.init_point && /^https:\/\//i.test(String(mpData.init_point).trim())
          ? String(mpData.init_point).trim()
          : '';
      if (!safeInitPoint || !mpData?.id) {
        throw new Error(
          'Mercado Pago no devolvió un enlace válido para autorizar la suscripción.',
        );
      }
      preapprovalInitPoint = safeInitPoint;
      preapprovalId = String(mpData.id);
      gatewayMode = 'mercadopago_live';
    }
  }

  const isPendingExternalAuth = gatewayMode === 'mercadopago_live';

  const { updatedTenant, invoice } = await db.transaction(async (tx) => {
    const [t] = await tx
      .update(tenants)
      .set(
        isPendingExternalAuth
          ? {
              billingEmail,
              mpPreapprovalId: preapprovalId,
              paymentMethodLabel,
            }
          : {
              plan: plan.code,
              billingCycle,
              subscriptionStatus: 'active',
              trialEndsAt: null,
              currentPeriodEnd: periodEnd,
              autoRenew: typeof input.autoRenew === 'boolean' ? input.autoRenew : true,
              billingEmail,
              paymentMethodLabel,
              mpPreapprovalId: preapprovalId || '',
            },
      )
      .where(eq(tenants.id, actor.tenantId))
      .returning();

    if (!t) throw new Error('Restaurante no encontrado.');

    const [inv] = await tx
      .insert(subscriptionInvoices)
      .values({
        tenantId: t.id,
        planCode: plan.code,
        billingCycle,
        amountCents,
        currency: 'ARS',
        status: isPendingExternalAuth ? 'pending' : 'paid',
        paymentGateway: input.paymentGateway || 'card_recurring',
        externalReference:
          preapprovalId || `PAY-${t.id}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        periodStart: now,
        periodEnd,
        paidAt: isPendingExternalAuth ? null : now,
      })
      .returning();

    return { updatedTenant: t, invoice: inv };
  });

  if (!isPendingExternalAuth) {
    await dispatchTransactionalEmail({
      tenantId: actor.tenantId,
      to: billingEmail,
      subject: `SIBERICA — Comprobante Plan ${plan.code} ($${Math.round(amountCents / 100)} ARS)`,
      text: `Confirmamos la suscripción de "${updatedTenant.name}" al plan ${plan.name} (${billingCycle === 'annual' ? 'Anual' : 'Mensual'}) por $${Math.round(amountCents / 100)} ARS vía ${paymentMethodLabel}. Referencia: ${invoice.externalReference}.`,
      eventType: 'saas_subscription_paid',
    });
  }

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: isPendingExternalAuth ? 'SUBSCRIPTION_MP_PREAPPROVAL_CREATED' : 'SUBSCRIPTION_CHECKOUT_PAID',
    entityType: 'SubscriptionInvoice',
    entityId: String(invoice.id),
    details: isPendingExternalAuth
      ? `Link de débito automático Mercado Pago generado para Plan ${plan.code} (${preapprovalId}).`
      : `Plan ${plan.code} (${billingCycle === 'annual' ? 'Anual' : 'Mensual'}) abonado por $${Math.round(amountCents / 100)} vía ${paymentMethodLabel}.`,
  });

  await invalidateTenantEntitlementsCache(actor.tenantId);
  const entitlements = await getTenantEntitlements(actor.tenantId);

  return {
    pendingApproval: false,
    planChangeRequest: null,
    tenant: serializeSafeTenant(updatedTenant),
    invoice: {
      ...invoice,
      billingCycle: (invoice.billingCycle === 'annual' ? 'annual' : 'monthly') as BillingCycle,
      periodStart: invoice.periodStart.toISOString(),
      periodEnd: invoice.periodEnd.toISOString(),
      paidAt: invoice.paidAt ? invoice.paidAt.toISOString() : null,
      createdAt: invoice.createdAt.toISOString(),
    },
    entitlements,
    gatewayMode,
    checkoutUrl: preapprovalInitPoint || null,
  };
}

export async function cancelTenantPlanChangeRequest(
  actor: { uid: string; email: string; tenantId: number },
  requestId: number,
) {
  const [updated] = await db
    .update(planChangeRequests)
    .set({
      status: 'cancelled',
      reviewedByEmail: actor.email,
      reviewNotes: 'Cancelada por el administrador del restaurante.',
      reviewedAt: new Date(),
    })
    .where(
      and(
        eq(planChangeRequests.id, requestId),
        eq(planChangeRequests.tenantId, actor.tenantId),
        eq(planChangeRequests.status, 'pending'),
      ),
    )
    .returning();
  if (!updated) {
    throw new Error('No se encontró la solicitud pendiente para cancelar.');
  }
  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'PLAN_CHANGE_CANCELLED',
    entityType: 'PlanChangeRequest',
    entityId: String(updated.id),
    details: `Solicitud #${updated.id} (${updated.currentPlanCode} → ${updated.requestedPlanCode}) cancelada por el restaurante.`,
  });
  return serializePlanChangeRequest(updated);
}

export async function approvePlanChangeRequest(
  ownerActor: { uid: string; email: string },
  requestId: number,
  reviewNotes?: string,
) {
  const [reqRow] = await db
    .select()
    .from(planChangeRequests)
    .where(eq(planChangeRequests.id, requestId))
    .limit(1);
  if (!reqRow) throw new Error('Solicitud de cambio de plan no encontrada.');
  if (reqRow.status !== 'pending') {
    throw new Error(`La solicitud #${reqRow.id} ya fue procesada (${reqRow.status}).`);
  }

  const plan = await getSaasPlanByCode(reqRow.requestedPlanCode);
  const cycle: BillingCycle = reqRow.billingCycle === 'annual' ? 'annual' : 'monthly';
  const isFreePlan = plan.monthlyPriceCents === 0 && plan.annualPriceCents === 0;
  const amountCents = cycle === 'annual' ? plan.annualPriceCents : plan.monthlyPriceCents;
  const now = new Date();
  const periodEnd = isFreePlan
    ? null
    : new Date(now.getTime() + (cycle === 'annual' ? 365 : 30) * 24 * 60 * 60_000);
  const paymentMethodLabel = isFreePlan
    ? 'Starter Free ($0/mes · sin tarjeta)'
    : reqRow.paymentGateway === 'mercadopago_saas'
      ? 'Mercado Pago Suscripciones (Aprobado Owner)'
      : reqRow.paymentGateway === 'transfer'
        ? 'Transferencia Bancaria (Aprobada Owner)'
        : `Tarjeta${reqRow.cardLast4 ? ` •••• ${reqRow.cardLast4}` : ' Recurrente'}`;

  const cleanReviewNotes = String(reviewNotes || '').trim().slice(0, 300);

  const { updatedRequest, updatedTenant, invoice } = await db.transaction(async (tx) => {
    const [t] = await tx
      .update(tenants)
      .set({
        plan: plan.code,
        billingCycle: cycle,
        subscriptionStatus: 'active',
        trialEndsAt: null,
        currentPeriodEnd: periodEnd,
        autoRenew: isFreePlan ? false : reqRow.autoRenew,
        billingEmail: reqRow.billingEmail,
        paymentMethodLabel,
      })
      .where(eq(tenants.id, reqRow.tenantId))
      .returning();

    if (!t) throw new Error('El restaurante asociado ya no existe.');

    const [inv] = await tx
      .insert(subscriptionInvoices)
      .values({
        tenantId: t.id,
        planCode: plan.code,
        billingCycle: cycle,
        amountCents,
        currency: 'ARS',
        status: 'paid',
        paymentGateway: reqRow.paymentGateway || 'card_recurring',
        externalReference: `OWNER-APR-${reqRow.id}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        periodStart: now,
        periodEnd: periodEnd || now,
        paidAt: now,
      })
      .returning();

    const [apr] = await tx
      .update(planChangeRequests)
      .set({
        status: 'approved',
        reviewedByEmail: ownerActor.email,
        reviewNotes: cleanReviewNotes || 'Aprobado y activado por Owner SaaS.',
        reviewedAt: now,
      })
      .where(eq(planChangeRequests.id, reqRow.id))
      .returning();

    return { updatedRequest: apr, updatedTenant: t, invoice: inv };
  });

  await dispatchTransactionalEmail({
    tenantId: reqRow.tenantId,
    to: reqRow.billingEmail || reqRow.requestedByEmail,
    subject: `SIBERICA — Cambio de plan confirmado (${plan.name})`,
    text: `¡Buenas noticias! El equipo Owner de SIBERICA confirmó el cambio de "${updatedTenant.name}" al plan ${plan.name} (${cycle === 'annual' ? 'Anual' : 'Mensual'}). Las nuevas funcionalidades ya están activas en tu cuenta.`,
    eventType: 'plan_change_approved',
  });

  await writeAudit({
    tenantId: reqRow.tenantId,
    actorUid: ownerActor.uid,
    actorEmail: ownerActor.email,
    actorRole: 'owner',
    action: 'PLAN_CHANGE_APPROVED',
    entityType: 'PlanChangeRequest',
    entityId: String(updatedRequest.id),
    details: `Owner confirmó cambio de plan para "${updatedTenant.name}": ${reqRow.currentPlanCode} → ${plan.code} (${cycle}).`,
  });

  await invalidateTenantEntitlementsCache(reqRow.tenantId);
  const entitlements = await getTenantEntitlements(reqRow.tenantId);

  return {
    request: serializePlanChangeRequest(updatedRequest),
    tenant: serializeSafeTenant(updatedTenant),
    invoice: {
      ...invoice,
      billingCycle: (invoice.billingCycle === 'annual' ? 'annual' : 'monthly') as BillingCycle,
      periodStart: invoice.periodStart.toISOString(),
      periodEnd: invoice.periodEnd.toISOString(),
      paidAt: invoice.paidAt ? invoice.paidAt.toISOString() : null,
      createdAt: invoice.createdAt.toISOString(),
    },
    entitlements,
  };
}

export async function rejectPlanChangeRequest(
  ownerActor: { uid: string; email: string },
  requestId: number,
  reviewNotes?: string,
) {
  const [reqRow] = await db
    .select()
    .from(planChangeRequests)
    .where(eq(planChangeRequests.id, requestId))
    .limit(1);
  if (!reqRow) throw new Error('Solicitud de cambio de plan no encontrada.');
  if (reqRow.status !== 'pending') {
    throw new Error(`La solicitud #${reqRow.id} ya fue procesada (${reqRow.status}).`);
  }

  const now = new Date();
  const cleanNotes =
    String(reviewNotes || '').trim().slice(0, 300) ||
    'Solicitud rechazada por el Owner SaaS. Contactá soporte para más detalles.';

  const [updated] = await db
    .update(planChangeRequests)
    .set({
      status: 'rejected',
      reviewedByEmail: ownerActor.email,
      reviewNotes: cleanNotes,
      reviewedAt: now,
    })
    .where(eq(planChangeRequests.id, reqRow.id))
    .returning();

  await dispatchTransactionalEmail({
    tenantId: reqRow.tenantId,
    to: reqRow.billingEmail || reqRow.requestedByEmail,
    subject: `SIBERICA — Actualización sobre tu solicitud de Plan ${reqRow.requestedPlanCode}`,
    text: `Tu solicitud de cambio al plan ${reqRow.requestedPlanCode} para "${reqRow.tenantName}" fue rechazada por el Owner SaaS. Motivo: ${cleanNotes}`,
    eventType: 'plan_change_rejected',
  });

  await writeAudit({
    tenantId: reqRow.tenantId,
    actorUid: ownerActor.uid,
    actorEmail: ownerActor.email,
    actorRole: 'owner',
    action: 'PLAN_CHANGE_REJECTED',
    entityType: 'PlanChangeRequest',
    entityId: String(updated.id),
    details: `Owner rechazó solicitud #${updated.id} (${reqRow.currentPlanCode} → ${reqRow.requestedPlanCode}). Motivo: ${cleanNotes}`,
  });

  return { request: serializePlanChangeRequest(updated) };
}

export async function processSaasMpWebhook(params: {
  body: Record<string, unknown>;
  queryDataId?: string;
  xSignature?: string;
  xRequestId?: string;
}) {
  const [saasCfg] = await db.select().from(saasSettings).orderBy(asc(saasSettings.id)).limit(1);
  const webhookSecret = (
    decryptSecret(saasCfg?.saasMpWebhookSecret) ||
    process.env.SAAS_MP_WEBHOOK_SECRET ||
    ''
  ).trim();
  const mpToken = (
    decryptSecret(saasCfg?.saasMpAccessToken) ||
    process.env.SAAS_MP_ACCESS_TOKEN ||
    ''
  ).trim();
  const dataObj =
    params.body?.data && typeof params.body.data === 'object'
      ? (params.body.data as Record<string, unknown>)
      : {};
  const dataId = String(params.queryDataId || dataObj.id || params.body?.id || '').trim();

  if (!webhookSecret) {
    throw new Error('Notificación automática SaaS de Mercado Pago sin clave secreta configurada.');
  }
  if (!params.xSignature || !dataId) {
    throw new Error('Firma de seguridad o identificador faltante en notificación de Mercado Pago.');
  }
  const parts = Object.fromEntries(
    params.xSignature.split(',').map((p) => {
      const [k, v] = p.split('=');
      return [String(k || '').trim(), String(v || '').trim()];
    }),
  );
  if (!parts.v1 || !parts.ts || !/^\d{9,16}$/.test(parts.ts)) {
    throw new Error('Formato de firma de seguridad inválido en notificación de Mercado Pago.');
  }
  const tsRaw = Number(parts.ts);
  const tsMs = tsRaw > 1e12 ? tsRaw : tsRaw * 1000;
  const ageMs = Date.now() - tsMs;
  if (!Number.isFinite(tsMs) || ageMs > 15 * 60_000 || ageMs < -5 * 60_000) {
    throw new Error('Notificación de Mercado Pago expirada fuera de la ventana de seguridad.');
  }
  const verifyManifest = (candidateId: string) => {
    const manifest = `id:${candidateId};request-id:${params.xRequestId || ''};ts:${parts.ts};`;
    const expected = crypto.createHmac('sha256', webhookSecret).update(manifest).digest('hex');
    const a = Buffer.from(parts.v1.toLowerCase(), 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  if (!verifyManifest(dataId) && !verifyManifest(dataId.toLowerCase())) {
    throw new Error('Firma de seguridad de Mercado Pago inválida.');
  }

  let extRef = '';
  let status = '';
  let verifiedAmountPesos: number | undefined;
  let verifiedCurrencyId: string | undefined;
  let verifiedFrequency: number | undefined;
  let verifiedFrequencyType: string | undefined;

  if (mpToken) {
    const r = await fetch(`https://api.mercadopago.com/preapproval/${encodeURIComponent(dataId)}`, {
      headers: { Authorization: `Bearer ${mpToken}` },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      throw new Error(`No se pudo verificar la suscripción ${dataId} en Mercado Pago (${r.status}).`);
    }
    const d = (await r.json()) as {
      external_reference?: string;
      status?: string;
      auto_recurring?: {
        transaction_amount?: number;
        currency_id?: string;
        frequency?: number;
        frequency_type?: string;
      };
    };
    extRef = String(d.external_reference || '').trim();
    status = String(d.status || '').toLowerCase();
    verifiedAmountPesos =
      d.auto_recurring?.transaction_amount !== undefined
        ? Number(d.auto_recurring.transaction_amount)
        : Number.NaN;
    verifiedCurrencyId = String(d.auto_recurring?.currency_id || '').trim().toUpperCase();
    verifiedFrequency =
      d.auto_recurring?.frequency !== undefined ? Number(d.auto_recurring.frequency) : undefined;
    verifiedFrequencyType = String(d.auto_recurring?.frequency_type || '').trim().toLowerCase();
  } else {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'Falta configurar SAAS_MP_ACCESS_TOKEN para verificar suscripciones en Mercado Pago.',
      );
    }
    extRef = String(params.body?.external_reference || '').trim();
    status = String(params.body?.status || '').toLowerCase();
    const bodyAuto =
      params.body?.auto_recurring && typeof params.body.auto_recurring === 'object'
        ? (params.body.auto_recurring as Record<string, unknown>)
        : undefined;
    const rawAmt = params.body?.transaction_amount ?? bodyAuto?.transaction_amount;
    if (rawAmt !== undefined) verifiedAmountPesos = Number(rawAmt);
    const rawCur = params.body?.currency_id ?? bodyAuto?.currency_id;
    if (rawCur !== undefined) verifiedCurrencyId = String(rawCur).trim().toUpperCase();
  }

  const match = extRef.match(/^saas-tenant:(\d+):([^:]+):(monthly|annual)$/);
  if (!match) {
    return { ok: true, ignored: true, reason: 'external_reference_not_saas' };
  }

  const tenantId = Number(match[1]);
  const planCode = match[2];
  const billingCycle = match[3] as BillingCycle;
  const approved = status === 'authorized' || status === 'approved' || status === 'active';

  const now = new Date();
  const periodEnd = new Date(
    now.getTime() + (billingCycle === 'annual' ? 365 : 30) * 24 * 60 * 60_000,
  );

  if (approved) {
    const allPlans = await listSaasPlans(false);
    const plan = allPlans.find(
      (p) => p.code.toLowerCase() === String(planCode || '').trim().toLowerCase(),
    );
    if (!plan) {
      throw new Error('Código de plan SaaS inválido en referencia de pago.');
    }

    const expectedAmountCents =
      billingCycle === 'annual' ? plan.annualPriceCents : plan.monthlyPriceCents;
    const expectedPesos = Math.round(expectedAmountCents / 100);

    if (mpToken || verifiedCurrencyId !== undefined) {
      if (verifiedCurrencyId !== 'ARS') {
        throw new Error(
          `La moneda de la suscripción (${verifiedCurrencyId || 'desconocida'}) no coincide con ARS.`,
        );
      }
    }
    if (expectedPesos > 0 && (mpToken || verifiedAmountPesos !== undefined)) {
      const paidPesos = Math.round(Number(verifiedAmountPesos));
      if (!Number.isFinite(paidPesos) || paidPesos < expectedPesos) {
        throw new Error(
          'El importe de la suscripción en Mercado Pago no coincide con el precio del plan.',
        );
      }
    }
    if (
      verifiedFrequency !== undefined &&
      verifiedFrequencyType === 'months' &&
      verifiedFrequency !== (billingCycle === 'annual' ? 12 : 1)
    ) {
      throw new Error('La frecuencia de cobro en Mercado Pago no coincide con el ciclo seleccionado.');
    }

    const [targetTenant] = await db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);
    if (!targetTenant) {
      throw new Error('Restaurante destino no encontrado para activar la suscripción.');
    }

    await db.transaction(async (tx) => {
      await tx
        .update(tenants)
        .set({
          plan: plan.code,
          billingCycle,
          subscriptionStatus: 'active',
          trialEndsAt: null,
          currentPeriodEnd: periodEnd,
          autoRenew: true,
          mpPreapprovalId: dataId || undefined,
        })
        .where(eq(tenants.id, tenantId));

      await tx
        .update(subscriptionInvoices)
        .set({ status: 'paid', paidAt: now, periodStart: now, periodEnd })
        .where(
          and(
            eq(subscriptionInvoices.tenantId, tenantId),
            eq(subscriptionInvoices.status, 'pending'),
          ),
        );
    });
    await writeAudit({
      tenantId,
      actorUid: 'webhook',
      actorEmail: 'mercadopago@webhook',
      actorRole: 'system',
      action: 'SAAS_MP_WEBHOOK_ACTIVATED',
      entityType: 'Tenant',
      entityId: String(tenantId),
      details: `Suscripción ${plan.code} (${billingCycle}) activada vía Mercado Pago (${dataId}).`,
    });
    await invalidateTenantEntitlementsCache(tenantId);
    return { ok: true, tenantId, status: 'active', planCode: plan.code };
  }

  return { ok: true, tenantId, status: status || 'pending' };
}

export async function cancelTenantAutoRenew(
  actor: { uid: string; email: string; tenantId: number },
  autoRenew: boolean,
) {
  const [updated] = await db
    .update(tenants)
    .set({ autoRenew: Boolean(autoRenew) })
    .where(eq(tenants.id, actor.tenantId))
    .returning();
  if (!updated) throw new Error('Restaurante no encontrado.');

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: autoRenew ? 'SUBSCRIPTION_AUTORENEW_ENABLED' : 'SUBSCRIPTION_AUTORENEW_PAUSED',
    entityType: 'Tenant',
    entityId: String(updated.id),
    details: `Renovación automática ${autoRenew ? 'reactivada' : 'pausada al finalizar el período actual'}.`,
  });

  await invalidateTenantEntitlementsCache(actor.tenantId);
  return getTenantEntitlements(actor.tenantId);
}

export async function ownerUpdateTenantPlanAndBilling(
  actor: { uid: string; email: string },
  tenantId: number,
  input: {
    plan?: string;
    subscriptionStatus?: SubscriptionStatus;
    billingCycle?: BillingCycle;
    extendDays?: number;
    autoRenew?: boolean;
  },
) {
  const [existing] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!existing) throw new Error('Restaurante no encontrado.');

  const nextPlan = input.plan ? (await getSaasPlanByCode(input.plan)).code : existing.plan;
  const nextSubStatus: SubscriptionStatus =
    input.subscriptionStatus &&
    ['trialing', 'active', 'past_due', 'cancelled'].includes(input.subscriptionStatus)
      ? input.subscriptionStatus
      : (existing.subscriptionStatus as SubscriptionStatus);
  const nextCycle: BillingCycle =
    input.billingCycle === 'annual'
      ? 'annual'
      : input.billingCycle === 'monthly'
        ? 'monthly'
        : existing.billingCycle === 'annual'
          ? 'annual'
          : 'monthly';

  let nextPeriodEnd = existing.currentPeriodEnd;
  let nextTrialEnds = existing.trialEndsAt;

  if (input.extendDays && Number(input.extendDays) > 0) {
    const baseMs = Math.max(
      Date.now(),
      existing.currentPeriodEnd ? new Date(existing.currentPeriodEnd).getTime() : Date.now(),
    );
    const extended = new Date(baseMs + Math.round(Number(input.extendDays)) * 24 * 60 * 60_000);
    nextPeriodEnd = extended;
    if (nextSubStatus === 'trialing') nextTrialEnds = extended;
  } else if (nextSubStatus === 'active' && !nextPeriodEnd) {
    nextPeriodEnd = new Date(Date.now() + (nextCycle === 'annual' ? 365 : 30) * 24 * 60 * 60_000);
  }

  const [updated] = await db
    .update(tenants)
    .set({
      plan: nextPlan,
      subscriptionStatus: nextSubStatus,
      billingCycle: nextCycle,
      currentPeriodEnd: nextPeriodEnd,
      trialEndsAt: nextSubStatus === 'active' ? null : nextTrialEnds,
      autoRenew: typeof input.autoRenew === 'boolean' ? input.autoRenew : existing.autoRenew,
    })
    .where(eq(tenants.id, tenantId))
    .returning();

  await writeAudit({
    tenantId: updated.id,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'owner',
    action: 'OWNER_TENANT_SUBSCRIPTION_UPDATED',
    entityType: 'Tenant',
    entityId: String(updated.id),
    details: `Plan/Suscripción de "${updated.name}": ${updated.plan} · ${updated.subscriptionStatus} (${updated.billingCycle}).`,
  });

  await invalidateTenantEntitlementsCache(updated.id);
  await invalidateTenantMenuCache(updated.id, updated.slug);

  return serializeSafeTenant(updated);
}

export async function runSubscriptionRenewalCycle() {
  await ensureDefaultSaasPlans();
  const plans = await listSaasPlans(false);
  const planByCode = new Map(plans.map((p) => [p.code, p]));
  const allTenants = await db.select().from(tenants);
  const now = new Date();
  const nowMs = now.getTime();

  let convertedTrials = 0;
  let renewedSubscriptions = 0;
  let markedPastDue = 0;
  let cancelledSubscriptions = 0;

  for (const t of allTenants) {
    if (t.status !== 'active') continue;
    const plan = planByCode.get(t.plan) || plans[0];
    if (!plan) continue;
    if (plan.monthlyPriceCents === 0 && plan.annualPriceCents === 0) continue;
    const hasConfiguredPayment =
      Boolean(t.paymentMethodLabel) && !t.paymentMethodLabel.includes('sin cargo');
    const cycle: BillingCycle = t.billingCycle === 'annual' ? 'annual' : 'monthly';
    const nextEnd = new Date(
      nowMs + (cycle === 'annual' ? 365 : 30) * 24 * 60 * 60_000,
    );
    const amountCents = cycle === 'annual' ? plan.annualPriceCents : plan.monthlyPriceCents;

    if (t.subscriptionStatus === 'trialing' && t.trialEndsAt && new Date(t.trialEndsAt).getTime() <= nowMs) {
      if (t.autoRenew && hasConfiguredPayment) {
        await db.transaction(async (tx) => {
          await tx
            .update(tenants)
            .set({
              subscriptionStatus: 'active',
              trialEndsAt: null,
              currentPeriodEnd: nextEnd,
            })
            .where(eq(tenants.id, t.id));
          await tx.insert(subscriptionInvoices).values({
            tenantId: t.id,
            planCode: plan.code,
            billingCycle: cycle,
            amountCents,
            currency: 'ARS',
            status: 'paid',
            paymentGateway: 'auto_renew',
            externalReference: `REN-TRIAL-${t.id}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
            periodStart: now,
            periodEnd: nextEnd,
            paidAt: now,
          });
        });
        convertedTrials += 1;
        await invalidateTenantEntitlementsCache(t.id);
      } else {
        await db
          .update(tenants)
          .set({ subscriptionStatus: 'past_due' })
          .where(eq(tenants.id, t.id));
        markedPastDue += 1;
        await invalidateTenantEntitlementsCache(t.id);
      }
      continue;
    }

    if (
      t.subscriptionStatus === 'active' &&
      t.currentPeriodEnd &&
      new Date(t.currentPeriodEnd).getTime() <= nowMs
    ) {
      if (t.autoRenew && hasConfiguredPayment) {
        await db.transaction(async (tx) => {
          await tx
            .update(tenants)
            .set({ currentPeriodEnd: nextEnd })
            .where(eq(tenants.id, t.id));
          await tx.insert(subscriptionInvoices).values({
            tenantId: t.id,
            planCode: plan.code,
            billingCycle: cycle,
            amountCents,
            currency: 'ARS',
            status: 'paid',
            paymentGateway: 'auto_renew',
            externalReference: `REN-${t.id}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
            periodStart: now,
            periodEnd: nextEnd,
            paidAt: now,
          });
        });
        renewedSubscriptions += 1;
        await invalidateTenantEntitlementsCache(t.id);
      } else if (t.autoRenew) {
        await db
          .update(tenants)
          .set({ subscriptionStatus: 'past_due' })
          .where(eq(tenants.id, t.id));
        markedPastDue += 1;
        await invalidateTenantEntitlementsCache(t.id);
      } else {
        await db
          .update(tenants)
          .set({ subscriptionStatus: 'cancelled' })
          .where(eq(tenants.id, t.id));
        cancelledSubscriptions += 1;
        await invalidateTenantEntitlementsCache(t.id);
      }
    }
  }

  return {
    checkedAt: now.toISOString(),
    convertedTrials,
    renewedSubscriptions,
    markedPastDue,
    cancelledSubscriptions,
  };
}
