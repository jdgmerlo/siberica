import crypto from 'node:crypto';
import { asc, desc, eq, gte, ne, and, inArray, notInArray } from 'drizzle-orm';
import { hashPassword } from '../../../server/authSession.ts';
import {
  CACHE_KEYS,
  cacheGetJson,
  cacheSetJson,
  invalidateTenantEntitlementsCache,
  invalidateTenantMembershipCache,
  invalidateTenantMenuCache,
  invalidateTenantRagCache,
} from '../../../server/redisCache.ts';
import { createPool, db } from '../index.ts';
import { runWithGlobalRls, runWithTenantRls } from '../rls.ts';
import {
  aiUsageLogs,
  auditLogs,
  branches,
  cashMovements,
  cashRegisters,
  categories,
  diningRooms,
  errorReports,
  fiscalClosures,
  fiscalConfigs,
  guestFeedbacks,
  guestProfiles,
  ingredients,
  invoices,
  memberships,
  messageDeliveries,
  orders,
  passwordResetCodes,
  planChangeRequests,
  productRecipes,
  products,
  promotions,
  purchaseOrders,
  qrPaymentIntents,
  qrSessions,
  ragKnowledgeChunks,
  reservations,
  saasLeads,
  staffShifts,
  stockMovements,
  subscriptionInvoices,
  suppliers,
  tableRequests,
  tables,
  tenants,
  users,
  waitlistEntries,
  DEFAULT_PLAN_LIMITS_JSON,
  DEFAULT_PRINTER_CONFIG_JSON,
  DEFAULT_TENANT_THEME_PALETTE_JSON,
} from '../schema.ts';
import type {
  AiUsageFeature,
  OwnerTelemetryDailyPoint,
  OwnerTenantTelemetryItem,
  OwnerTenantsTelemetryReport,
  SaasLeadRecord,
  SubscriptionInvoiceRecord,
} from '../../types.ts';
import { getSaasSettings } from './saasSettings.ts';
import {
  assertTenantFeature,
  ensureDefaultSaasPlans,
  getSaasPlanByCode,
  listSaasPlans,
} from './plansAndEntitlements.ts';
import {
  AccountSecurityError,
  getCurrentYearMonth,
  isConfiguredOwnerEmail,
  scrubSensitiveText,
  serializeGuestFeedback,
  serializeIngredient,
  serializePlanChangeRequest,
  serializeSafeTenant,
  writeAudit,
  type ErrorReportSeverity,
  type ErrorReportSourceApp,
  type ErrorReportStatus,
  type SubscriptionStatus,
  type TenantPlan,
  type TenantStatus,
} from './shared.ts';

export async function listAllTenants() {
  try {
    return await db.select().from(tenants).orderBy(asc(tenants.id));
  } catch (error) {
    console.error('Database error listing tenants:', error);
    throw new Error('No se pudieron cargar los restaurantes registrados.', { cause: error });
  }
}

export async function tenantExists(tenantId: number): Promise<boolean> {
  try {
    const rows = await db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);
    return rows.length > 0;
  } catch {
    return false;
  }
}

