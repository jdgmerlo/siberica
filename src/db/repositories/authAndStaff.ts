import crypto from 'node:crypto';
import { and, desc, eq, gt, inArray, isNull, ne } from 'drizzle-orm';
import { hashPassword, hashPin, verifyPassword, verifyPin } from '../../../server/authSession.ts';
import { dispatchTransactionalEmail } from '../../../server/messaging.ts';
import {
  CACHE_KEYS,
  cacheGetJson,
  cacheSetJson,
  invalidateTenantEntitlementsCache,
  invalidateTenantMembershipCache,
} from '../../../server/redisCache.ts';
import { revokeAllSessionsForUser } from '../../../server/sessionRevocation.ts';
import { db } from '../index.ts';
import { memberships, passwordResetCodes, tenants, users } from '../schema.ts';
import {
  resolveStaffPermissions,
  type OwnerAuthStatus,
  type StaffPermissions,
} from '../../types.ts';
import { isDemoSandboxEmail } from './demoSandbox.ts';
import {
  assertTenantFeature,
  assertTenantResourceLimit,
  getTenantEntitlements,
} from './plansAndEntitlements.ts';
import {
  AccountSecurityError,
  PlanRestrictionError,
  SupervisorPinRequiredError,
  isConfiguredOwnerEmail,
  serializeSafeMembership,
  timingSafeStringsEqual,
  writeAudit,
  type SensitiveOperationKind,
  type StaffRole,
} from './shared.ts';

export async function authenticateRestaurantUser(email: string, password: string) {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) {
    throw new Error('Ingresá tu correo y contraseña.');
  }

  const [userRow] = await db
    .select()
    .from(users)
    .where(eq(users.email, cleanEmail))
    .limit(1);

  if (
    !userRow ||
    !userRow.isActive ||
    userRow.isGlobalOwner ||
    isConfiguredOwnerEmail(cleanEmail) ||
    !userRow.passwordHash ||
    !userRow.passwordSalt
  ) {
    throw new Error('Correo o contraseña inválidos.');
  }

  if (!verifyPassword(password, userRow.passwordSalt, userRow.passwordHash)) {
    throw new Error('Correo o contraseña inválidos.');
  }

  const userMemberships = await db
    .select({
      id: memberships.id,
      tenantId: memberships.tenantId,
      branchId: memberships.branchId,
      role: memberships.role,
      isActive: memberships.isActive,
      pinHash: memberships.pinHash,
      permissionsJson: memberships.permissionsJson,
      tenantName: tenants.name,
      tenantStatus: tenants.status,
    })
    .from(memberships)
    .innerJoin(tenants, eq(memberships.tenantId, tenants.id))
    .where(and(eq(memberships.email, cleanEmail), eq(memberships.isActive, true)));

  if (userMemberships.length === 0) {
    throw new Error('Tu usuario no tiene restaurantes activos asignados.');
  }

  const activeTenants = userMemberships
    .filter((m) => m.tenantStatus === 'active')
    .map(({ pinHash, permissionsJson, ...rest }) => ({
      ...rest,
      hasPin: Boolean(pinHash),
      permissions: resolveStaffPermissions(rest.role as StaffRole, permissionsJson),
    }));
  if (activeTenants.length === 0) {
    throw new Error('El restaurante asignado se encuentra suspendido.');
  }

  const loginNow = new Date();
  const activeTenantIds = Array.from(new Set(activeTenants.map((m) => m.tenantId)));
  await Promise.all([
    db.update(users).set({ lastLoginAt: loginNow }).where(eq(users.id, userRow.id)),
    activeTenantIds.length > 0
      ? db
          .update(tenants)
          .set({ lastLoginAt: loginNow, lastLoginEmail: cleanEmail })
          .where(inArray(tenants.id, activeTenantIds))
      : Promise.resolve(),
  ]).catch((err) => {
    console.warn('[SIBERICA Auth] No se pudo registrar lastLoginAt:', err);
  });

  return {
    user: {
      uid: userRow.uid,
      email: userRow.email,
      displayName: userRow.displayName,
    },
    memberships: activeTenants,
  };
}

export async function isUserActiveByEmail(email: string): Promise<boolean> {
  const cleanEmail = email.trim().toLowerCase();
  const [row] = await db
    .select({ isActive: users.isActive })
    .from(users)
    .where(eq(users.email, cleanEmail))
    .limit(1);
  return Boolean(row?.isActive);
}

export async function getUserMembershipsByEmail(email: string) {
  const cleanEmail = email.trim().toLowerCase();
  const rows = await db
    .select({
      id: memberships.id,
      tenantId: memberships.tenantId,
      branchId: memberships.branchId,
      role: memberships.role,
      isActive: memberships.isActive,
      pinHash: memberships.pinHash,
      permissionsJson: memberships.permissionsJson,
      tenantName: tenants.name,
      tenantStatus: tenants.status,
    })
    .from(memberships)
    .innerJoin(tenants, eq(memberships.tenantId, tenants.id))
    .innerJoin(users, eq(memberships.email, users.email))
    .where(
      and(
        eq(memberships.email, cleanEmail),
        eq(memberships.isActive, true),
        eq(users.isActive, true),
      ),
    );
  return rows.map(({ pinHash, permissionsJson, ...rest }) => ({
    ...rest,
    hasPin: Boolean(pinHash),
    permissions: resolveStaffPermissions(rest.role as StaffRole, permissionsJson),
  }));
}

