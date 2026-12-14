import crypto from 'node:crypto';
import { createClient, type RedisClientType } from 'redis';

interface L1Entry {
  rawJson: string;
  byteSize: number;
  expiresAt: number;
}

interface RateBucketEntry {
  count: number;
  resetAt: number;
}

const L1_MAX_ENTRIES = 1000;
const L1_MAX_BYTES = 24 * 1024 * 1024; // 24 MB hard cap on Node heap cache
const RATE_MEMORY_MAX_BUCKETS = 5000;

const l1Store = new Map<string, L1Entry>();
let l1TotalBytes = 0;

const fallbackRateBuckets = new Map<string, RateBucketEntry>();

let redisClient: RedisClientType | null = null;
let redisReady = false;
let redisInitAttempted = false;
let redisErrorLogged = false;

let cacheHits = 0;
let cacheMisses = 0;
let redisHits = 0;
let l1Hits = 0;

function getRedisUrl(): string {
  return String(process.env.REDIS_URL || '').trim();
}

export function isRedisConfigured(): boolean {
  return getRedisUrl().length > 0;
}

export function isRedisConnected(): boolean {
  return Boolean(redisClient && redisReady && redisClient.isOpen);
}

export async function ensureRedisConnected(): Promise<RedisClientType | null> {
  const url = getRedisUrl();
  if (!url) return null;

  if (redisClient && redisReady && redisClient.isOpen) {
    return redisClient;
  }

  if (!redisInitAttempted) {
    redisInitAttempted = true;
    try {
      const client = createClient({
        url,
        socket: {
          connectTimeout: 2500,
          reconnectStrategy: (retries) => Math.min(retries * 300, 10_000),
        },
      }) as RedisClientType;

      client.on('ready', () => {
        redisReady = true;
        redisErrorLogged = false;
        console.log('[SIBERICA Cache] Redis conectado y activo.');
      });

      client.on('end', () => {
        redisReady = false;
      });

      client.on('error', (err) => {
        redisReady = false;
        if (!redisErrorLogged) {
          redisErrorLogged = true;
          console.warn(
            '[SIBERICA Cache] Redis no disponible; operando con caché LRU acotada en memoria:',
            err instanceof Error ? err.message : String(err),
          );
        }
      });

      redisClient = client;
      void client.connect().catch(() => {
        redisReady = false;
      });
    } catch (err) {
      redisReady = false;
      if (!redisErrorLogged) {
        redisErrorLogged = true;
        console.warn(
          '[SIBERICA Cache] No se pudo inicializar cliente Redis; usando LRU acotada:',
          err instanceof Error ? err.message : String(err),
        );
      }
      return null;
    }
  }

  return redisClient && redisReady && redisClient.isOpen ? redisClient : null;
}

// Kick off lazy connection at startup if REDIS_URL is configured
if (isRedisConfigured()) {
  void ensureRedisConnected();
}

function l1Delete(key: string): void {
  const existing = l1Store.get(key);
  if (!existing) return;
  l1TotalBytes = Math.max(0, l1TotalBytes - existing.byteSize);
  l1Store.delete(key);
}

function l1Set(key: string, rawJson: string, ttlSeconds: number): void {
  if (ttlSeconds <= 0) return;
  const byteSize = Buffer.byteLength(rawJson, 'utf8');
  if (byteSize > 2 * 1024 * 1024) {
    // Never store >2MB single blob in L1 heap
    return;
  }

  l1Delete(key);

  const now = Date.now();
  while (
    l1Store.size >= L1_MAX_ENTRIES ||
    l1TotalBytes + byteSize > L1_MAX_BYTES
  ) {
    const oldestKey = l1Store.keys().next().value;
    if (!oldestKey) break;
    l1Delete(oldestKey);
  }

  l1Store.set(key, {
    rawJson,
    byteSize,
    expiresAt: now + ttlSeconds * 1000,
  });
  l1TotalBytes += byteSize;
}

function l1Get(key: string): string | null {
  const entry = l1Store.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    l1Delete(key);
    return null;
  }
  // Refresh LRU recency
  l1Store.delete(key);
  l1Store.set(key, entry);
  return entry.rawJson;
}

