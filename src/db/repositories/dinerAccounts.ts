import crypto from 'node:crypto';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { hashPassword, verifyPassword } from '../../../server/authSession.ts';
import type { VerifiedGoogleIdentity } from '../../../server/googleAuthVerifier.ts';
import { createPool, db } from '../index.ts';
import { runWithGlobalRls } from '../rls.ts';
import { branches, dinerSavedItems, dinerUsers, products, tables, tenants } from '../schema.ts';
import type {
  DinerSavedItemRecord,
  DinerUserProfile,
  PublicRecommendationPayload,
  ResolvedSibericaQrPayload,
} from '../../types.ts';

function serializeDinerUser(row: typeof dinerUsers.$inferSelect): DinerUserProfile {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    displayName: row.displayName || row.email.split('@')[0] || 'Comensal',
    avatarUrl: row.avatarUrl || '',
    authProvider: (row.authProvider as DinerUserProfile['authProvider']) || 'local',
    createdAt: row.createdAt.toISOString(),
  };
}

function serializeSavedItem(row: typeof dinerSavedItems.$inferSelect): DinerSavedItemRecord {
  return {
    id: row.id,
    itemType: row.itemType === 'dish' ? 'dish' : 'restaurant',
    tenantId: row.tenantId,
    branchId: row.branchId,
    productId: row.productId ?? null,
    venueName: row.venueName,
    venueSlug: row.venueSlug,
    branchName: row.branchName,
    city: row.city,
    address: row.address,
    cuisineTag: row.cuisineTag,
    itemTitle: row.itemTitle,
    itemPriceCents: row.itemPriceCents ?? null,
    itemImageUrl: row.itemImageUrl,
    note: row.note,
    shareCode: row.shareCode,
    createdAt: row.createdAt.toISOString(),
  };
}

function validateEmail(rawEmail: string): string {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
    throw new Error('Ingresá un correo electrónico válido.');
  }
  return email;
}

export async function registerDinerAccount(input: {
  displayName: string;
  email: string;
  password: string;
}): Promise<DinerUserProfile> {
  const displayName = String(input.displayName || '').trim().slice(0, 80);
  if (displayName.length < 2) {
    throw new Error('Ingresá tu nombre y apellido (mínimo 2 caracteres).');
  }
  const email = validateEmail(input.email);
  const password = String(input.password || '');
  const { salt, hash } = hashPassword(password);

  return runWithGlobalRls(createPool(), async () => {
    const [existing] = await db
      .select({ id: dinerUsers.id, authProvider: dinerUsers.authProvider })
      .from(dinerUsers)
      .where(eq(dinerUsers.email, email))
      .limit(1);

    if (existing) {
      if (existing.authProvider === 'google') {
        throw new Error(
          'Ese correo ya ingresó con Google. Tocá "Continuar con Google" para entrar a tu cuenta.',
        );
      }
      throw new Error('Ya existe una cuenta registrada con ese correo. Iniciá sesión.');
    }

    const [created] = await db
      .insert(dinerUsers)
      .values({
        uid: `dnr-${crypto.randomUUID()}`,
        email,
        displayName,
        avatarUrl: '',
        authProvider: 'local',
        googleSub: null,
        passwordSalt: salt,
        passwordHash: hash,
        isActive: true,
        lastLoginAt: new Date(),
      })
      .returning();

    return serializeDinerUser(created);
  });
}

export async function authenticateDinerLocal(
  rawEmail: string,
  rawPassword: string,
): Promise<DinerUserProfile> {
  const email = validateEmail(rawEmail);
  const password = String(rawPassword || '');
  if (!password) {
    throw new Error('Ingresá tu contraseña.');
  }

  return runWithGlobalRls(createPool(), async () => {
    const [row] = await db
      .select()
      .from(dinerUsers)
      .where(eq(dinerUsers.email, email))
      .limit(1);

    if (!row || !row.isActive) {
      throw new Error('Correo o contraseña inválidos.');
    }

    if (!row.passwordHash || !row.passwordSalt) {
      throw new Error('Esta cuenta está vinculada con Google. Tocá "Continuar con Google".');
    }

    if (!verifyPassword(password, row.passwordSalt, row.passwordHash)) {
      throw new Error('Correo o contraseña inválidos.');
    }

    const [updated] = await db
      .update(dinerUsers)
      .set({ lastLoginAt: new Date() })
      .where(eq(dinerUsers.id, row.id))
      .returning();

    return serializeDinerUser(updated || row);
  });
}