export async function getUserMembershipForTenant(
  email: string,
  tenantId: number,
  allowedRoles: StaffRole[],
) {
  try {
    const cleanEmail = email.trim().toLowerCase();
    const cacheKey = CACHE_KEYS.tenantMembership(tenantId, cleanEmail);
    type CachedMembership = {
      id: number;
      tenantId: number;
      branchId: number | null;
      email: string;
      userUid: string | null;
      role: string;
      isActive: boolean;
      permissions: StaffPermissions;
    };

    const cached = await cacheGetJson<CachedMembership>(cacheKey);
    if (cached) {
      return allowedRoles.includes(cached.role as StaffRole) ? cached : null;
    }

    const rows = await db
      .select({
        id: memberships.id,
        tenantId: memberships.tenantId,
        branchId: memberships.branchId,
        email: memberships.email,
        userUid: memberships.userUid,
        role: memberships.role,
        isActive: memberships.isActive,
        permissionsJson: memberships.permissionsJson,
      })
      .from(memberships)
      .innerJoin(tenants, eq(memberships.tenantId, tenants.id))
      .innerJoin(users, eq(memberships.email, users.email))
      .where(
        and(
          eq(memberships.email, cleanEmail),
          eq(memberships.tenantId, tenantId),
          eq(memberships.isActive, true),
          eq(users.isActive, true),
          eq(tenants.status, 'active'),
        ),
      )
      .limit(1);

    const row = rows[0];
    if (!row) return null;
    const normalized: CachedMembership = {
      id: row.id,
      tenantId: row.tenantId,
      branchId: row.branchId,
      email: row.email,
      userUid: row.userUid,
      role: row.role,
      isActive: row.isActive,
      permissions: resolveStaffPermissions(row.role as StaffRole, row.permissionsJson),
    };
    await cacheSetJson(cacheKey, normalized, 20);
    if (!allowedRoles.includes(normalized.role as StaffRole)) return null;
    return normalized;
  } catch (error) {
    console.error('Database error checking tenant membership:', error);
    throw new Error('Error verificando permisos del restaurante.', { cause: error });
  }
}

function sanitizePermissionsInput(
  role: StaffRole,
  raw?: Partial<StaffPermissions>,
): StaffPermissions {
  return resolveStaffPermissions(role, raw);
}

async function assertUniquePinInTenant(
  tenantId: number,
  pin: string,
  excludeMembershipId?: number,
): Promise<void> {
  const existingRows = await db
    .select({
      id: memberships.id,
      pinSalt: memberships.pinSalt,
      pinHash: memberships.pinHash,
    })
    .from(memberships)
    .where(eq(memberships.tenantId, tenantId));

  for (const row of existingRows) {
    if (excludeMembershipId && row.id === excludeMembershipId) continue;
    if (row.pinHash && row.pinSalt && verifyPin(pin, row.pinSalt, row.pinHash)) {
      throw new Error('Ese PIN ya está asignado a otro integrante del equipo. Elegí otro número.');
    }
  }
}

export async function createOrUpdateTenantUserPassword(
  actor: { uid: string; email: string; role: string },
  input: {
    tenantId: number;
    email: string;
    displayName?: string;
    password: string;
    role: StaffRole;
    pin?: string | null;
    permissions?: Partial<StaffPermissions>;
  },
) {
  const cleanEmail = input.email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Ingresá un correo electrónico válido.');
  }
  if (!['restaurant_admin', 'waiter', 'kitchen'].includes(input.role)) {
    throw new Error('Rol inválido.');
  }
  if (isConfiguredOwnerEmail(cleanEmail)) {
    throw new AccountSecurityError(
      'No está permitido asignar ni modificar la cuenta del Owner Global como personal de un restaurante.',
      403,
    );
  }

  const [existingUser] = await db
    .select()
    .from(users)
    .where(eq(users.email, cleanEmail))
    .limit(1);

  if (existingUser?.isGlobalOwner) {
    throw new AccountSecurityError(
      'No está permitido asignar ni modificar la cuenta del Owner Global como personal de un restaurante.',
      403,
    );
  }

  const [existingMem] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.tenantId, input.tenantId), eq(memberships.email, cleanEmail)))
    .limit(1);

  if (actor.role !== 'owner' && existingUser) {
    const otherMemberships = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.email, cleanEmail), ne(memberships.tenantId, input.tenantId)))
      .limit(1);

    if (!existingMem || otherMemberships.length > 0) {
      throw new AccountSecurityError(
        'No podés crear ni modificar credenciales para un correo que ya pertenece a otro restaurante o usuario de la plataforma.',
        403,
      );
    }
  }

  if (actor.role === 'restaurant_admin') {
    if (input.role === 'waiter') {
      await assertTenantFeature(input.tenantId, 'waiterApp', 'App Mozos & Salón');
    } else if (input.role === 'kitchen') {
      await assertTenantFeature(input.tenantId, 'kitchenKds', 'Monitor de Cocina y Barra');
    } else {
      const ent = await getTenantEntitlements(input.tenantId);
      if (ent.isSubscriptionBlocked) {
        throw new PlanRestrictionError(
          ent.blockReason || 'Suscripción inactiva.',
          'SUBSCRIPTION_EXPIRED',
          402,
        );
      }
    }

    if (!existingMem || !existingMem.isActive) {
      const activeMembers = await db
        .select({ id: memberships.id })
        .from(memberships)
        .where(and(eq(memberships.tenantId, input.tenantId), eq(memberships.isActive, true)));
      await assertTenantResourceLimit(
        input.tenantId,
        'maxStaffUsers',
        activeMembers.length,
        'usuarios del equipo',
      );
    }
  }

  let nextPinSalt = existingMem?.pinSalt || '';
  let nextPinHash = existingMem?.pinHash || '';
  if (input.pin === null) {
    nextPinSalt = '';
    nextPinHash = '';
  } else if (typeof input.pin === 'string' && input.pin.trim() !== '') {
    if (actor.role === 'restaurant_admin') {
      await assertTenantFeature(input.tenantId, 'staffPinAntifraud', 'PIN Rápido y Permisos Antifraude');
    }
    const cleanPin = input.pin.trim();
    await assertUniquePinInTenant(input.tenantId, cleanPin, existingMem?.id);
    const hashed = hashPin(cleanPin);
    nextPinSalt = hashed.salt;
    nextPinHash = hashed.hash;
  }

  if (input.permissions && actor.role === 'restaurant_admin') {
    await assertTenantFeature(input.tenantId, 'staffPinAntifraud', 'PIN Rápido y Permisos Antifraude');
  }
  const nextPermissions = input.permissions
    ? sanitizePermissionsInput(input.role, input.permissions)
    : existingMem && existingMem.role === input.role
      ? resolveStaffPermissions(input.role, existingMem.permissionsJson)
      : resolveStaffPermissions(input.role, undefined);

  const { salt, hash } = hashPassword(input.password);
  const displayName = input.displayName?.trim() || cleanEmail.split('@')[0];

  let userUid = existingUser?.uid;
  if (!existingUser) {
    userUid = `usr-${crypto.randomUUID()}`;
    await db.insert(users).values({
      uid: userUid,
      email: cleanEmail,
      displayName,
      passwordSalt: salt,
      passwordHash: hash,
      isActive: true,
      isGlobalOwner: false,
    });
  } else {
    await db
      .update(users)
      .set({
        displayName,
        passwordSalt: salt,
        passwordHash: hash,
        isActive: true,
      })
      .where(eq(users.id, existingUser.id));
  }

  const [membership] = await db
    .insert(memberships)
    .values({
      tenantId: input.tenantId,
      email: cleanEmail,
      userUid: userUid!,
      role: input.role,
      pinSalt: nextPinSalt,
      pinHash: nextPinHash,
      permissionsJson: nextPermissions,
      isActive: true,
    })
    .onConflictDoUpdate({
      target: [memberships.tenantId, memberships.email],
      set: {
        role: input.role,
        pinSalt: nextPinSalt,
        pinHash: nextPinHash,
        permissionsJson: nextPermissions,
        isActive: true,
        userUid: userUid!,
      },
    })
    .returning();

  await writeAudit({
    tenantId: input.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'STAFF_CREDENTIALS_SAVED',
    entityType: 'Membership',
    entityId: String(membership.id),
    details: `Credenciales guardadas para ${cleanEmail} (${input.role}${nextPinHash ? ', con PIN rápido' : ''}).`,
  });

  await invalidateTenantMembershipCache(input.tenantId);
  await invalidateTenantEntitlementsCache(input.tenantId);
  if (existingUser) {
    await revokeAllSessionsForUser(cleanEmail, 'staff', {
      tenantId: input.tenantId,
      actorUid: actor.uid,
    });
  }

  return serializeSafeMembership(membership, displayName);
}