export async function getOwnerOverview() {
  try {
    const [
      settings,
      plans,
      allTenants,
      allTables,
      allProducts,
      allOrders,
      allBranches,
      allMemberships,
      recentLogs,
      recentSubInvoices,
      allLeads,
      recentPlanRequests,
    ] = await Promise.all([
      getSaasSettings(),
      listSaasPlans(false),
      db.select().from(tenants).orderBy(desc(tenants.id)),
      db.select().from(tables),
      db.select().from(products),
      db.select().from(orders),
      db.select().from(branches),
      db.select().from(memberships),
      db.select().from(auditLogs).orderBy(desc(auditLogs.id)).limit(100),
      db.select().from(subscriptionInvoices).orderBy(desc(subscriptionInvoices.id)).limit(80),
      listSaasLeads(),
      db.select().from(planChangeRequests).orderBy(desc(planChangeRequests.id)).limit(80),
    ]);

    const planMap = new Map(plans.map((p) => [p.code, p]));
    const tenantNameById = new Map(allTenants.map((t) => [t.id, t.name]));

    let mrrCents = 0;
    for (const t of allTenants) {
      if (t.status !== 'active' || t.subscriptionStatus !== 'active') continue;
      const p = planMap.get(t.plan);
      if (!p) continue;
      mrrCents +=
        t.billingCycle === 'annual'
          ? Math.round(p.annualPriceCents / 12)
          : p.monthlyPriceCents;
    }

    const tenantsWithStats = allTenants.map((t) => {
      const tOrders = allOrders.filter((o) => o.tenantId === t.id);
      const revenueCents = tOrders
        .filter((o) => o.status !== 'Rejected' && o.status !== 'Cancelled')
        .reduce((acc, o) => acc + o.totalCents, 0);
      const tBranches = allBranches
        .filter((b) => b.tenantId === t.id)
        .sort((a, b) => a.id - b.id);
      const primaryBranch = tBranches[0];
      const tMemberships = allMemberships.filter((m) => m.tenantId === t.id);
      const adminMembership =
        tMemberships.find((m) => m.role === 'restaurant_admin' && m.isActive) ||
        tMemberships.find((m) => m.role === 'restaurant_admin');
      return {
        ...serializeSafeTenant(t),
        trialEndsAt: t.trialEndsAt ? t.trialEndsAt.toISOString() : null,
        currentPeriodEnd: t.currentPeriodEnd ? t.currentPeriodEnd.toISOString() : null,
        createdAt: t.createdAt.toISOString(),
        branchesCount: tBranches.length,
        tablesCount: allTables.filter((tbl) => tbl.tenantId === t.id).length,
        productsCount: allProducts.filter((p) => p.tenantId === t.id).length,
        ordersCount: tOrders.length,
        revenueCents,
        adminEmail: adminMembership?.email || null,
        primaryBranchName: primaryBranch?.name || 'Casa Central',
        primaryBranchAddress: primaryBranch?.address || t.city,
        primaryBranchPhone: primaryBranch?.phone || '',
        staffCount: tMemberships.length,
      };
    });

    const subscriptionInvoicesList: SubscriptionInvoiceRecord[] = recentSubInvoices.map((inv) => ({
      id: inv.id,
      tenantId: inv.tenantId,
      tenantName: tenantNameById.get(inv.tenantId) || `Restaurante #${inv.tenantId}`,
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

    return {
      tenants: tenantsWithStats,
      totalOrders: allOrders.length,
      activeTenants: allTenants.filter((t) => t.status === 'active').length,
      totalTables: allTables.length,
      auditLogs: recentLogs,
      plans,
      subscriptionInvoices: subscriptionInvoicesList,
      leads: allLeads,
      planChangeRequests: recentPlanRequests.map(serializePlanChangeRequest),
      mrrCents,
      arrCents: mrrCents * 12,
      trialingCount: allTenants.filter((t) => t.subscriptionStatus === 'trialing').length,
      pastDueCount: allTenants.filter((t) => t.subscriptionStatus === 'past_due').length,
      systemVersion: settings.systemVersion,
      systemVersionNotes: settings.systemVersionNotes,
      systemVersionUpdatedAt: settings.systemVersionUpdatedAt,
    };
  } catch (error) {
    console.error('Database error loading owner overview:', error);
    throw new Error('No se pudo cargar el panel de administración global.', { cause: error });
  }
}

export async function createTenantWithDefaults(
  actor: { uid: string; email: string },
  input: {
    name: string;
    city: string;
    plan: TenantPlan;
    branchName?: string;
    branchAddress?: string;
    adminEmail: string;
    adminPassword: string;
  },
) {
  const name = input.name.trim();
  if (name.length < 2) throw new Error('Ingresá un nombre comercial válido.');
  const cleanAdminEmail = input.adminEmail.trim().toLowerCase();
  if (!cleanAdminEmail || !cleanAdminEmail.includes('@')) {
    throw new Error('Ingresá un correo válido para el acceso del restaurante.');
  }
  if (!input.adminPassword || input.adminPassword.length < 6) {
    throw new Error('La contraseña inicial debe tener al menos 6 caracteres.');
  }
  const { salt, hash } = hashPassword(input.adminPassword);

  const baseSlug = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const slug = `${baseSlug || 'restaurante'}-${crypto.randomUUID().slice(0, 4)}`;

  if (isConfiguredOwnerEmail(cleanAdminEmail)) {
    throw new AccountSecurityError(
      'Ese correo pertenece al Owner Global y no puede asignarse a un restaurante.',
      403,
    );
  }
  const [preExistingUser] = await db
    .select({ id: users.id, isGlobalOwner: users.isGlobalOwner })
    .from(users)
    .where(eq(users.email, cleanAdminEmail))
    .limit(1);
  if (preExistingUser?.isGlobalOwner) {
    throw new AccountSecurityError(
      'Ese correo pertenece al Owner Global y no puede asignarse a un restaurante.',
      403,
    );
  }
  if (preExistingUser) {
    throw new AccountSecurityError(
      'Ya existe una cuenta registrada con ese correo en otro restaurante. Utilizá un correo exclusivo para el administrador de este local.',
      403,
    );
  }

  await ensureDefaultSaasPlans();
  const settings = await getSaasSettings();

  try {
    const periodEnd = new Date(Date.now() + 30 * 24 * 60 * 60_000);
    const [tenant] = await db
      .insert(tenants)
      .values({
        name,
        slug,
        city: input.city.trim() || 'Buenos Aires',
        plan: input.plan || 'Pro',
        status: 'active',
        billingCycle: 'monthly',
        subscriptionStatus: 'active',
        currentPeriodEnd: periodEnd,
        autoRenew: true,
        billingEmail: cleanAdminEmail,
        paymentMethodLabel: 'Asignado por Owner SaaS',
        onboardingStep: 1,
        onboardingCompleted: false,
        appVersion: settings.systemVersion || '1.0.0',
      })
      .returning();

    const [branch] = await db
      .insert(branches)
      .values({
        tenantId: tenant.id,
        name: input.branchName?.trim() || 'Casa Central',
        address: input.branchAddress?.trim() || tenant.city,
        phone: '',
        isActive: true,
      })
      .returning();

    const [room] = await db
      .insert(diningRooms)
      .values({
        tenantId: tenant.id,
        branchId: branch.id,
        name: 'Salón Principal',
      })
      .returning();

    const userUid = `usr-${crypto.randomUUID()}`;
    await db.insert(users).values({
      uid: userUid,
      email: cleanAdminEmail,
      displayName: `Admin ${tenant.name}`,
      passwordSalt: salt,
      passwordHash: hash,
      isActive: true,
      isGlobalOwner: false,
    });

    await db.insert(memberships).values({
      tenantId: tenant.id,
      branchId: branch.id,
      email: cleanAdminEmail,
      userUid,
      role: 'restaurant_admin',
      isActive: true,
    });

    await writeAudit({
      tenantId: tenant.id,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: 'owner',
      action: 'TENANT_CREATED',
      entityType: 'Tenant',
      entityId: String(tenant.id),
      details: `Restaurante "${tenant.name}" creado con acceso para ${cleanAdminEmail}.`,
    });

    return { tenant: serializeSafeTenant(tenant), branch, room };
  } catch (error) {
    console.error('Database error creating tenant:', error);
    throw new Error(
      error instanceof Error ? error.message : 'Error creando el restaurante.',
      { cause: error },
    );
  }
}

export async function updateTenantStatus(
  actor: { uid: string; email: string },
  tenantId: number,
  status: TenantStatus,
) {
  try {
    const [updated] = await db
      .update(tenants)
      .set({ status })
      .where(eq(tenants.id, tenantId))
      .returning();
    if (!updated) throw new Error('Restaurante no encontrado.');

    await writeAudit({
      tenantId: updated.id,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: 'owner',
      action: 'TENANT_STATUS_CHANGED',
      entityType: 'Tenant',
      entityId: String(updated.id),
      details: `Tenant "${updated.name}" actualizado a estado ${status}.`,
    });

    await invalidateTenantMembershipCache(updated.id);
    await invalidateTenantMenuCache(updated.id, updated.slug);

    return serializeSafeTenant(updated);
  } catch (error) {
    console.error('Database error updating tenant status:', error);
    throw new Error('No se pudo actualizar el estado del restaurante.', { cause: error });
  }
}

async function cleanupOrphanedUsers(
  candidates: Array<{ email: string; userUid: string | null }>,
): Promise<number> {
  if (candidates.length === 0) return 0;
  const uniqueEmails = Array.from(
    new Set(candidates.map((c) => c.email.trim().toLowerCase()).filter(Boolean)),
  );
  let deletedUsers = 0;

  await runWithGlobalRls(createPool(), async () => {
    for (const email of uniqueEmails) {
      const remaining = await db
        .select({ id: memberships.id })
        .from(memberships)
        .where(eq(memberships.email, email))
        .limit(1);
      if (remaining.length > 0) continue;

      const [userRow] = await db
        .select({ id: users.id, isGlobalOwner: users.isGlobalOwner })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);
      if (!userRow || userRow.isGlobalOwner) continue;

      await db.delete(users).where(eq(users.id, userRow.id));
      deletedUsers += 1;
    }
  });

  return deletedUsers;
}

export async function updateTenantDetails(
  actor: { uid: string; email: string },
  tenantId: number,
  input: {
    name?: string;
    city?: string;
    slug?: string;
    currency?: string;
    billingEmail?: string;
    plan?: TenantPlan;
    status?: TenantStatus;
    branchName?: string;
    branchAddress?: string;
    branchPhone?: string;
  },
) {
  if (!Number.isInteger(tenantId) || tenantId <= 0) {
    throw new Error('ID de restaurante inválido.');
  }

  const [existing] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!existing) throw new Error('Restaurante no encontrado.');

  const updates: Partial<typeof tenants.$inferInsert> = {};

  if (input.name !== undefined) {
    const cleanName = String(input.name).trim();
    if (cleanName.length < 2 || cleanName.length > 120) {
      throw new Error('El nombre comercial debe tener entre 2 y 120 caracteres.');
    }
    updates.name = cleanName;
  }

  if (input.city !== undefined) {
    const cleanCity = String(input.city).trim();
    if (cleanCity.length < 2 || cleanCity.length > 120) {
      throw new Error('La ciudad debe tener entre 2 y 120 caracteres.');
    }
    updates.city = cleanCity;
  }

  if (input.slug !== undefined) {
    const cleanSlug = String(input.slug)
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cleanSlug) || cleanSlug.length < 2 || cleanSlug.length > 80) {
      throw new Error('El slug debe tener entre 2 y 80 caracteres alfanuméricos o guiones.');
    }
    const [duplicate] = await db
      .select({ id: tenants.id })
      .from(tenants)
      .where(and(eq(tenants.slug, cleanSlug), ne(tenants.id, tenantId)))
      .limit(1);
    if (duplicate) {
      throw new Error('Ese slug ya está en uso por otro restaurante.');
    }
    updates.slug = cleanSlug;
  }

  if (input.currency !== undefined) {
    const cleanCurrency = String(input.currency).trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cleanCurrency)) {
      throw new Error('La moneda debe ser un código ISO de 3 letras (ej: ARS, USD, EUR).');
    }
    updates.currency = cleanCurrency;
  }

  if (input.billingEmail !== undefined) {
    const cleanEmail = String(input.billingEmail).trim().toLowerCase();
    if (cleanEmail && (!cleanEmail.includes('@') || !cleanEmail.includes('.'))) {
      throw new Error('Ingresá un correo de facturación válido.');
    }
    updates.billingEmail = cleanEmail;
  }

  if (input.plan !== undefined) {
    const resolvedPlan = await getSaasPlanByCode(String(input.plan));
    updates.plan = resolvedPlan.code;
  }

  if (input.status !== undefined) {
    if (!['active', 'suspended'].includes(input.status)) {
      throw new Error('Estado de restaurante inválido.');
    }
    updates.status = input.status;
  }

  const branchUpdates: Partial<typeof branches.$inferInsert> = {};
  if (input.branchName !== undefined) {
    const cleanBranchName = String(input.branchName).trim();
    if (cleanBranchName.length < 2 || cleanBranchName.length > 120) {
      throw new Error('El nombre de la sucursal debe tener entre 2 y 120 caracteres.');
    }
    branchUpdates.name = cleanBranchName;
  }
  if (input.branchAddress !== undefined) {
    branchUpdates.address = String(input.branchAddress).trim().slice(0, 200);
  }
  if (input.branchPhone !== undefined) {
    branchUpdates.phone = String(input.branchPhone).trim().slice(0, 50);
  }

  const result = await runWithTenantRls(createPool(), tenantId, async () => {
    let updatedTenant = existing;
    if (Object.keys(updates).length > 0) {
      const [row] = await db
        .update(tenants)
        .set(updates)
        .where(eq(tenants.id, tenantId))
        .returning();
      if (!row) throw new Error('Restaurante no encontrado.');
      updatedTenant = row;
    }

    let updatedBranch: typeof branches.$inferSelect | null = null;
    const [primaryBranch] = await db
      .select()
      .from(branches)
      .where(eq(branches.tenantId, tenantId))
      .orderBy(asc(branches.id))
      .limit(1);

    if (primaryBranch && Object.keys(branchUpdates).length > 0) {
      const [bRow] = await db
        .update(branches)
        .set(branchUpdates)
        .where(and(eq(branches.id, primaryBranch.id), eq(branches.tenantId, tenantId)))
        .returning();
      updatedBranch = bRow || primaryBranch;
    } else {
      updatedBranch = primaryBranch || null;
    }

    await writeAudit({
      tenantId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: 'owner',
      action: 'TENANT_UPDATED',
      entityType: 'Tenant',
      entityId: String(tenantId),
      details: `Datos básicos de "${updatedTenant.name}" actualizados por Owner SaaS.`,
    });

    return { updatedTenant, updatedBranch };
  });

  await invalidateTenantMembershipCache(tenantId);
  await invalidateTenantEntitlementsCache(tenantId);
  await invalidateTenantMenuCache(tenantId, existing.slug);
  if (result.updatedTenant.slug !== existing.slug) {
    await invalidateTenantMenuCache(tenantId, result.updatedTenant.slug);
  }

  return {
    tenant: serializeSafeTenant(result.updatedTenant),
    primaryBranch: result.updatedBranch,
  };
}

