export interface OfflineCacheEnvelope<T> {
  savedAt: string;
  data: T;
}

const MAX_CACHE_CHARS = 1_500_000;

export function workspaceCacheKey(tenantId: number): string {
  return `restia:cache:workspace:${tenantId}`;
}

export function cashCacheKey(tenantId: number): string {
  return `restia:cache:cash:${tenantId}`;
}

export function qrSessionCacheKey(qrToken: string): string {
  return `restia:cache:qr:${qrToken.trim()}`;
}

export function saveOfflineCache<T>(key: string, data: T): boolean {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return false;
  }
  try {
    const payload: OfflineCacheEnvelope<T> = {
      savedAt: new Date().toISOString(),
      data,
    };
    const serialized = JSON.stringify(payload);
    if (serialized.length > MAX_CACHE_CHARS) {
      return false;
    }
    window.localStorage.setItem(key, serialized);
    return true;
  } catch {
    return false;
  }
}

export function readOfflineCache<T>(key: string): OfflineCacheEnvelope<T> | null {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineCacheEnvelope<T>;
    if (!parsed || typeof parsed !== 'object' || !('data' in parsed)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function formatCachedTime(isoString?: string | null): string {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
}