export async function setStaffMemberPin(
  actor: { uid: string; email: string; tenantId: number },
  membershipId: number,
  pin: string | null,
) {
  await assertTenantFeature(actor.tenantId, 'staffPinAntifraud', 'PIN Rápido y Permisos Antifraude');
  const [target] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.id, membershipId), eq(memberships.tenantId, actor.tenantId)))
    .limit(1);
  if (!target) throw new Error('Integrante no encontrado en este restaurante.');

  let pinSalt = '';
  let pinHash = '';
  if (pin !== null && String(pin).trim() !== '') {
    const cleanPin = String(pin).trim();
    await assertUniquePinInTenant(actor.tenantId, cleanPin, target.id);
    const hashed = hashPin(cleanPin);
    pinSalt = hashed.salt;
    pinHash = hashed.hash;
  }

  const [updated] = await db
    .update(memberships)
    .set({ pinSalt, pinHash })
    .where(and(eq(memberships.id, membershipId), eq(memberships.tenantId, actor.tenantId)))
    .returning();

  await invalidateTenantMembershipCache(actor.tenantId);

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: pinHash ? 'STAFF_PIN_UPDATED' : 'STAFF_PIN_CLEARED',
    entityType: 'Membership',
    entityId: String(updated.id),
    details: `${pinHash ? 'PIN rápido asignado/actualizado' : 'PIN rápido eliminado'} para ${updated.email}.`,
  });

  return serializeSafeMembership(updated);
}

export async function updateStaffMemberPermissions(
  actor: { uid: string; email: string; tenantId: number },
  membershipId: number,
  permissionsInput: Partial<StaffPermissions>,
) {
  await assertTenantFeature(actor.tenantId, 'staffPinAntifraud', 'PIN Rápido y Permisos Antifraude');
  const [target] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.id, membershipId), eq(memberships.tenantId, actor.tenantId)))
    .limit(1);
  if (!target) throw new Error('Integrante no encontrado en este restaurante.');

  const resolved = sanitizePermissionsInput(target.role as StaffRole, permissionsInput);

  const [updated] = await db
    .update(memberships)
    .set({ permissionsJson: resolved })
    .where(and(eq(memberships.id, membershipId), eq(memberships.tenantId, actor.tenantId)))
    .returning();

  await invalidateTenantMembershipCache(actor.tenantId);

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'STAFF_PERMISSIONS_UPDATED',
    entityType: 'Membership',
    entityId: String(updated.id),
    details: `Permisos antifraude actualizados para ${updated.email}: anular=${resolved.canCancelOrders ? 'Sí' : 'No'}, editar=${resolved.canEditAcceptedOrders ? 'Sí' : 'No'}, dtoMáx=${resolved.canApplyDiscounts ? `${resolved.maxDiscountPercent}%` : '0%'}, NC=${resolved.canIssueCreditNotes ? 'Sí' : 'No'}.`,
  });

  return serializeSafeMembership(updated);
}