export async function cacheGetJson<T>(
  key: string,
  options?: { allowL1?: boolean },
): Promise<T | null> {
  const allowL1 = options?.allowL1 !== false;
  const client = await ensureRedisConnected();

  if (
    allowL1 &&
    (!client ||
      key.startsWith('restia:rag:qemb:') ||
      key.startsWith('restia:auth:revoked_jti:'))
  ) {
    const localRaw = l1Get(key);
    if (localRaw !== null) {
      try {
        cacheHits += 1;
        l1Hits += 1;
        return JSON.parse(localRaw) as T;
      } catch {
        l1Delete(key);
      }
    }
  }

  if (client) {
    try {
      const raw = await client.get(key);
      if (raw !== null) {
        cacheHits += 1;
        redisHits += 1;
        if (allowL1 && key.startsWith('restia:rag:qemb:')) {
          l1Set(key, raw, 300);
        }
        return JSON.parse(raw) as T;
      }
      cacheMisses += 1;
      return null;
    } catch {
      // Fall back to L1 on transient Redis error
    }
  }

  if (allowL1) {
    const localRaw = l1Get(key);
    if (localRaw !== null) {
      try {
        cacheHits += 1;
        l1Hits += 1;
        return JSON.parse(localRaw) as T;
      } catch {
        l1Delete(key);
      }
    }
  }

  cacheMisses += 1;
  return null;
}

export async function cacheSetJson(
  key: string,
  value: unknown,
  ttlSeconds: number,
  options?: { storeInL1?: boolean },
): Promise<void> {
  if (ttlSeconds <= 0) return;
  let rawJson: string;
  try {
    rawJson = JSON.stringify(value);
  } catch {
    return;
  }

  const client = await ensureRedisConnected();
  if (client) {
    try {
      await client.set(key, rawJson, { EX: Math.max(1, Math.round(ttlSeconds)) });
    } catch {
      // Ignore transient Redis write failure
    }
  }

  const shouldStoreInL1 =
    options?.storeInL1 === true ||
    (options?.storeInL1 !== false && (!client || key.startsWith('restia:rag:qemb:')));
  if (shouldStoreInL1) {
    l1Set(key, rawJson, Math.min(ttlSeconds, 60 * 60 * 12));
  }
}

export async function cacheDelete(...keys: string[]): Promise<void> {
  const clean = keys.filter(Boolean);
  if (clean.length === 0) return;

  for (const k of clean) {
    l1Delete(k);
  }

  const client = await ensureRedisConnected();
  if (client) {
    try {
      await client.del(clean);
    } catch {
      // Ignore transient Redis delete failure
    }
  }
}

export async function cacheDeleteByPrefix(prefix: string): Promise<void> {
  if (!prefix) return;
  for (const k of Array.from(l1Store.keys())) {
    if (k.startsWith(prefix)) {
      l1Delete(k);
    }
  }

  const client = await ensureRedisConnected();
  if (client) {
    try {
      const pattern = `${prefix}*`;
      const batch: string[] = [];
      for await (const key of client.scanIterator({ MATCH: pattern, COUNT: 100 })) {
        if (typeof key === 'string') {
          batch.push(key);
        } else if (Array.isArray(key)) {
          for (const sub of key) batch.push(String(sub));
        }
        if (batch.length >= 100) {
          await client.del(batch.splice(0, batch.length));
        }
      }
      if (batch.length > 0) {
        await client.del(batch);
      }
    } catch {
      // Ignore transient Redis scan/delete failure
    }
  }
}

function pruneFallbackRateBuckets(now: number): void {
  if (fallbackRateBuckets.size < RATE_MEMORY_MAX_BUCKETS) return;
  for (const [k, v] of fallbackRateBuckets.entries()) {
    if (v.resetAt <= now) {
      fallbackRateBuckets.delete(k);
    }
  }
  if (fallbackRateBuckets.size >= RATE_MEMORY_MAX_BUCKETS) {
    const over = fallbackRateBuckets.size - Math.floor(RATE_MEMORY_MAX_BUCKETS * 0.8);
    let removed = 0;
    for (const k of fallbackRateBuckets.keys()) {
      fallbackRateBuckets.delete(k);
      removed += 1;
      if (removed >= over) break;
    }
  }
}

export async function incrementRateBucket(
  bucketKey: string,
  windowMs: number,
): Promise<{ count: number; resetAt: number }> {
  const now = Date.now();
  const safeWindowMs = Math.max(1000, windowMs);
  const fullKey = `restia:rl:${bucketKey}`;

  const client = await ensureRedisConnected();
  if (client) {
    try {
      const count = await client.incr(fullKey);
      let ttlMs = await client.pTTL(fullKey);
      if (count === 1 || ttlMs < 0) {
        await client.pExpire(fullKey, safeWindowMs);
        ttlMs = safeWindowMs;
      }
      return { count, resetAt: now + Math.max(1000, ttlMs) };
    } catch {
      // Fallback cleanly to bounded local rate buckets
    }
  }

  pruneFallbackRateBuckets(now);
  const existing = fallbackRateBuckets.get(fullKey);
  if (!existing || existing.resetAt <= now) {
    const next: RateBucketEntry = { count: 1, resetAt: now + safeWindowMs };
    fallbackRateBuckets.set(fullKey, next);
    return { count: next.count, resetAt: next.resetAt };
  }
  existing.count += 1;
  return { count: existing.count, resetAt: existing.resetAt };
}