export async function resetTenantToDefaults(
  actor: { uid: string; email: string },
  tenantId: number,
) {
  if (!Number.isInteger(tenantId) || tenantId <= 0) {
    throw new Error('ID de restaurante inválido.');
  }

  const [existing] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!existing) throw new Error('Restaurante no encontrado.');

  const resetOutcome = await runWithTenantRls(createPool(), tenantId, async () => {
    const existingBranches = await db
      .select()
      .from(branches)
      .where(eq(branches.tenantId, tenantId))
      .orderBy(asc(branches.id));
    let primaryBranch = existingBranches[0] || null;

    const existingMemberships = await db
      .select()
      .from(memberships)
      .where(eq(memberships.tenantId, tenantId))
      .orderBy(asc(memberships.id));

    const billingEmailLower = existing.billingEmail.trim().toLowerCase();
    const keptAdmin =
      existingMemberships.find(
        (m) =>
          m.role === 'restaurant_admin' &&
          m.isActive &&
          m.email.trim().toLowerCase() === billingEmailLower,
      ) ||
      existingMemberships.find((m) => m.role === 'restaurant_admin' && m.isActive) ||
      existingMemberships.find((m) => m.role === 'restaurant_admin') ||
      null;

    const removedStaff = existingMemberships
      .filter((m) => !keptAdmin || m.id !== keptAdmin.id)
      .map((m) => ({ email: m.email, userUid: m.userUid }));

    const deletedProducts = await db
      .delete(products)
      .where(eq(products.tenantId, tenantId))
      .returning({ id: products.id });
    const deletedCategories = await db
      .delete(categories)
      .where(eq(categories.tenantId, tenantId))
      .returning({ id: categories.id });
    const deletedOrders = await db
      .delete(orders)
      .where(eq(orders.tenantId, tenantId))
      .returning({ id: orders.id });
    const deletedTables = await db
      .delete(tables)
      .where(eq(tables.tenantId, tenantId))
      .returning({ id: tables.id });

    await db.delete(stockMovements).where(eq(stockMovements.tenantId, tenantId));
    await db.delete(productRecipes).where(eq(productRecipes.tenantId, tenantId));
    await db.delete(purchaseOrders).where(eq(purchaseOrders.tenantId, tenantId));
    await db.delete(suppliers).where(eq(suppliers.tenantId, tenantId));
    await db.delete(ingredients).where(eq(ingredients.tenantId, tenantId));
    await db.delete(qrPaymentIntents).where(eq(qrPaymentIntents.tenantId, tenantId));
    await db.delete(tableRequests).where(eq(tableRequests.tenantId, tenantId));
    await db.delete(guestFeedbacks).where(eq(guestFeedbacks.tenantId, tenantId));
    await db.delete(cashMovements).where(eq(cashMovements.tenantId, tenantId));
    await db.delete(invoices).where(eq(invoices.tenantId, tenantId));
    await db.delete(fiscalClosures).where(eq(fiscalClosures.tenantId, tenantId));
    await db.delete(fiscalConfigs).where(eq(fiscalConfigs.tenantId, tenantId));
    await db.delete(cashRegisters).where(eq(cashRegisters.tenantId, tenantId));
    await db.delete(qrSessions).where(eq(qrSessions.tenantId, tenantId));
    await db.delete(reservations).where(eq(reservations.tenantId, tenantId));
    await db.delete(waitlistEntries).where(eq(waitlistEntries.tenantId, tenantId));
    await db.delete(diningRooms).where(eq(diningRooms.tenantId, tenantId));
    await db.delete(staffShifts).where(eq(staffShifts.tenantId, tenantId));
    await db.delete(guestProfiles).where(eq(guestProfiles.tenantId, tenantId));
    await db.delete(promotions).where(eq(promotions.tenantId, tenantId));
    await db.delete(ragKnowledgeChunks).where(eq(ragKnowledgeChunks.tenantId, tenantId));
    await db.delete(aiUsageLogs).where(eq(aiUsageLogs.tenantId, tenantId));
    await db.delete(messageDeliveries).where(eq(messageDeliveries.tenantId, tenantId));
    await db.delete(passwordResetCodes).where(eq(passwordResetCodes.tenantId, tenantId));
    await db.delete(planChangeRequests).where(eq(planChangeRequests.tenantId, tenantId));
    await db.delete(errorReports).where(eq(errorReports.tenantId, tenantId));
    await db.delete(auditLogs).where(eq(auditLogs.tenantId, tenantId));

    if (keptAdmin) {
      await db
        .delete(memberships)
        .where(and(eq(memberships.tenantId, tenantId), ne(memberships.id, keptAdmin.id)));
    } else {
      await db.delete(memberships).where(eq(memberships.tenantId, tenantId));
    }

    if (primaryBranch) {
      await db
        .delete(branches)
        .where(and(eq(branches.tenantId, tenantId), ne(branches.id, primaryBranch.id)));
      const [resetBranch] = await db
        .update(branches)
        .set({
          phone: '',
          isActive: true,
          isOpenNow: false,
          latitude: null,
          longitude: null,
          cuisineTag: 'Restaurante',
          discoveryBio: '',
          coverImageUrl: '',
        })
        .where(and(eq(branches.id, primaryBranch.id), eq(branches.tenantId, tenantId)))
        .returning();
      primaryBranch = resetBranch || primaryBranch;
    } else {
      const [newBranch] = await db
        .insert(branches)
        .values({
          tenantId,
          name: 'Casa Central',
          address: existing.city,
          phone: '',
          isActive: true,
        })
        .returning();
      primaryBranch = newBranch;
    }

    const [defaultRoom] = await db
      .insert(diningRooms)
      .values({
        tenantId,
        branchId: primaryBranch.id,
        name: 'Salón Principal',
      })
      .returning();

    if (keptAdmin) {
      await db
        .update(memberships)
        .set({
          branchId: primaryBranch.id,
          pinSalt: '',
          pinHash: '',
          permissionsJson: {},
          isActive: true,
        })
        .where(and(eq(memberships.id, keptAdmin.id), eq(memberships.tenantId, tenantId)));
    }

    const [resetTenant] = await db
      .update(tenants)
      .set({
        aiUsageMonth: '',
        aiUsageCount: 0,
        aiInputTokens: 0,
        aiOutputTokens: 0,
        aiTotalTokens: 0,
        lastLoginAt: null,
        lastLoginEmail: '',
        onboardingStep: 1,
        onboardingCompleted: false,
        aiTone: 'Cordial, claro y preciso con los ingredientes y alérgenos registrados.',
        mercadoPagoEnabled: false,
        mercadoPagoAccount: '',
        mercadoPagoLink: '',
        transferAlias: '',
        transferCbu: '',
        transferBankName: '',
        googleMapsReviewUrl: '',
        feedbackPromptEnabled: true,
        mercadoPagoAccessToken: '',
        mercadoPagoWebhookSecret: '',
        publicBookingEnabled: true,
        avgTurnMinutes: 35,
        deliveryEnabled: true,
        pickupEnabled: true,
        deliveryFeeCents: 150000,
        freeDeliveryAboveCents: 3500000,
        deliveryMinOrderCents: 800000,
        deliveryEtaMinutes: 40,
        deliveryZonesJson: [],
        pedidosYaEnabled: false,
        rappiEnabled: false,
        aggregatorWebhookSecret: '',
        loyaltyEnabled: true,
        loyaltyPointsPer1000Pesos: 10,
        loyaltyPesosPerPoint: 25,
        whatsappEnabled: false,
        whatsappPhoneNumberId: '',
        whatsappAccessToken: '',
        printerConfigJson: { ...DEFAULT_PRINTER_CONFIG_JSON },
        themePaletteJson: { ...DEFAULT_TENANT_THEME_PALETTE_JSON },
      })
      .where(eq(tenants.id, tenantId))
      .returning();

    await writeAudit({
      tenantId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: 'owner',
      action: 'TENANT_RESET',
      entityType: 'Tenant',
      entityId: String(tenantId),
      details: `Base del restaurante "${existing.name}" reestablecida a cero (menús: ${deletedProducts.length}, categorías: ${deletedCategories.length}, mesas: ${deletedTables.length}, pedidos: ${deletedOrders.length}, staff removido: ${removedStaff.length}).`,
    });

    return {
      resetTenant,
      primaryBranch,
      defaultRoom,
      keptAdminEmail: keptAdmin?.email || null,
      removedStaff,
      deletedCounts: {
        products: deletedProducts.length,
        categories: deletedCategories.length,
        tables: deletedTables.length,
        orders: deletedOrders.length,
        staffRemoved: removedStaff.length,
      },
    };
  });

  const deletedUsers = await cleanupOrphanedUsers(resetOutcome.removedStaff);

  await invalidateTenantMembershipCache(tenantId);
  await invalidateTenantEntitlementsCache(tenantId);
  await invalidateTenantMenuCache(tenantId, existing.slug);
  await invalidateTenantRagCache(tenantId);

  return {
    ok: true,
    tenant: serializeSafeTenant(resetOutcome.resetTenant),
    primaryBranch: resetOutcome.primaryBranch,
    defaultRoom: resetOutcome.defaultRoom,
    keptAdminEmail: resetOutcome.keptAdminEmail,
    deletedCounts: {
      ...resetOutcome.deletedCounts,
      orphanUsersDeleted: deletedUsers,
    },
  };
}