export async function switchStaffSessionByPin(
  callerActor: { uid: string; email: string; role: StaffRole; tenantId: number },
  rawPin: string,
) {
  await assertTenantFeature(callerActor.tenantId, 'staffPinAntifraud', 'PIN Rápido y Permisos Antifraude');
  const pin = String(rawPin || '').trim();
  if (!/^\d{4,6}$/.test(pin)) {
    throw new Error('Ingresá un PIN numérico de 4 a 6 dígitos.');
  }

  const candidateRows = await db
    .select({
      membership: memberships,
      user: {
        uid: users.uid,
        email: users.email,
        displayName: users.displayName,
        isActive: users.isActive,
      },
      tenantName: tenants.name,
      tenantStatus: tenants.status,
    })
    .from(memberships)
    .innerJoin(users, eq(memberships.email, users.email))
    .innerJoin(tenants, eq(memberships.tenantId, tenants.id))
    .where(
      and(
        eq(memberships.tenantId, callerActor.tenantId),
        eq(memberships.isActive, true),
        eq(users.isActive, true),
        eq(tenants.status, 'active'),
      ),
    );

  const matched = candidateRows.find(
    (r) =>
      r.membership.pinHash &&
      r.membership.pinSalt &&
      verifyPin(pin, r.membership.pinSalt, r.membership.pinHash),
  );

  if (!matched) {
    throw new Error('PIN rápido inválido o sin asignar en este local.');
  }

  const pinNow = new Date();
  await Promise.all([
    db.update(users).set({ lastLoginAt: pinNow }).where(eq(users.uid, matched.user.uid)),
    db
      .update(tenants)
      .set({ lastLoginAt: pinNow, lastLoginEmail: matched.user.email })
      .where(eq(tenants.id, callerActor.tenantId)),
  ]).catch(() => {});

  const allUserMemberships = await getUserMembershipsByEmail(matched.user.email);

  await writeAudit({
    tenantId: callerActor.tenantId,
    actorUid: matched.user.uid,
    actorEmail: matched.user.email,
    actorRole: matched.membership.role,
    action: 'STAFF_PIN_SWITCH',
    entityType: 'Membership',
    entityId: String(matched.membership.id),
    details: `Cambio rápido de operador por PIN en terminal: ${callerActor.email} → ${matched.user.email} (${matched.membership.role}).`,
  });

  return {
    user: {
      uid: matched.user.uid,
      email: matched.user.email,
      displayName: matched.user.displayName,
    },
    memberships: allUserMemberships.filter((m) => m.tenantStatus === 'active'),
    switchedMembership: serializeSafeMembership(matched.membership, matched.user.displayName),
  };
}

function checkPermissionSatisfied(
  perms: StaffPermissions,
  operation: SensitiveOperationKind,
  discountPercentRequested = 0,
): boolean {
  if (operation === 'cancel_order') return perms.canCancelOrders;
  if (operation === 'edit_accepted_order') return perms.canEditAcceptedOrders;
  if (operation === 'issue_credit_note') return perms.canIssueCreditNotes;
  if (operation === 'apply_discount') {
    if (!perms.canApplyDiscounts) return false;
    return discountPercentRequested <= perms.maxDiscountPercent;
  }
  return false;
}

export async function authorizeSensitiveOperation(params: {
  tenantId: number;
  actorEmail: string;
  actorRole: StaffRole;
  operation: SensitiveOperationKind;
  discountPercentRequested?: number;
  supervisorPin?: string;
  reason?: string;
}): Promise<{
  authorizedBy: string;
  viaSupervisorPin: boolean;
  reason: string;
}> {
  const cleanEmail = params.actorEmail.trim().toLowerCase();
  const ent = await getTenantEntitlements(params.tenantId);
  if (!ent.plan.featuresJson.staffPinAntifraud) {
    return {
      authorizedBy: cleanEmail,
      viaSupervisorPin: false,
      reason: String(params.reason || '').trim().slice(0, 200),
    };
  }
  const [actorMem] = await db
    .select()
    .from(memberships)
    .where(
      and(
        eq(memberships.tenantId, params.tenantId),
        eq(memberships.email, cleanEmail),
        eq(memberships.isActive, true),
      ),
    )
    .limit(1);

  const effectiveRole = (actorMem?.role || params.actorRole) as StaffRole;
  const actorPerms = resolveStaffPermissions(effectiveRole, actorMem?.permissionsJson);
  const pctRequested = Math.max(0, Number(params.discountPercentRequested || 0));

  if (checkPermissionSatisfied(actorPerms, params.operation, pctRequested)) {
    return {
      authorizedBy: cleanEmail,
      viaSupervisorPin: false,
      reason: String(params.reason || '').trim().slice(0, 200),
    };
  }

  const actionLabel =
    params.operation === 'cancel_order'
      ? 'anular o rechazar pedidos'
      : params.operation === 'edit_accepted_order'
        ? 'reducir o quitar ítems de un pedido en marcha'
        : params.operation === 'issue_credit_note'
          ? 'emitir Notas de Crédito'
          : `aplicar un descuento del ${pctRequested}% (tu máximo autorizado es ${actorPerms.canApplyDiscounts ? `${actorPerms.maxDiscountPercent}%` : '0%'})`;

  const pin = String(params.supervisorPin || '').trim();
  if (!pin) {
    throw new SupervisorPinRequiredError(
      `Requiere autorización con PIN de Supervisor para ${actionLabel}.`,
      params.operation,
      'SUPERVISOR_PIN_REQUIRED',
    );
  }

  const cleanReason = String(params.reason || '').trim().slice(0, 200);
  if (cleanReason.length < 3) {
    throw new Error('Ingresá un motivo claro (mín. 3 caracteres) para registrar la autorización antifraude.');
  }

  const supervisors = await db
    .select({
      membership: memberships,
      userActive: users.isActive,
    })
    .from(memberships)
    .innerJoin(users, eq(memberships.email, users.email))
    .where(
      and(
        eq(memberships.tenantId, params.tenantId),
        eq(memberships.isActive, true),
        eq(users.isActive, true),
      ),
    );

  const authorizedSupervisor = supervisors.find((row) => {
    if (!row.membership.pinHash || !row.membership.pinSalt) return false;
    const supPerms = resolveStaffPermissions(
      row.membership.role as StaffRole,
      row.membership.permissionsJson,
    );
    if (!checkPermissionSatisfied(supPerms, params.operation, pctRequested)) return false;
    return verifyPin(pin, row.membership.pinSalt, row.membership.pinHash);
  });

  if (!authorizedSupervisor) {
    throw new SupervisorPinRequiredError(
      'PIN de supervisor incorrecto o sin permisos suficientes para autorizar esta acción.',
      params.operation,
      'INVALID_SUPERVISOR_PIN',
    );
  }

  return {
    authorizedBy: authorizedSupervisor.membership.email,
    viaSupervisorPin: true,
    reason: cleanReason,
  };
}