export async function authenticateDinerWithGoogle(
  identity: VerifiedGoogleIdentity,
): Promise<DinerUserProfile> {
  const cleanEmail = validateEmail(identity.email);
  const cleanSub = String(identity.sub || '').trim();
  if (!cleanSub) {
    throw new Error('Identificador de Google inválido.');
  }

  return runWithGlobalRls(createPool(), async () => {
    const [bySub] = await db
      .select()
      .from(dinerUsers)
      .where(eq(dinerUsers.googleSub, cleanSub))
      .limit(1);

    if (bySub) {
      if (!bySub.isActive) {
        throw new Error('Tu cuenta se encuentra deshabilitada.');
      }
      const [updated] = await db
        .update(dinerUsers)
        .set({
          email: cleanEmail,
          displayName: bySub.displayName || identity.displayName,
          avatarUrl: identity.avatarUrl || bySub.avatarUrl,
          lastLoginAt: new Date(),
        })
        .where(eq(dinerUsers.id, bySub.id))
        .returning();
      return serializeDinerUser(updated || bySub);
    }

    const [byEmail] = await db
      .select()
      .from(dinerUsers)
      .where(eq(dinerUsers.email, cleanEmail))
      .limit(1);

    if (byEmail) {
      if (!byEmail.isActive) {
        throw new Error('Tu cuenta se encuentra deshabilitada.');
      }
      const nextProvider = byEmail.passwordHash ? 'both' : 'google';
      const [linked] = await db
        .update(dinerUsers)
        .set({
          googleSub: cleanSub,
          authProvider: nextProvider,
          displayName: byEmail.displayName || identity.displayName,
          avatarUrl: identity.avatarUrl || byEmail.avatarUrl,
          lastLoginAt: new Date(),
        })
        .where(eq(dinerUsers.id, byEmail.id))
        .returning();
      return serializeDinerUser(linked || byEmail);
    }

    const [created] = await db
      .insert(dinerUsers)
      .values({
        uid: `dnr-${crypto.randomUUID()}`,
        email: cleanEmail,
        displayName: identity.displayName || cleanEmail.split('@')[0],
        avatarUrl: identity.avatarUrl || '',
        authProvider: 'google',
        googleSub: cleanSub,
        passwordSalt: '',
        passwordHash: '',
        isActive: true,
        lastLoginAt: new Date(),
      })
      .returning();

    return serializeDinerUser(created);
  });
}

export async function getDinerUserProfileByUid(uid: string): Promise<DinerUserProfile | null> {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) return null;
  return runWithGlobalRls(createPool(), async () => {
    const [row] = await db
      .select()
      .from(dinerUsers)
      .where(and(eq(dinerUsers.uid, cleanUid), eq(dinerUsers.isActive, true)))
      .limit(1);
    return row ? serializeDinerUser(row) : null;
  });
}

export async function listDinerSavedItems(dinerUserId: number): Promise<DinerSavedItemRecord[]> {
  return runWithGlobalRls(createPool(), async () => {
    const rows = await db
      .select()
      .from(dinerSavedItems)
      .where(eq(dinerSavedItems.dinerUserId, dinerUserId))
      .orderBy(desc(dinerSavedItems.createdAt), desc(dinerSavedItems.id));
    return rows.map(serializeSavedItem);
  });
}

