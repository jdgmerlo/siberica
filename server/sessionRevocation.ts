import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  SESSION_TTL_SECONDS,
  getUserSessionRevocationEpoch,
  markUserSessionRevocationEpoch,
  verifyRestaurantSessionToken,
  type SessionScope,
  type SessionTokenPayload,
} from './authSession.ts';
import { CACHE_KEYS, cacheGetJson, cacheSetJson } from './redisCache.ts';
import { createPool, db } from '../src/db/index.ts';
import { rlsTxStorage, runWithGlobalRls } from '../src/db/rls.ts';
import { auditLogs } from '../src/db/schema.ts';

interface RevokedJtiRecord {
  revokedAt: number;
  exp: number;
}

interface MinIatRecord {
  minIatMs: number;
}

export async function revokeSessionToken(
  token: string,
  expectedScope?: SessionScope,
): Promise<void> {
  const payload = verifyRestaurantSessionToken(token, expectedScope);
  if (!payload) return;

  const remainingSeconds = Math.max(1, Math.ceil((payload.exp - Date.now()) / 1000));
  const record: RevokedJtiRecord = {
    revokedAt: Date.now(),
    exp: payload.exp,
  };
  await cacheSetJson(CACHE_KEYS.revokedJti(payload.jti), record, remainingSeconds, {
    storeInL1: true,
  });

  if (rlsTxStorage.getStore()?.scope === 'tenant') {
    return;
  }

  try {
    const insertRevocationAudit = async () => {
      await db.insert(auditLogs).values({
        tenantId: null,
        actorUid: payload.uid,
        actorEmail: payload.email.trim().toLowerCase(),
        actorRole: payload.scope,
        action: 'AUTH_TOKEN_REVOKED',
        entityType: 'Session',
        entityId: payload.jti,
        details: String(payload.exp),
      });
    };
    if (rlsTxStorage.getStore()?.scope === 'global') {
      await insertRevocationAudit();
    } else {
      await runWithGlobalRls(createPool(), insertRevocationAudit);
    }
  } catch {
    // Non-fatal if DB is unavailable (e.g., isolated HTTP unit tests without PostgreSQL)
  }
}

export async function revokeAllSessionsForUser(
  email: string,
  scope: SessionScope,
  options?: {
    tenantId?: number | null;
    actorUid?: string;
    skipAuditWrite?: boolean;
  },
): Promise<number> {
  const cleanEmail = email.trim().toLowerCase();
  const prevEpoch = getUserSessionRevocationEpoch(cleanEmail, scope);
  const revokeAtMs = Math.max(Date.now(), prevEpoch);
  markUserSessionRevocationEpoch(cleanEmail, scope, revokeAtMs);

  await cacheSetJson(
    CACHE_KEYS.userMinIat(scope, cleanEmail),
    { minIatMs: revokeAtMs } satisfies MinIatRecord,
    SESSION_TTL_SECONDS,
  );

  if (options?.skipAuditWrite) {
    return revokeAtMs;
  }

  try {
    const targetTenantId = options?.tenantId ?? null;
    const writeMarker = async () => {
      await db.insert(auditLogs).values({
        tenantId: targetTenantId,
        actorUid: options?.actorUid || cleanEmail,
        actorEmail: cleanEmail,
        actorRole: scope,
        action: 'AUTH_SESSIONS_REVOKED',
        entityType: 'Session',
        entityId: String(revokeAtMs),
        details: `Sesiones previas revocadas para ${cleanEmail} (${scope}).`,
      });
    };

    const currentStore = rlsTxStorage.getStore();
    if (currentStore?.scope === 'tenant') {
      if (targetTenantId && targetTenantId === currentStore.tenantId) {
        await writeMarker();
      }
    } else if (currentStore?.scope === 'global') {
      await writeMarker();
    } else {
      await runWithGlobalRls(createPool(), writeMarker);
    }
  } catch {
    // Non-fatal if DB unavailable in unit tests
  }

  return revokeAtMs;
}

export async function isSessionTokenRevoked(
  session: Pick<SessionTokenPayload, 'email' | 'scope' | 'jti' | 'iat'>,
): Promise<boolean> {
  const cleanEmail = session.email.trim().toLowerCase();

  // 1. In-process revocation epoch check (sub-ms exact within same worker)
  const localEpoch = getUserSessionRevocationEpoch(cleanEmail, session.scope);
  if (localEpoch > 0 && session.iat <= localEpoch) {
    return true;
  }

  // 2. Redis / L1 per-token JTI check
  const jtiHit = await cacheGetJson<RevokedJtiRecord>(CACHE_KEYS.revokedJti(session.jti));
  if (jtiHit) {
    return true;
  }

  // 3. Redis / L1 per-user minimum issued-at check
  const minIatHit = await cacheGetJson<MinIatRecord>(
    CACHE_KEYS.userMinIat(session.scope, cleanEmail),
  );
  if (minIatHit && typeof minIatHit.minIatMs === 'number' && session.iat <= minIatHit.minIatMs) {
    markUserSessionRevocationEpoch(cleanEmail, session.scope, minIatHit.minIatMs);
    return true;
  }

  // 4. Durable PostgreSQL audit_logs check on cache miss (outside active tenant-scoped tx)
  if (rlsTxStorage.getStore()?.scope === 'tenant') {
    return false;
  }

  try {
    const checkDb = async () => {
      const [revokedTokenRow] = await db
        .select({
          entityId: auditLogs.entityId,
          details: auditLogs.details,
        })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.action, 'AUTH_TOKEN_REVOKED'),
            eq(auditLogs.entityType, 'Session'),
            eq(auditLogs.entityId, session.jti),
          ),
        )
        .limit(1);

      if (revokedTokenRow) {
        const expMs = Number(revokedTokenRow.details) || Date.now() + SESSION_TTL_SECONDS * 1000;
        const ttl = Math.max(60, Math.ceil((expMs - Date.now()) / 1000));
        await cacheSetJson(
          CACHE_KEYS.revokedJti(session.jti),
          { revokedAt: Date.now(), exp: expMs } satisfies RevokedJtiRecord,
          ttl,
          { storeInL1: true },
        );
        return true;
      }

      const [latestEpochRow] = await db
        .select({
          entityId: auditLogs.entityId,
          timestamp: auditLogs.timestamp,
        })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.actorEmail, cleanEmail),
            inArray(auditLogs.action, ['AUTH_SESSIONS_REVOKED']),
            eq(auditLogs.actorRole, session.scope),
          ),
        )
        .orderBy(desc(auditLogs.id))
        .limit(1);

      if (latestEpochRow) {
        const minIatMs =
          Number(latestEpochRow.entityId) ||
          (latestEpochRow.timestamp instanceof Date ? latestEpochRow.timestamp.getTime() : 0);
        if (minIatMs > 0) {
          markUserSessionRevocationEpoch(cleanEmail, session.scope, minIatMs);
          await cacheSetJson(
            CACHE_KEYS.userMinIat(session.scope, cleanEmail),
            { minIatMs } satisfies MinIatRecord,
            SESSION_TTL_SECONDS,
          );
          if (session.iat <= minIatMs) {
            return true;
          }
        }
      }

      return false;
    };

    if (rlsTxStorage.getStore()?.scope === 'global') {
      return await checkDb();
    }
    return await runWithGlobalRls(createPool(), checkDb);
  } catch {
    return false;
  }
}