export async function setMembershipStatus(
  actor: { uid: string; email: string; tenantId: number },
  membershipId: number,
  isActive: boolean,
) {
  const [target] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.id, membershipId), eq(memberships.tenantId, actor.tenantId)))
    .limit(1);
  if (!target) throw new Error('Integrante no encontrado en este restaurante.');

  if (!isActive) {
    if (target.email.toLowerCase() === actor.email.toLowerCase()) {
      throw new Error('No podés desactivar tu propia cuenta mientras estás operando.');
    }
    if (target.role === 'restaurant_admin') {
      const activeAdmins = await db
        .select({ id: memberships.id })
        .from(memberships)
        .where(
          and(
            eq(memberships.tenantId, actor.tenantId),
            eq(memberships.role, 'restaurant_admin'),
            eq(memberships.isActive, true),
            ne(memberships.id, target.id),
          ),
        );
      if (activeAdmins.length === 0) {
        throw new Error('Debe permanecer al menos un Administrador activo en el restaurante.');
      }
    }
  }

  const [updated] = await db
    .update(memberships)
    .set({ isActive })
    .where(and(eq(memberships.id, membershipId), eq(memberships.tenantId, actor.tenantId)))
    .returning();

  await invalidateTenantMembershipCache(actor.tenantId);
  if (!isActive) {
    await revokeAllSessionsForUser(updated.email, 'staff', {
      tenantId: actor.tenantId,
      actorUid: actor.uid,
    });
  }

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: isActive ? 'STAFF_REACTIVATED' : 'STAFF_DEACTIVATED',
    entityType: 'Membership',
    entityId: String(updated.id),
    details: `${updated.email} (${updated.role}) ${isActive ? 'reactivado' : 'dado de baja / pausado'}.`,
  });

  return serializeSafeMembership(updated);
}

export async function deleteMembership(
  actor: { uid: string; email: string; tenantId: number },
  membershipId: number,
) {
  const [target] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.id, membershipId), eq(memberships.tenantId, actor.tenantId)))
    .limit(1);
  if (!target) throw new Error('Integrante no encontrado en este restaurante.');

  if (target.email.toLowerCase() === actor.email.toLowerCase()) {
    throw new Error('No podés eliminar tu propio acceso.');
  }
  if (target.role === 'restaurant_admin' && target.isActive) {
    const otherAdmins = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.tenantId, actor.tenantId),
          eq(memberships.role, 'restaurant_admin'),
          eq(memberships.isActive, true),
          ne(memberships.id, target.id),
        ),
      );
    if (otherAdmins.length === 0) {
      throw new Error('Debe permanecer al menos un Administrador activo en el restaurante.');
    }
  }

  const cleanTargetEmail = target.email.trim().toLowerCase();
  const [targetUser] = await db
    .select({ id: users.id, isGlobalOwner: users.isGlobalOwner })
    .from(users)
    .where(eq(users.email, cleanTargetEmail))
    .limit(1);
  if (targetUser?.isGlobalOwner || isConfiguredOwnerEmail(cleanTargetEmail)) {
    throw new AccountSecurityError('No podés eliminar el acceso del Owner Global.', 403);
  }

  await db
    .delete(memberships)
    .where(and(eq(memberships.id, membershipId), eq(memberships.tenantId, actor.tenantId)));

  const remainingMemberships = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(eq(memberships.email, cleanTargetEmail))
    .limit(1);

  if (remainingMemberships.length === 0 && targetUser && !targetUser.isGlobalOwner) {
    await db
      .delete(users)
      .where(and(eq(users.id, targetUser.id), eq(users.isGlobalOwner, false)));
  }

  await invalidateTenantMembershipCache(actor.tenantId);
  await revokeAllSessionsForUser(cleanTargetEmail, 'staff', {
    tenantId: actor.tenantId,
    actorUid: actor.uid,
  });

  await writeAudit({
    tenantId: actor.tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: 'restaurant_admin',
    action: 'STAFF_REMOVED',
    entityType: 'Membership',
    entityId: String(target.id),
    details: `Acceso de ${target.email} (${target.role}) eliminado del restaurante.`,
  });

  return { id: target.id };
}

export async function getOwnerAuthStatus(): Promise<OwnerAuthStatus> {
  const envPass = process.env.OWNER_PASSWORD?.trim();
  const envEmail = process.env.OWNER_EMAIL?.trim().toLowerCase();
  if (envPass && envPass.length >= 6) {
    return {
      configured: Boolean(envEmail && envEmail.includes('@')),
      envControlled: true,
    };
  }
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.isGlobalOwner, true), eq(users.isActive, true)))
    .limit(1);
  return { configured: existing.length > 0, envControlled: false };
}