export async function deleteTenantPermanently(
  actor: { uid: string; email: string },
  tenantId: number,
) {
  if (!Number.isInteger(tenantId) || tenantId <= 0) {
    throw new Error('ID de restaurante inválido.');
  }

  const [existing] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!existing) throw new Error('Restaurante no encontrado.');

  const removedStaff = await runWithTenantRls(createPool(), tenantId, async () => {
    const tenantMemberships = await db
      .select({ email: memberships.email, userUid: memberships.userUid })
      .from(memberships)
      .where(eq(memberships.tenantId, tenantId));

    await db.delete(errorReports).where(eq(errorReports.tenantId, tenantId));
    await db.delete(auditLogs).where(eq(auditLogs.tenantId, tenantId));
    await db.delete(passwordResetCodes).where(eq(passwordResetCodes.tenantId, tenantId));

    const [deleted] = await db
      .delete(tenants)
      .where(eq(tenants.id, tenantId))
      .returning({ id: tenants.id });
    if (!deleted) throw new Error('Restaurante no encontrado.');

    return tenantMemberships;
  });

  const deletedUsers = await cleanupOrphanedUsers(removedStaff);

  await runWithGlobalRls(createPool(), async () => {
    await writeAudit({
      tenantId: null,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: 'owner',
      action: 'TENANT_DELETED',
      entityType: 'Tenant',
      entityId: String(tenantId),
      details: `Restaurante "${existing.name}" (slug: ${existing.slug}) eliminado permanentemente junto con toda su base operativa (usuarios huérfanos removidos: ${deletedUsers}).`,
    });
  });

  await invalidateTenantMembershipCache(tenantId);
  await invalidateTenantEntitlementsCache(tenantId);
  await invalidateTenantMenuCache(tenantId, existing.slug);
  await invalidateTenantRagCache(tenantId);

  return {
    ok: true,
    deletedTenantId: tenantId,
    deletedTenantName: existing.name,
    orphanUsersDeleted: deletedUsers,
  };
}

export async function getTenantRagChunks(tenantId: number, entityTypes: string[]) {
  if (entityTypes.length === 0) return [];
  const sortedKey = entityTypes.slice().sort().join(',');
  const cacheKey = CACHE_KEYS.tenantRagChunks(tenantId, sortedKey);
  type RagChunkRow = typeof ragKnowledgeChunks.$inferSelect;
  const cached = await cacheGetJson<RagChunkRow[]>(cacheKey);
  if (cached) {
    return cached;
  }

  const rows = await db
    .select()
    .from(ragKnowledgeChunks)
    .where(
      and(
        eq(ragKnowledgeChunks.tenantId, tenantId),
        inArray(ragKnowledgeChunks.entityType, entityTypes),
      ),
    );
  await cacheSetJson(cacheKey, rows, 300);
  return rows;
}

export async function upsertRagChunks(
  tenantId: number,
  chunks: Array<{
    entityType: string;
    entityId: string;
    contentText: string;
    contentHash: string;
    embeddingJson: number[];
  }>,
) {
  const now = new Date();
  for (const ch of chunks) {
    await db
      .insert(ragKnowledgeChunks)
      .values({
        tenantId,
        entityType: ch.entityType,
        entityId: ch.entityId,
        contentText: ch.contentText,
        contentHash: ch.contentHash,
        embeddingJson: ch.embeddingJson,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          ragKnowledgeChunks.tenantId,
          ragKnowledgeChunks.entityType,
          ragKnowledgeChunks.entityId,
        ],
        set: {
          contentText: ch.contentText,
          contentHash: ch.contentHash,
          embeddingJson: ch.embeddingJson,
          updatedAt: now,
        },
      });
  }
  await invalidateTenantRagCache(tenantId);
}