export async function saveDinerItem(
  dinerUserId: number,
  input: {
    branchId: number;
    productId?: number | null;
    note?: string;
  },
): Promise<DinerSavedItemRecord> {
  const branchId = Number(input.branchId);
  if (!Number.isInteger(branchId) || branchId <= 0) {
    throw new Error('Sucursal inválida para guardar.');
  }
  const productId =
    input.productId !== undefined && input.productId !== null ? Number(input.productId) : null;
  if (productId !== null && (!Number.isInteger(productId) || productId <= 0)) {
    throw new Error('Plato inválido para guardar.');
  }
  const note = String(input.note || '').trim().slice(0, 280);

  return runWithGlobalRls(createPool(), async () => {
    const [branchRow] = await db
      .select({
        branch: branches,
        tenant: tenants,
      })
      .from(branches)
      .innerJoin(tenants, eq(branches.tenantId, tenants.id))
      .where(
        and(
          eq(branches.id, branchId),
          eq(branches.isActive, true),
          eq(tenants.status, 'active'),
        ),
      )
      .limit(1);

    if (!branchRow) {
      throw new Error('Restaurante o sucursal no disponible.');
    }

    let prodRow: typeof products.$inferSelect | null = null;
    if (productId !== null) {
      const [foundProd] = await db
        .select()
        .from(products)
        .where(
          and(eq(products.id, productId), eq(products.tenantId, branchRow.tenant.id)),
        )
        .limit(1);
      if (!foundProd) {
        throw new Error('El plato seleccionado no pertenece a este restaurante.');
      }
      prodRow = foundProd;
    }

    const existingQuery =
      prodRow !== null
        ? and(
            eq(dinerSavedItems.dinerUserId, dinerUserId),
            eq(dinerSavedItems.branchId, branchRow.branch.id),
            eq(dinerSavedItems.productId, prodRow.id),
          )
        : and(
            eq(dinerSavedItems.dinerUserId, dinerUserId),
            eq(dinerSavedItems.branchId, branchRow.branch.id),
            isNull(dinerSavedItems.productId),
          );

    const [existing] = await db
      .select()
      .from(dinerSavedItems)
      .where(existingQuery)
      .limit(1);

    if (existing) {
      if (note !== existing.note && input.note !== undefined) {
        const [updated] = await db
          .update(dinerSavedItems)
          .set({ note })
          .where(and(eq(dinerSavedItems.id, existing.id), eq(dinerSavedItems.dinerUserId, dinerUserId)))
          .returning();
        return serializeSavedItem(updated || existing);
      }
      return serializeSavedItem(existing);
    }

    const shareCode = crypto.randomBytes(6).toString('base64url');
    const [created] = await db
      .insert(dinerSavedItems)
      .values({
        dinerUserId,
        itemType: prodRow ? 'dish' : 'restaurant',
        tenantId: branchRow.tenant.id,
        branchId: branchRow.branch.id,
        productId: prodRow ? prodRow.id : null,
        venueName: branchRow.tenant.name,
        venueSlug: branchRow.tenant.slug,
        branchName: branchRow.branch.name,
        city: branchRow.tenant.city,
        address: branchRow.branch.address,
        cuisineTag: branchRow.branch.cuisineTag || 'Restaurante',
        itemTitle: prodRow ? prodRow.name : branchRow.tenant.name,
        itemPriceCents: prodRow ? prodRow.priceCents : null,
        itemImageUrl: prodRow?.imageUrl || branchRow.branch.coverImageUrl || '',
        note,
        shareCode,
      })
      .returning();

    return serializeSavedItem(created);
  });
}

export async function updateDinerSavedItemNote(
  dinerUserId: number,
  itemId: number,
  rawNote: string,
): Promise<DinerSavedItemRecord> {
  const cleanId = Number(itemId);
  if (!Number.isInteger(cleanId) || cleanId <= 0) {
    throw new Error('Elemento guardado inválido.');
  }
  const note = String(rawNote || '').trim().slice(0, 280);

  return runWithGlobalRls(createPool(), async () => {
    const [updated] = await db
      .update(dinerSavedItems)
      .set({ note })
      .where(and(eq(dinerSavedItems.id, cleanId), eq(dinerSavedItems.dinerUserId, dinerUserId)))
      .returning();

    if (!updated) {
      throw new Error('No encontramos ese elemento en tus guardados.');
    }
    return serializeSavedItem(updated);
  });
}

export async function deleteDinerSavedItem(
  dinerUserId: number,
  itemId: number,
): Promise<{ deletedId: number }> {
  const cleanId = Number(itemId);
  if (!Number.isInteger(cleanId) || cleanId <= 0) {
    throw new Error('Elemento guardado inválido.');
  }

  return runWithGlobalRls(createPool(), async () => {
    const [deleted] = await db
      .delete(dinerSavedItems)
      .where(and(eq(dinerSavedItems.id, cleanId), eq(dinerSavedItems.dinerUserId, dinerUserId)))
      .returning({ id: dinerSavedItems.id });

    if (!deleted) {
      throw new Error('No encontramos ese elemento en tus guardados.');
    }
    return { deletedId: deleted.id };
  });
}