export async function setupInitialGlobalOwner(email: string, password: string, displayName?: string) {
  const envPass = process.env.OWNER_PASSWORD?.trim();
  if (envPass && envPass.length >= 6) {
    throw new Error('El acceso Owner está configurado mediante variables de entorno del servidor.');
  }

  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Ingresá un correo electrónico válido para el Owner.');
  }
  const { salt, hash } = hashPassword(password);
  const cleanName = (displayName || 'Owner SaaS').trim().slice(0, 80);

  const existingOwner = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.isGlobalOwner, true))
    .limit(1);

  if (existingOwner.length > 0) {
    throw new Error('La cuenta Owner ya fue configurada previamente. Iniciá sesión.');
  }

  const [existingByEmail] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, cleanEmail))
    .limit(1);

  if (existingByEmail) {
    throw new AccountSecurityError(
      'Ese correo ya está registrado como usuario de un restaurante. Utilizá un correo exclusivo para el Owner Global.',
      403,
    );
  }

  const [existingMembership] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(eq(memberships.email, cleanEmail))
    .limit(1);

  if (existingMembership) {
    throw new AccountSecurityError(
      'Ese correo ya está asignado a un restaurante. Utilizá un correo exclusivo para el Owner Global.',
      403,
    );
  }

  const [ownerUser] = await db
    .insert(users)
    .values({
      uid: `owner-${crypto.randomUUID()}`,
      email: cleanEmail,
      displayName: cleanName,
      passwordSalt: salt,
      passwordHash: hash,
      isActive: true,
      isGlobalOwner: true,
    })
    .returning();

  await writeAudit({
    tenantId: null,
    actorUid: ownerUser.uid,
    actorEmail: ownerUser.email,
    actorRole: 'owner',
    action: 'OWNER_BOOTSTRAP_COMPLETED',
    entityType: 'User',
    entityId: String(ownerUser.id),
    details: `Cuenta Owner global configurada para ${ownerUser.email}.`,
  });

  return {
    uid: ownerUser.uid,
    email: ownerUser.email,
    displayName: ownerUser.displayName,
  };
}

export async function authenticateGlobalOwner(email: string, password: string) {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) {
    throw new Error('Ingresá tu correo y contraseña de Owner.');
  }

  const envPass = process.env.OWNER_PASSWORD?.trim();
  const envEmail = process.env.OWNER_EMAIL?.trim().toLowerCase();
  if (envPass && envPass.length >= 6) {
    if (!envEmail || !envEmail.includes('@')) {
      throw new Error(
        'Configuración del servidor incompleta: definí OWNER_EMAIL junto con OWNER_PASSWORD.',
      );
    }
    const emailMatches = timingSafeStringsEqual(cleanEmail, envEmail);
    const passMatches = timingSafeStringsEqual(password, envPass);
    if (!emailMatches || !passMatches) {
      throw new Error('Credenciales de Owner inválidas.');
    }
    return {
      uid: 'owner-env',
      email: envEmail,
      displayName: 'Owner SaaS',
    };
  }

  const [ownerRow] = await db
    .select()
    .from(users)
    .where(and(eq(users.email, cleanEmail), eq(users.isGlobalOwner, true), eq(users.isActive, true)))
    .limit(1);

  if (!ownerRow || !ownerRow.passwordHash || !ownerRow.passwordSalt) {
    throw new Error('Credenciales de Owner inválidas.');
  }

  if (!verifyPassword(password, ownerRow.passwordSalt, ownerRow.passwordHash)) {
    throw new Error('Credenciales de Owner inválidas.');
  }

  await db
    .update(users)
    .set({ lastLoginAt: new Date() })
    .where(eq(users.id, ownerRow.id))
    .catch(() => {});

  return {
    uid: ownerRow.uid,
    email: ownerRow.email,
    displayName: ownerRow.displayName,
  };
}

export async function isGlobalOwnerActive(email: string): Promise<boolean> {
  const envPass = process.env.OWNER_PASSWORD?.trim();
  const envEmail = process.env.OWNER_EMAIL?.trim().toLowerCase();
  const cleanEmail = email.trim().toLowerCase();
  if (envPass && envPass.length >= 6) {
    if (!envEmail || !envEmail.includes('@')) return false;
    return timingSafeStringsEqual(cleanEmail, envEmail);
  }
  const [ownerRow] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.email, cleanEmail), eq(users.isGlobalOwner, true), eq(users.isActive, true)))
    .limit(1);
  return Boolean(ownerRow);
}