export async function pruneTenantRagChunks(
  tenantId: number,
  entityType: string,
  validEntityIds: string[],
) {
  if (validEntityIds.length === 0) {
    await db
      .delete(ragKnowledgeChunks)
      .where(
        and(
          eq(ragKnowledgeChunks.tenantId, tenantId),
          eq(ragKnowledgeChunks.entityType, entityType),
        ),
      );
    await invalidateTenantRagCache(tenantId);
    return;
  }
  const deleted = await db
    .delete(ragKnowledgeChunks)
    .where(
      and(
        eq(ragKnowledgeChunks.tenantId, tenantId),
        eq(ragKnowledgeChunks.entityType, entityType),
        notInArray(ragKnowledgeChunks.entityId, validEntityIds),
      ),
    )
    .returning({ id: ragKnowledgeChunks.id });
  if (deleted.length > 0) {
    await invalidateTenantRagCache(tenantId);
  }
}

const ALLOWED_ERROR_APPS: ErrorReportSourceApp[] = [
  'portal',
  'owner',
  'admin',
  'waiter',
  'kitchen',
  'qr',
  'backend',
];
const ALLOWED_ERROR_SEVERITIES: ErrorReportSeverity[] = [
  'error',
  'console_error',
  'warning',
  'fatal',
];
const ALLOWED_ERROR_STATUSES: ErrorReportStatus[] = ['new', 'investigating', 'resolved'];

export async function createErrorReport(input: {
  tenantId?: number | null;
  sourceApp?: string;
  severity?: string;
  message: string;
  stackTrace?: string;
  urlPath?: string;
  reporterEmail?: string;
  userNotes?: string;
}) {
  const cleanMessage = scrubSensitiveText(input.message, 500);
  if (!cleanMessage) {
    throw new Error('El mensaje del error no puede estar vacío.');
  }

  let resolvedTenantId: number | null = null;
  let resolvedTenantName = 'Plataforma Global';
  if (input.tenantId && Number.isInteger(Number(input.tenantId)) && Number(input.tenantId) > 0) {
    const [tRow] = await db
      .select({ id: tenants.id, name: tenants.name })
      .from(tenants)
      .where(eq(tenants.id, Number(input.tenantId)))
      .limit(1);
    if (tRow) {
      resolvedTenantId = tRow.id;
      resolvedTenantName = tRow.name;
    }
  }

  const sourceApp = ALLOWED_ERROR_APPS.includes(input.sourceApp as ErrorReportSourceApp)
    ? (input.sourceApp as ErrorReportSourceApp)
    : 'portal';
  const severity = ALLOWED_ERROR_SEVERITIES.includes(input.severity as ErrorReportSeverity)
    ? (input.severity as ErrorReportSeverity)
    : 'error';
  const urlPath = String(input.urlPath || '/').trim().slice(0, 200) || '/';
  const stackTrace = scrubSensitiveText(input.stackTrace || '', 2000);
  const reporterEmail = String(input.reporterEmail || 'anonymous').trim().slice(0, 120) || 'anonymous';
  const userNotes = scrubSensitiveText(input.userNotes || '', 500);

  const [created] = await db
    .insert(errorReports)
    .values({
      tenantId: resolvedTenantId,
      tenantName: resolvedTenantName,
      sourceApp,
      severity,
      message: cleanMessage,
      stackTrace,
      urlPath,
      reporterEmail,
      userNotes,
      status: 'new',
    })
    .returning();

  return created;
}

export async function listErrorReportsForOwner(tenantIdFilter?: number | null) {
  if (tenantIdFilter && Number.isInteger(tenantIdFilter) && tenantIdFilter > 0) {
    return db
      .select()
      .from(errorReports)
      .where(eq(errorReports.tenantId, tenantIdFilter))
      .orderBy(desc(errorReports.id))
      .limit(150);
  }
  return db.select().from(errorReports).orderBy(desc(errorReports.id)).limit(150);
}

export async function updateErrorReportStatus(
  actor: { uid: string; email: string; role: string },
  reportId: number,
  status: ErrorReportStatus,
) {
  if (!ALLOWED_ERROR_STATUSES.includes(status)) {
    throw new Error('Estado de reporte inválido.');
  }

  const [updated] = await db
    .update(errorReports)
    .set({
      status,
      resolvedAt: status === 'resolved' ? new Date() : null,
    })
    .where(eq(errorReports.id, reportId))
    .returning();

  if (!updated) {
    throw new Error('Reporte de error no encontrado.');
  }

  await writeAudit({
    tenantId: updated.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'ERROR_REPORT_STATUS_UPDATED',
    entityType: 'ErrorReport',
    entityId: String(updated.id),
    details: `Reporte #${updated.id} (${updated.tenantName}) marcado como "${status}".`,
  });

  return updated;
}

export async function createSaasLead(input: {
  restaurantName: string;
  contactName: string;
  email: string;
  phone?: string;
  city?: string;
  planInterest?: string;
  tablesCountEstimate?: number;
  notes?: string;
}): Promise<SaasLeadRecord> {
  const restaurantName = String(input.restaurantName || '').trim().slice(0, 100);
  const contactName = String(input.contactName || '').trim().slice(0, 80);
  const email = String(input.email || '').trim().toLowerCase().slice(0, 120);
  if (restaurantName.length < 2) throw new Error('Ingresá el nombre de tu restaurante.');
  if (contactName.length < 2) throw new Error('Ingresá tu nombre de contacto.');
  if (!email || !email.includes('@')) throw new Error('Ingresá un correo de contacto válido.');

  const tablesCountEstimate = Math.max(
    1,
    Math.min(500, Math.round(Number(input.tablesCountEstimate) || 15)),
  );

  const [created] = await db
    .insert(saasLeads)
    .values({
      restaurantName,
      contactName,
      email,
      phone: String(input.phone || '').trim().slice(0, 50),
      city: String(input.city || '').trim().slice(0, 80) || 'Buenos Aires',
      planInterest: String(input.planInterest || 'Pro').trim().slice(0, 40) || 'Pro',
      tablesCountEstimate,
      notes: String(input.notes || '').trim().slice(0, 500),
      status: 'new',
    })
    .returning();

  return {
    ...created,
    status: created.status as SaasLeadRecord['status'],
    createdAt: created.createdAt.toISOString(),
  };
}