export function hashCacheInput(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex').slice(0, 32);
}

export const CACHE_KEYS = {
  saasSettings: 'restia:global:saas_settings',
  saasPlans: 'restia:global:saas_plans',
  tenantEntitlements: (tenantId: number) => `restia:t:${tenantId}:entitlements`,
  tenantAiOverride: (tenantId: number) => `restia:t:${tenantId}:ai_override`,
  tenantMenuContext: (tenantId: number) => `restia:t:${tenantId}:menu_ctx`,
  tenantRagPrefix: (tenantId: number) => `restia:t:${tenantId}:rag:`,
  tenantRagChunks: (tenantId: number, entityKey: string) =>
    `restia:t:${tenantId}:rag:chunks:${entityKey}`,
  tenantMembershipPrefix: (tenantId: number) => `restia:auth:mem:${tenantId}:`,
  tenantMembership: (tenantId: number, email: string) =>
    `restia:auth:mem:${tenantId}:${hashCacheInput(email.trim().toLowerCase())}`,
  storefrontBySlug: (slug: string) => `restia:storefront:${slug.trim().toLowerCase()}`,
  ragQueryEmbedding: (mode: string, model: string, normalizedQuery: string) =>
    `restia:rag:qemb:${mode}:${hashCacheInput(model)}:${hashCacheInput(normalizedQuery)}`,
  revokedJti: (jti: string) => `restia:auth:revoked_jti:${jti}`,
  userMinIat: (scope: string, email: string) =>
    `restia:auth:min_iat:${scope}:${hashCacheInput(email.trim().toLowerCase())}`,
} as const;

export async function invalidateSaasSettingsCache(): Promise<void> {
  await cacheDelete(CACHE_KEYS.saasSettings);
}

export async function invalidateSaasPlansCache(): Promise<void> {
  await cacheDelete(CACHE_KEYS.saasPlans);
  await cacheDeleteByPrefix('restia:t:');
  await cacheDeleteByPrefix('restia:storefront:');
}

export async function invalidateTenantEntitlementsCache(tenantId: number): Promise<void> {
  await cacheDelete(CACHE_KEYS.tenantEntitlements(tenantId));
}

export async function invalidateTenantAiOverrideCache(tenantId: number): Promise<void> {
  await cacheDelete(CACHE_KEYS.tenantAiOverride(tenantId));
}

export async function invalidateTenantMenuCache(tenantId: number, slug?: string): Promise<void> {
  await cacheDelete(
    CACHE_KEYS.tenantMenuContext(tenantId),
    CACHE_KEYS.tenantEntitlements(tenantId),
  );
  if (slug) {
    await cacheDelete(CACHE_KEYS.storefrontBySlug(slug));
  } else {
    await cacheDeleteByPrefix('restia:storefront:');
  }
}

export async function invalidateTenantRagCache(tenantId: number): Promise<void> {
  await cacheDeleteByPrefix(CACHE_KEYS.tenantRagPrefix(tenantId));
}

export async function invalidateTenantMembershipCache(tenantId: number): Promise<void> {
  await cacheDeleteByPrefix(CACHE_KEYS.tenantMembershipPrefix(tenantId));
}

export async function invalidateAllTenantsEntitlementsCache(): Promise<void> {
  await cacheDeleteByPrefix('restia:t:');
}

export function clearLocalCacheForTests(): void {
  l1Store.clear();
  l1TotalBytes = 0;
  fallbackRateBuckets.clear();
  cacheHits = 0;
  cacheMisses = 0;
  redisHits = 0;
  l1Hits = 0;
}

export function getCacheDiagnostics() {
  return {
    backend: isRedisConnected() ? ('redis' as const) : ('memory_lru' as const),
    redisConfigured: isRedisConfigured(),
    redisConnected: isRedisConnected(),
    l1Entries: l1Store.size,
    l1MaxEntries: L1_MAX_ENTRIES,
    l1ApproxBytes: l1TotalBytes,
    l1MaxBytes: L1_MAX_BYTES,
    hits: cacheHits,
    misses: cacheMisses,
    redisHits,
    l1Hits,
  };
}