export async function changeUserPasswordByEmail(
  email: string,
  currentPassword: string,
  newPassword: string,
  scope: 'staff' | 'owner',
) {
  const cleanEmail = email.trim().toLowerCase();
  if (!currentPassword || !newPassword) {
    throw new Error('Completá la contraseña actual y la nueva contraseña.');
  }
  if (newPassword.length < 6) {
    throw new Error('La nueva contraseña debe tener al menos 6 caracteres.');
  }
  if (currentPassword === newPassword) {
    throw new Error('La nueva contraseña debe ser diferente a la actual.');
  }

  if (scope === 'owner') {
    const envPass = process.env.OWNER_PASSWORD?.trim();
    if (envPass && envPass.length >= 6) {
      throw new Error(
        'La clave de Owner se administra por variable de entorno OWNER_PASSWORD del servidor.',
      );
    }
    const [ownerRow] = await db
      .select()
      .from(users)
      .where(and(eq(users.email, cleanEmail), eq(users.isGlobalOwner, true), eq(users.isActive, true)))
      .limit(1);
    if (!ownerRow || !ownerRow.passwordHash || !ownerRow.passwordSalt) {
      throw new Error('Cuenta Owner no encontrada.');
    }
    if (!verifyPassword(currentPassword, ownerRow.passwordSalt, ownerRow.passwordHash)) {
      throw new Error('La contraseña actual es incorrecta.');
    }
    const { salt, hash } = hashPassword(newPassword);
    await db.update(users).set({ passwordSalt: salt, passwordHash: hash }).where(eq(users.id, ownerRow.id));
    await revokeAllSessionsForUser(cleanEmail, 'owner', {
      tenantId: null,
      actorUid: ownerRow.uid,
    });
    await writeAudit({
      tenantId: null,
      actorUid: ownerRow.uid,
      actorEmail: ownerRow.email,
      actorRole: 'owner',
      action: 'OWNER_PASSWORD_CHANGED',
      entityType: 'User',
      entityId: String(ownerRow.id),
      details: 'Contraseña de Owner actualizada por el propio usuario.',
    });
    return { ok: true };
  }

  if (isConfiguredOwnerEmail(cleanEmail)) {
    throw new AccountSecurityError(
      'La cuenta de Owner Global debe cambiar su contraseña desde /owner.',
      403,
    );
  }
  if (isDemoSandboxEmail(cleanEmail)) {
    throw new AccountSecurityError(
      'La cuenta de demostración pública es de solo prueba y no admite cambios de contraseña.',
      403,
    );
  }

  const [userRow] = await db
    .select()
    .from(users)
    .where(and(eq(users.email, cleanEmail), eq(users.isActive, true), eq(users.isGlobalOwner, false)))
    .limit(1);
  if (!userRow || !userRow.passwordHash || !userRow.passwordSalt) {
    throw new Error('Usuario no encontrado o inactivo.');
  }
  if (!verifyPassword(currentPassword, userRow.passwordSalt, userRow.passwordHash)) {
    throw new Error('La contraseña actual es incorrecta.');
  }

  const { salt, hash } = hashPassword(newPassword);
  await db.update(users).set({ passwordSalt: salt, passwordHash: hash }).where(eq(users.id, userRow.id));
  await revokeAllSessionsForUser(cleanEmail, 'staff', {
    tenantId: null,
    actorUid: userRow.uid,
  });

  await writeAudit({
    tenantId: null,
    actorUid: userRow.uid,
    actorEmail: userRow.email,
    actorRole: 'staff',
    action: 'USER_PASSWORD_CHANGED',
    entityType: 'User',
    entityId: String(userRow.id),
    details: `Contraseña actualizada por ${userRow.email}.`,
  });

  return { ok: true };
}

export async function createStaffPasswordResetCode(
  actor: { uid: string; email: string; role: string },
  tenantId: number,
  membershipId: number,
) {
  const [target] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.id, membershipId), eq(memberships.tenantId, tenantId)))
    .limit(1);
  if (!target) {
    throw new Error('Integrante no encontrado en este restaurante.');
  }

  const cleanTargetEmail = target.email.trim().toLowerCase();
  if (isConfiguredOwnerEmail(cleanTargetEmail)) {
    throw new AccountSecurityError('No se puede generar un código de recuperación para el Owner Global.', 403);
  }
  if (isDemoSandboxEmail(cleanTargetEmail)) {
    throw new AccountSecurityError(
      'No se puede generar un código de recuperación para la cuenta demo en vivo.',
      403,
    );
  }
  const [targetUser] = await db
    .select({ id: users.id, isGlobalOwner: users.isGlobalOwner })
    .from(users)
    .where(eq(users.email, cleanTargetEmail))
    .limit(1);
  if (!targetUser || targetUser.isGlobalOwner) {
    throw new AccountSecurityError('No se puede generar un código de recuperación para esta cuenta.', 403);
  }

  if (actor.role !== 'owner') {
    const otherMemberships = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.email, cleanTargetEmail), ne(memberships.tenantId, tenantId)))
      .limit(1);
    if (otherMemberships.length > 0) {
      throw new AccountSecurityError(
        'Este usuario está compartido con otros restaurantes. Debe recuperar su clave por correo desde el flujo de autoservicio.',
        403,
      );
    }
  }
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rawCode = '';
  for (let i = 0; i < 8; i++) {
    rawCode += alphabet[crypto.randomInt(0, alphabet.length)];
  }
  const codeHash = crypto.createHash('sha256').update(rawCode).digest('hex');
  const expiresAt = new Date(Date.now() + 15 * 60_000);

  await db
    .delete(passwordResetCodes)
    .where(
      and(
        eq(passwordResetCodes.email, cleanTargetEmail),
        isNull(passwordResetCodes.usedAt),
      ),
    );

  await db.insert(passwordResetCodes).values({
    email: cleanTargetEmail,
    tenantId,
    codeHash,
    createdByEmail: actor.email,
    expiresAt,
  });

  await dispatchTransactionalEmail({
    tenantId,
    to: cleanTargetEmail,
    subject: 'SIBERICA — Código de recuperación de contraseña (15 min)',
    text: `Hola,\n\nSe generó un código temporal para restablecer tu contraseña en SIBERICA: ${rawCode}\nVence en 15 minutos.\n\nSi no solicitaste este código, ignorá este correo.`,
    eventType: 'staff_password_reset',
  });

  await writeAudit({
    tenantId,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'PASSWORD_RESET_CODE_CREATED',
    entityType: 'Membership',
    entityId: String(target.id),
    details: `Código de recuperación de 15 min generado para ${cleanTargetEmail}.`,
  });

  return {
    code: rawCode,
    email: cleanTargetEmail,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function requestPublicPasswordResetCode(email: string): Promise<{
  ok: true;
  message: string;
}> {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 160) {
    throw new Error('Ingresá un correo electrónico válido.');
  }

  const uniformResponse = {
    ok: true as const,
    message:
      'Si el correo pertenece a una cuenta activa, te enviamos un código de recuperación válido por 15 minutos.',
  };

  if (isConfiguredOwnerEmail(cleanEmail) || isDemoSandboxEmail(cleanEmail)) {
    return uniformResponse;
  }

  const [userRow] = await db
    .select()
    .from(users)
    .where(and(eq(users.email, cleanEmail), eq(users.isActive, true), eq(users.isGlobalOwner, false)))
    .limit(1);

  if (!userRow) {
    return uniformResponse;
  }

  const activeMemRows = await db
    .select({
      tenantId: memberships.tenantId,
      tenantStatus: tenants.status,
    })
    .from(memberships)
    .innerJoin(tenants, eq(memberships.tenantId, tenants.id))
    .where(
      and(
        eq(memberships.email, cleanEmail),
        eq(memberships.isActive, true),
        eq(tenants.status, 'active'),
      ),
    )
    .limit(1);

  const primaryTenantId = activeMemRows[0]?.tenantId ?? null;
  if (primaryTenantId === null) {
    return uniformResponse;
  }

  const recentThreshold = new Date(Date.now() - 45_000);
  const [recentCode] = await db
    .select({ id: passwordResetCodes.id })
    .from(passwordResetCodes)
    .where(
      and(
        eq(passwordResetCodes.email, cleanEmail),
        isNull(passwordResetCodes.usedAt),
        gt(passwordResetCodes.createdAt, recentThreshold),
      ),
    )
    .limit(1);

  if (recentCode) {
    return uniformResponse;
  }

  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rawCode = '';
  for (let i = 0; i < 8; i++) {
    rawCode += alphabet[crypto.randomInt(0, alphabet.length)];
  }
  const codeHash = crypto.createHash('sha256').update(rawCode).digest('hex');
  const expiresAt = new Date(Date.now() + 15 * 60_000);

  await db
    .delete(passwordResetCodes)
    .where(and(eq(passwordResetCodes.email, cleanEmail), isNull(passwordResetCodes.usedAt)));

  await db.insert(passwordResetCodes).values({
    email: cleanEmail,
    tenantId: primaryTenantId,
    codeHash,
    createdByEmail: 'self_service',
    expiresAt,
  });

  await dispatchTransactionalEmail({
    tenantId: primaryTenantId,
    to: cleanEmail,
    subject: 'SIBERICA — Código de recuperación de contraseña (15 min)',
    text: `Hola ${userRow.displayName || ''},\n\nRecibimos una solicitud para restablecer tu contraseña en SIBERICA.\nTu código de verificación es: ${rawCode}\n\nEste código vence en 15 minutos.\nSi no realizaste esta solicitud, podés ignorar este mensaje.`,
    eventType: 'staff_password_reset_self',
  });

  await writeAudit({
    tenantId: primaryTenantId,
    actorUid: userRow.uid,
    actorEmail: cleanEmail,
    actorRole: 'staff',
    action: 'PASSWORD_RESET_SELF_REQUESTED',
    entityType: 'User',
    entityId: String(userRow.id),
    details: `Solicitud de recuperación de contraseña por correo para ${cleanEmail}.`,
  });

  return uniformResponse;
}