export async function listSaasLeads(): Promise<SaasLeadRecord[]> {
  const rows = await db.select().from(saasLeads).orderBy(desc(saasLeads.id)).limit(100);
  return rows.map((r) => ({
    ...r,
    status: r.status as SaasLeadRecord['status'],
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function updateSaasLeadStatus(
  actor: { uid: string; email: string },
  leadId: number,
  status: 'new' | 'contacted' | 'converted',
): Promise<SaasLeadRecord> {
  if (!['new', 'contacted', 'converted'].includes(status)) {
    throw new Error('Estado de lead inválido.');
  }
  const [updated] = await db
    .update(saasLeads)
    .set({ status })
    .where(eq(saasLeads.id, leadId))
    .returning();
  if (!updated) throw new Error('Consulta comercial no encontrada.');

  await writeAudit({
    tenantId: null,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'owner',
    action: 'SAAS_LEAD_STATUS_UPDATED',
    entityType: 'SaasLead',
    entityId: String(updated.id),
    details: `Lead "${updated.restaurantName}" (${updated.email}) → ${status}.`,
  });

  return {
    ...updated,
    status: updated.status as SaasLeadRecord['status'],
    createdAt: updated.createdAt.toISOString(),
  };
}

export async function getTenantPortableExport(actor: { uid: string; email: string; tenantId: number }) {
  await assertTenantFeature(
    actor.tenantId,
    'auditAndErrorLogs',
    'Auditoría y Exportación Portable de Datos',
  );
  const [
    [tenant],
    tenantBranches,
    tenantRooms,
    tenantTables,
    tenantCategories,
    tenantProducts,
    tenantIngredients,
    tenantReservations,
    tenantFeedbacks,
    tenantOrders,
    tenantInvoices,
    tenantPromotions,
  ] = await Promise.all([
    db.select().from(tenants).where(eq(tenants.id, actor.tenantId)).limit(1),
    db.select().from(branches).where(eq(branches.tenantId, actor.tenantId)),
    db.select().from(diningRooms).where(eq(diningRooms.tenantId, actor.tenantId)),
    db.select().from(tables).where(eq(tables.tenantId, actor.tenantId)),
    db.select().from(categories).where(eq(categories.tenantId, actor.tenantId)),
    db.select().from(products).where(eq(products.tenantId, actor.tenantId)),
    db.select().from(ingredients).where(eq(ingredients.tenantId, actor.tenantId)),
    db.select().from(reservations).where(eq(reservations.tenantId, actor.tenantId)),
    db.select().from(guestFeedbacks).where(eq(guestFeedbacks.tenantId, actor.tenantId)),
    db.select().from(orders).where(eq(orders.tenantId, actor.tenantId)).orderBy(desc(orders.id)).limit(1000),
    db.select().from(invoices).where(eq(invoices.tenantId, actor.tenantId)).orderBy(desc(invoices.id)).limit(1000),
    db.select().from(promotions).where(eq(promotions.tenantId, actor.tenantId)),
  ]);

  if (!tenant) throw new Error('Restaurante no encontrado.');

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'PORTABLE_DATA_EXPORTED',
    entityType: 'Tenant',
    entityId: String(actor.tenantId),
    details: `Exportación completa portable ("Salida sin fricción") ejecutada por ${actor.email}.`,
  });

  return {
    exportedAt: new Date().toISOString(),
    format: 'restia-portable-v1',
    note: 'Tus datos te pertenecen al 100%. Podés resguardar o migrar este archivo libremente.',
    tenant: serializeSafeTenant(tenant),
    branches: tenantBranches,
    diningRooms: tenantRooms,
    tables: tenantTables,
    categories: tenantCategories,
    products: tenantProducts,
    stockItems: tenantIngredients.map(serializeIngredient),
    reservations: tenantReservations,
    guestFeedbacks: tenantFeedbacks.map(serializeGuestFeedback),
    orders: tenantOrders,
    invoices: tenantInvoices,
    promotions: tenantPromotions,
  };
}

const AI_FEATURE_LABELS: Record<AiUsageFeature, string> = {
  diner_assistant: 'Mozo IA de Mesa',
  admin_insights: 'Diagnóstico IA Admin',
  admin_copilot: 'Copiloto Chat Admin',
  menu_importer: 'Importador de Carta IA',
  menu_engineering: 'Ingeniería de Menú IA',
  rag_embedding: 'Indexación RAG',
};

export async function getOwnerTenantsTelemetry(): Promise<OwnerTenantsTelemetryReport> {
  return runWithGlobalRls(createPool(), async () => {
    const now = new Date();
    const nowMs = now.getTime();
    const ms24h = 24 * 60 * 60_000;
    const ms7d = 7 * 24 * 60 * 60_000;
    const ms30d = 30 * 24 * 60 * 60_000;
    const cutoff30d = new Date(nowMs - ms30d);
    const cutoff14d = new Date(nowMs - 13 * ms24h);
    const ym = getCurrentYearMonth();

    const [
      settings,
      plans,
      allTenants,
      allBranches,
      allTables,
      allProducts,
      allMemberships,
      allOrders,
      allInvoices,
      allCashRegisters,
      allReservations,
      allFeedbacks,
      allErrorReports,
      allAiLogs,
      allMsgDeliveries,
      allAuditLogs,
      allIngredients,
    ] = await Promise.all([
      getSaasSettings(),
      listSaasPlans(false),
      db.select().from(tenants).orderBy(desc(tenants.id)),
      db.select({ id: branches.id, tenantId: branches.tenantId }).from(branches),
      db
        .select({ id: tables.id, tenantId: tables.tenantId, code: tables.code })
        .from(tables),
      db.select({ id: products.id, tenantId: products.tenantId }).from(products),
      db
        .select({
          tenantId: memberships.tenantId,
          email: memberships.email,
          role: memberships.role,
          isActive: memberships.isActive,
        })
        .from(memberships),
      db
        .select({
          id: orders.id,
          tenantId: orders.tenantId,
          status: orders.status,
          totalCents: orders.totalCents,
          createdAt: orders.createdAt,
        })
        .from(orders),
      db
        .select({
          id: invoices.id,
          tenantId: invoices.tenantId,
          createdAt: invoices.createdAt,
        })
        .from(invoices),
      db
        .select({
          id: cashRegisters.id,
          tenantId: cashRegisters.tenantId,
          status: cashRegisters.status,
        })
        .from(cashRegisters),
      db
        .select({
          id: reservations.id,
          tenantId: reservations.tenantId,
          status: reservations.status,
          reservedFor: reservations.reservedFor,
        })
        .from(reservations),
      db
        .select({
          id: guestFeedbacks.id,
          tenantId: guestFeedbacks.tenantId,
          rating: guestFeedbacks.rating,
        })
        .from(guestFeedbacks),
      db
        .select({
          id: errorReports.id,
          tenantId: errorReports.tenantId,
          sourceApp: errorReports.sourceApp,
          severity: errorReports.severity,
          status: errorReports.status,
          createdAt: errorReports.createdAt,
        })
        .from(errorReports),
      db
        .select({
          id: aiUsageLogs.id,
          tenantId: aiUsageLogs.tenantId,
          feature: aiUsageLogs.feature,
          promptTokens: aiUsageLogs.promptTokens,
          completionTokens: aiUsageLogs.completionTokens,
          totalTokens: aiUsageLogs.totalTokens,
          createdAt: aiUsageLogs.createdAt,
        })
        .from(aiUsageLogs),
      db
        .select({
          id: messageDeliveries.id,
          tenantId: messageDeliveries.tenantId,
          createdAt: messageDeliveries.createdAt,
        })
        .from(messageDeliveries)
        .where(gte(messageDeliveries.createdAt, cutoff30d)),
      db
        .select({
          id: auditLogs.id,
          tenantId: auditLogs.tenantId,
          timestamp: auditLogs.timestamp,
        })
        .from(auditLogs)
        .where(gte(auditLogs.timestamp, cutoff30d)),
      db.select({ id: ingredients.id, tenantId: ingredients.tenantId }).from(ingredients),
    ]);

    const sysVersion = settings.systemVersion || '1.0.0';
    const planByCode = new Map(plans.map((p) => [p.code.toLowerCase(), p]));

    const toDayKey = (d: Date) => d.toISOString().slice(0, 10);
    const dailyMap = new Map<string, OwnerTelemetryDailyPoint>();
    for (let i = 13; i >= 0; i--) {
      const day = new Date(nowMs - i * ms24h);
      const key = toDayKey(day);
      const label = `${String(day.getUTCDate()).padStart(2, '0')}/${String(day.getUTCMonth() + 1).padStart(2, '0')}`;
      dailyMap.set(key, {
        date: key,
        label,
        tokensTotal: 0,
        aiRequests: 0,
        ordersCount: 0,
        revenueCents: 0,
        errorsCount: 0,
      });
    }

    const featureGlobalStats = new Map<AiUsageFeature, { tokens: number; calls: number }>([
      ['diner_assistant', { tokens: 0, calls: 0 }],
      ['admin_insights', { tokens: 0, calls: 0 }],
      ['admin_copilot', { tokens: 0, calls: 0 }],
      ['menu_importer', { tokens: 0, calls: 0 }],
      ['menu_engineering', { tokens: 0, calls: 0 }],
      ['rag_embedding', { tokens: 0, calls: 0 }],
    ]);

    const errorAppGlobalStats = new Map<string, { total: number; open: number }>();

    for (const log of allAiLogs) {
      const feat = (featureGlobalStats.has(log.feature as AiUsageFeature)
        ? log.feature
        : 'diner_assistant') as AiUsageFeature;
      const g = featureGlobalStats.get(feat)!;
      g.tokens += log.totalTokens;
      g.calls += 1;

      if (log.createdAt >= cutoff14d) {
        const pt = dailyMap.get(toDayKey(log.createdAt));
        if (pt) {
          pt.tokensTotal += log.totalTokens;
          pt.aiRequests += 1;
        }
      }
    }

    for (const ord of allOrders) {
      if (ord.createdAt >= cutoff14d) {
        const pt = dailyMap.get(toDayKey(ord.createdAt));
        if (pt) {
          pt.ordersCount += 1;
          if (ord.status !== 'Rejected' && ord.status !== 'Cancelled') {
            pt.revenueCents += ord.totalCents;
          }
        }
      }
    }

    for (const err of allErrorReports) {
      const appKey = err.sourceApp || 'portal';
      const prev = errorAppGlobalStats.get(appKey) || { total: 0, open: 0 };
      prev.total += 1;
      if (err.status !== 'resolved') prev.open += 1;
      errorAppGlobalStats.set(appKey, prev);

      if (err.createdAt >= cutoff14d) {
        const pt = dailyMap.get(toDayKey(err.createdAt));
        if (pt) {
          pt.errorsCount += 1;
        }
      }
    }

    const tenantTelemetry: OwnerTenantTelemetryItem[] = allTenants.map((t) => {
      const plan = planByCode.get(String(t.plan || '').toLowerCase()) || plans[0];
      const limits = plan?.limitsJson || DEFAULT_PLAN_LIMITS_JSON;

      const tBranches = allBranches.filter((b) => b.tenantId === t.id);
      const tTables = allTables.filter((tb) => tb.tenantId === t.id && tb.code !== 'MOSTRADOR');
      const tProducts = allProducts.filter((p) => p.tenantId === t.id);
      const tStaff = allMemberships.filter((m) => m.tenantId === t.id && m.isActive);
      const adminMem = tStaff.find((m) => m.role === 'restaurant_admin');

      const tOrders = allOrders.filter((o) => o.tenantId === t.id);
      const tOrders30d = tOrders.filter((o) => o.createdAt.getTime() >= cutoff30d.getTime());
      const tOrders7d = tOrders.filter((o) => o.createdAt.getTime() >= nowMs - ms7d);
      const cancelledOrders30d = tOrders30d.filter(
        (o) => o.status === 'Cancelled' || o.status === 'Rejected',
      ).length;
      const revenueTotalCents = tOrders
        .filter((o) => o.status !== 'Cancelled' && o.status !== 'Rejected')
        .reduce((acc, o) => acc + o.totalCents, 0);
      const revenue30dCents = tOrders30d
        .filter((o) => o.status !== 'Cancelled' && o.status !== 'Rejected')
        .reduce((acc, o) => acc + o.totalCents, 0);

      const lastOrderTs = tOrders.reduce(
        (max, o) => (o.createdAt.getTime() > max ? o.createdAt.getTime() : max),
        0,
      );

      const tInvoices = allInvoices.filter((i) => i.tenantId === t.id);
      const invoices30dCount = tInvoices.filter(
        (i) => i.createdAt.getTime() >= cutoff30d.getTime(),
      ).length;
      const openRegistersCount = allCashRegisters.filter(
        (c) => c.tenantId === t.id && c.status === 'open',
      ).length;

      const tReservations = allReservations.filter((r) => r.tenantId === t.id);
      const reservationsUpcoming = tReservations.filter(
        (r) => r.status === 'confirmed' && r.reservedFor.getTime() >= nowMs,
      ).length;

      const tFeedbacks = allFeedbacks.filter((f) => f.tenantId === t.id);
      const avgRating =
        tFeedbacks.length > 0
          ? Math.round(
              (tFeedbacks.reduce((acc, f) => acc + f.rating, 0) / tFeedbacks.length) * 10,
            ) / 10
          : null;

      const messagesSent30d = allMsgDeliveries.filter((m) => m.tenantId === t.id).length;
      const auditActions30d = allAuditLogs.filter((a) => a.tenantId === t.id).length;
      const ingredientsCount = allIngredients.filter((ing) => ing.tenantId === t.id).length;

      const tErrors = allErrorReports.filter((e) => e.tenantId === t.id);
      const errorsOpen = tErrors.filter((e) => e.status !== 'resolved').length;
      const errorsNew = tErrors.filter((e) => e.status === 'new').length;
      const errorsInvestigating = tErrors.filter((e) => e.status === 'investigating').length;
      const errorsResolved = tErrors.filter((e) => e.status === 'resolved').length;
      const errorsCriticalOpen = tErrors.filter(
        (e) => e.status !== 'resolved' && (e.severity === 'fatal' || e.severity === 'error'),
      ).length;
      const errorsLast7d = tErrors.filter((e) => e.createdAt.getTime() >= nowMs - ms7d).length;
      const lastErrTs = tErrors.reduce(
        (max, e) => (e.createdAt.getTime() > max ? e.createdAt.getTime() : max),
        0,
      );
      const errorsByApp: Record<string, number> = {};
      for (const e of tErrors) {
        const k = e.sourceApp || 'portal';
        errorsByApp[k] = (errorsByApp[k] || 0) + 1;
      }

      const tAiLogs = allAiLogs.filter((l) => l.tenantId === t.id);
      const tokensByFeature: Record<AiUsageFeature, number> = {
        diner_assistant: 0,
        admin_insights: 0,
        admin_copilot: 0,
        menu_importer: 0,
        menu_engineering: 0,
        rag_embedding: 0,
      };
      let aiTokensLast30d = 0;
      let aiCallsLast30d = 0;
      let logInputSum = 0;
      let logOutputSum = 0;
      let logTotalSum = 0;
      for (const l of tAiLogs) {
        const fk = (l.feature in tokensByFeature ? l.feature : 'diner_assistant') as AiUsageFeature;
        tokensByFeature[fk] += l.totalTokens;
        logInputSum += l.promptTokens;
        logOutputSum += l.completionTokens;
        logTotalSum += l.totalTokens;
        if (l.createdAt.getTime() >= cutoff30d.getTime()) {
          aiTokensLast30d += l.totalTokens;
          aiCallsLast30d += 1;
        }
      }

      const aiInputTokens = Math.max(t.aiInputTokens || 0, logInputSum);
      const aiOutputTokens = Math.max(t.aiOutputTokens || 0, logOutputSum);
      const aiTotalTokens = Math.max(t.aiTotalTokens || 0, logTotalSum);

      const effectiveMonthlyAiCount = t.aiUsageMonth === ym ? t.aiUsageCount : 0;
      const monthlyAiLimit = limits.monthlyAiRequests || 0;
      const aiQuotaPct =
        monthlyAiLimit > 0
          ? Math.min(100, Math.round((effectiveMonthlyAiCount / monthlyAiLimit) * 100))
          : 0;

      const lastLoginMs = t.lastLoginAt ? t.lastLoginAt.getTime() : 0;
      const daysSinceLastLogin =
        lastLoginMs > 0 ? Math.max(0, Math.floor((nowMs - lastLoginMs) / ms24h)) : null;
      const lastActivityMs = Math.max(lastLoginMs, lastOrderTs);

      let activityStatus: OwnerTenantTelemetryItem['activityStatus'] = 'active';
      if (!t.lastLoginAt) {
        activityStatus = lastOrderTs > 0 && nowMs - lastOrderTs <= ms7d ? 'low' : 'never_logged_in';
      } else if (nowMs - lastLoginMs <= ms7d) {
        activityStatus = 'active';
      } else if (nowMs - lastLoginMs <= 14 * ms24h) {
        activityStatus = 'low';
      } else {
        activityStatus = 'dormant';
      }

      const ratio = (used: number, max: number) =>
        max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
      const capacitySaturationPct = Math.max(
        ratio(tBranches.length, limits.maxBranches),
        ratio(tTables.length, limits.maxTables),
        ratio(tProducts.length, limits.maxProducts),
        ratio(tStaff.length, limits.maxStaffUsers),
      );

      let healthScore = 100;
      const riskFlags: string[] = [];

      if (t.status !== 'active') {
        healthScore -= 40;
        riskFlags.push('Cuenta suspendida');
      }
      if (t.subscriptionStatus === 'past_due' || t.subscriptionStatus === 'cancelled') {
        healthScore -= 25;
        riskFlags.push(
          t.subscriptionStatus === 'past_due' ? 'Suscripción en mora' : 'Suscripción cancelada',
        );
      }
      if (!t.lastLoginAt) {
        healthScore -= 15;
        riskFlags.push('Sin inicio de sesión registrado');
      } else if (daysSinceLastLogin !== null && daysSinceLastLogin > 14) {
        healthScore -= 20;
        riskFlags.push(`Sin login hace ${daysSinceLastLogin} días`);
      } else if (daysSinceLastLogin !== null && daysSinceLastLogin > 7) {
        healthScore -= 8;
      }
      if (errorsCriticalOpen > 0) {
        healthScore -= Math.min(30, errorsCriticalOpen * 10);
        riskFlags.push(`${errorsCriticalOpen} error(es) abierto(s)`);
      }
      if (aiQuotaPct >= 85) {
        healthScore -= 8;
        riskFlags.push(`Cuota IA al ${aiQuotaPct}%`);
      }
      if (capacitySaturationPct >= 85) {
        riskFlags.push(`Capacidad de plan al ${capacitySaturationPct}%`);
      }
      if (tOrders30d.length === 0 && nowMs - t.createdAt.getTime() > ms7d) {
        healthScore -= 12;
        riskFlags.push('0 pedidos en 30 días');
      }
      if ((t.appVersion || '1.0.0') !== sysVersion) {
        healthScore -= 4;
        riskFlags.push(`Versión desactualizada (v${t.appVersion || '1.0.0'})`);
      }
      healthScore = Math.max(0, Math.min(100, healthScore));

      return {
        tenantId: t.id,
        name: t.name,
        slug: t.slug,
        city: t.city,
        plan: t.plan,
        status: t.status as OwnerTenantTelemetryItem['status'],
        subscriptionStatus: (t.subscriptionStatus || 'active') as SubscriptionStatus,
        billingCycle: t.billingCycle === 'annual' ? 'annual' : 'monthly',
        appVersion: t.appVersion || '1.0.0',
        systemVersion: sysVersion,
        isVersionOutdated: (t.appVersion || '1.0.0') !== sysVersion,
        createdAt: t.createdAt.toISOString(),
        adminEmail: adminMem?.email || null,
        lastLoginAt: t.lastLoginAt ? t.lastLoginAt.toISOString() : null,
        lastLoginEmail: t.lastLoginEmail || '',
        daysSinceLastLogin,
        lastOrderAt: lastOrderTs > 0 ? new Date(lastOrderTs).toISOString() : null,
        lastActivityAt: lastActivityMs > 0 ? new Date(lastActivityMs).toISOString() : null,
        activityStatus,
        aiInputTokens,
        aiOutputTokens,
        aiTotalTokens,
        aiTokensLast30d,
        aiCallsTotal: tAiLogs.length,
        aiCallsLast30d,
        aiUsageMonth: ym,
        aiUsageCount: effectiveMonthlyAiCount,
        monthlyAiLimit,
        aiQuotaPct,
        tokensByFeature,
        errorsTotal: tErrors.length,
        errorsOpen,
        errorsNew,
        errorsInvestigating,
        errorsResolved,
        errorsCriticalOpen,
        errorsLast7d,
        lastErrorAt: lastErrTs > 0 ? new Date(lastErrTs).toISOString() : null,
        errorsByApp,
        ordersTotal: tOrders.length,
        orders30d: tOrders30d.length,
        orders7d: tOrders7d.length,
        cancelledOrders30d,
        revenueTotalCents,
        revenue30dCents,
        invoicesCount: tInvoices.length,
        invoices30dCount,
        openRegistersCount,
        reservationsTotal: tReservations.length,
        reservationsUpcoming,
        feedbacksCount: tFeedbacks.length,
        avgRating,
        messagesSent30d,
        auditActions30d,
        ingredientsCount,
        branchesCount: tBranches.length,
        maxBranches: limits.maxBranches,
        tablesCount: tTables.length,
        maxTables: limits.maxTables,
        productsCount: tProducts.length,
        maxProducts: limits.maxProducts,
        staffCount: tStaff.length,
        maxStaffUsers: limits.maxStaffUsers,
        capacitySaturationPct,
        healthScore,
        riskFlags,
      };
    });

    const activeTenants = tenantTelemetry.filter((t) => t.status === 'active').length;
    const activeLast24hCount = tenantTelemetry.filter(
      (t) => t.lastLoginAt && nowMs - new Date(t.lastLoginAt).getTime() <= ms24h,
    ).length;
    const activeLast7dCount = tenantTelemetry.filter(
      (t) => t.lastLoginAt && nowMs - new Date(t.lastLoginAt).getTime() <= ms7d,
    ).length;
    const dormantOrNeverCount = tenantTelemetry.filter(
      (t) => t.activityStatus === 'dormant' || t.activityStatus === 'never_logged_in',
    ).length;

    const totalTokensAllTime = tenantTelemetry.reduce((acc, t) => acc + t.aiTotalTokens, 0);
    const totalInputTokens = tenantTelemetry.reduce((acc, t) => acc + t.aiInputTokens, 0);
    const totalOutputTokens = tenantTelemetry.reduce((acc, t) => acc + t.aiOutputTokens, 0);
    const tokensLast30d = tenantTelemetry.reduce((acc, t) => acc + t.aiTokensLast30d, 0);
    const aiCallsLast30d = tenantTelemetry.reduce((acc, t) => acc + t.aiCallsLast30d, 0);

    const errorsOpenTotal = allErrorReports.filter((e) => e.status !== 'resolved').length;
    const errorsCriticalOpenTotal = allErrorReports.filter(
      (e) => e.status !== 'resolved' && (e.severity === 'fatal' || e.severity === 'error'),
    ).length;

    const avgHealthScore =
      tenantTelemetry.length > 0
        ? Math.round(
            tenantTelemetry.reduce((acc, t) => acc + t.healthScore, 0) / tenantTelemetry.length,
          )
        : 100;

    return {
      generatedAt: now.toISOString(),
      systemVersion: sysVersion,
      summary: {
        totalTenants: tenantTelemetry.length,
        activeTenants,
        suspendedTenants: tenantTelemetry.length - activeTenants,
        activeLast24hCount,
        activeLast7dCount,
        dormantOrNeverCount,
        totalTokensAllTime,
        totalInputTokens,
        totalOutputTokens,
        tokensLast30d,
        aiCallsLast30d,
        errorsTotal: allErrorReports.length,
        errorsOpen: errorsOpenTotal,
        errorsCriticalOpen: errorsCriticalOpenTotal,
        orders30d: tenantTelemetry.reduce((acc, t) => acc + t.orders30d, 0),
        revenue30dCents: tenantTelemetry.reduce((acc, t) => acc + t.revenue30dCents, 0),
        invoices30d: tenantTelemetry.reduce((acc, t) => acc + t.invoices30dCount, 0),
        messagesSent30d: tenantTelemetry.reduce((acc, t) => acc + t.messagesSent30d, 0),
        avgHealthScore,
      },
      tokensByFeatureGlobal: Array.from(featureGlobalStats.entries()).map(([feature, stat]) => ({
        feature,
        label: AI_FEATURE_LABELS[feature],
        tokens: stat.tokens,
        calls: stat.calls,
      })),
      errorsByAppGlobal: Array.from(errorAppGlobalStats.entries())
        .map(([sourceApp, stat]) => ({ sourceApp, ...stat }))
        .sort((a, b) => b.total - a.total),
      dailySeries: Array.from(dailyMap.values()),
      tenants: tenantTelemetry,
    };
  });
}