export async function getPublicRecommendationByShareCode(
  rawCode: string,
): Promise<PublicRecommendationPayload> {
  const cleanCode = String(rawCode || '').trim();
  if (!cleanCode || !/^[A-Za-z0-9_-]{4,40}$/.test(cleanCode)) {
    throw new Error('Enlace de recomendación inválido.');
  }

  return runWithGlobalRls(createPool(), async () => {
    const [row] = await db
      .select({
        saved: dinerSavedItems,
        authorName: dinerUsers.displayName,
        tenantStatus: tenants.status,
        branchActive: branches.isActive,
        branchOpenNow: branches.isOpenNow,
        branchLatitude: branches.latitude,
        branchLongitude: branches.longitude,
      })
      .from(dinerSavedItems)
      .innerJoin(dinerUsers, eq(dinerSavedItems.dinerUserId, dinerUsers.id))
      .innerJoin(tenants, eq(dinerSavedItems.tenantId, tenants.id))
      .innerJoin(branches, eq(dinerSavedItems.branchId, branches.id))
      .where(eq(dinerSavedItems.shareCode, cleanCode))
      .limit(1);

    if (!row || row.tenantStatus !== 'active' || !row.branchActive) {
      throw new Error('Esta recomendación ya no está disponible.');
    }

    const firstAuthorName = (row.authorName || 'Un amigo').trim().split(/\s+/)[0] || 'Un amigo';

    return {
      saved: serializeSavedItem(row.saved),
      recommendedBy: firstAuthorName,
      isOpenNow: Boolean(row.branchOpenNow),
      latitude: row.branchLatitude ?? null,
      longitude: row.branchLongitude ?? null,
    };
  });
}

export function extractSafeSibericaQrToken(rawInput: string): string | null {
  const input = String(rawInput || '').trim();
  if (!input || input.length > 512) return null;

  // Reject dangerous schemes immediately
  if (/^(javascript|data|vbscript|file|blob):/i.test(input)) {
    return null;
  }

  // Raw token (e.g. demo-siberica-m1 or tbl-xyz-123)
  if (/^[A-Za-z0-9_-]{3,120}$/.test(input)) {
    return input;
  }

  // Relative path or URL with /qr/<token> or ?qr=<token>
  let parsed: URL | null = null;
  try {
    if (input.startsWith('/')) {
      parsed = new URL(input, 'https://siberica.local');
    } else if (/^https?:\/\//i.test(input)) {
      parsed = new URL(input);
    } else {
      return null;
    }
  } catch {
    return null;
  }

  const qrQuery = parsed.searchParams.get('qr');
  if (qrQuery && /^[A-Za-z0-9_-]{3,120}$/.test(qrQuery.trim())) {
    return qrQuery.trim();
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  if (cleanPath.startsWith('/qr/')) {
    const tokenPart = decodeURIComponent(cleanPath.slice('/qr/'.length)).trim();
    if (/^[A-Za-z0-9_-]{3,120}$/.test(tokenPart)) {
      return tokenPart;
    }
  }

  return null;
}

export async function resolveSibericaQrToken(
  rawQrInput: string,
): Promise<ResolvedSibericaQrPayload> {
  const qrToken = extractSafeSibericaQrToken(rawQrInput);
  if (!qrToken) {
    throw new Error(
      'Este código QR no corresponde a un menú de restaurante asociado a SIBERICA.',
    );
  }

  return runWithGlobalRls(createPool(), async () => {
    const [match] = await db
      .select({
        table: tables,
        branch: branches,
        tenant: tenants,
      })
      .from(tables)
      .innerJoin(branches, eq(tables.branchId, branches.id))
      .innerJoin(tenants, eq(tables.tenantId, tenants.id))
      .where(
        and(
          eq(tables.qrToken, qrToken),
          eq(tenants.status, 'active'),
          eq(branches.isActive, true),
        ),
      )
      .orderBy(asc(tables.id))
      .limit(1);

    if (!match) {
      throw new Error(
        'No encontramos ningún menú activo de SIBERICA asociado a ese código QR.',
      );
    }

    return {
      qrToken: match.table.qrToken,
      tenantId: match.tenant.id,
      tenantName: match.tenant.name,
      slug: match.tenant.slug,
      branchId: match.branch.id,
      branchName: match.branch.name,
      tableId: match.table.id,
      tableCode: match.table.code,
      tableStatus: match.table.status,
      redirectPath: `/qr/${encodeURIComponent(match.table.qrToken)}`,
    };
  });
}