export async function redeemPasswordResetCode(
  email: string,
  code: string,
  newPassword: string,
) {
  const cleanEmail = email.trim().toLowerCase();
  const cleanCode = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Ingresá tu correo electrónico.');
  }
  if (cleanCode.length < 6) {
    throw new Error('Ingresá el código de recuperación.');
  }
  if (!newPassword || newPassword.length < 6) {
    throw new Error('La nueva contraseña debe tener al menos 6 caracteres.');
  }

  const codeHash = crypto.createHash('sha256').update(cleanCode).digest('hex');
  const now = new Date();

  const redeemed = await db.transaction(async (tx) => {
    const [resetRow] = await tx
      .select()
      .from(passwordResetCodes)
      .where(
        and(
          eq(passwordResetCodes.email, cleanEmail),
          eq(passwordResetCodes.codeHash, codeHash),
          isNull(passwordResetCodes.usedAt),
          gt(passwordResetCodes.expiresAt, now),
        ),
      )
      .orderBy(desc(passwordResetCodes.id))
      .limit(1);

    if (!resetRow) {
      throw new Error('Código inválido, ya utilizado o expirado (vigencia 15 minutos).');
    }

    if (isConfiguredOwnerEmail(cleanEmail) || isDemoSandboxEmail(cleanEmail)) {
      throw new AccountSecurityError('No se puede restablecer esta cuenta por este medio.', 403);
    }

    const [userRow] = await tx
      .select()
      .from(users)
      .where(and(eq(users.email, cleanEmail), eq(users.isActive, true), eq(users.isGlobalOwner, false)))
      .limit(1);
    if (!userRow) {
      throw new Error('La cuenta se encuentra inactiva o no es elegible para recuperación.');
    }

    if (resetRow.createdByEmail !== 'self_service' && resetRow.tenantId) {
      const otherMemberships = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .where(and(eq(memberships.email, cleanEmail), ne(memberships.tenantId, resetRow.tenantId)))
        .limit(1);
      if (otherMemberships.length > 0) {
        throw new AccountSecurityError(
          'Código administrativo bloqueado: usuario compartido con otros restaurantes.',
          403,
        );
      }
    }

    const { salt, hash } = hashPassword(newPassword);
    await tx
      .update(users)
      .set({ passwordSalt: salt, passwordHash: hash })
      .where(eq(users.id, userRow.id));

    await tx
      .update(passwordResetCodes)
      .set({ usedAt: now })
      .where(eq(passwordResetCodes.id, resetRow.id));

    return { user: userRow, tenantId: resetRow.tenantId };
  });

  await revokeAllSessionsForUser(cleanEmail, 'staff', {
    tenantId: redeemed.tenantId,
    actorUid: redeemed.user.uid,
  });

  await writeAudit({
    tenantId: redeemed.tenantId,
    actorUid: redeemed.user.uid,
    actorEmail: redeemed.user.email,
    actorRole: 'staff',
    action: 'USER_PASSWORD_RESET_WITH_CODE',
    entityType: 'User',
    entityId: String(redeemed.user.id),
    details: `Contraseña restablecida con código de recuperación por ${redeemed.user.email}.`,
  });

  return { ok: true, email: cleanEmail };
}
