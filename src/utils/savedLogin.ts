export interface SavedLoginAccount {
  email: string;
  contextLabel: string;
  updatedAt: number;
}

const STAFF_STORAGE_KEY = 'restia_saved_staff_accounts_v1';
const OWNER_STORAGE_KEY = 'restia_saved_owner_account_v1';

function getSafeStorage(storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem'
> | null {
  if (storage) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadSavedStaffAccounts(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): SavedLoginAccount[] {
  const store = getSafeStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(STAFF_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<{
      email?: string;
      p?: unknown;
      password?: unknown;
      contextLabel?: string;
      updatedAt?: number;
    }>;
    if (!Array.isArray(parsed)) return [];
    let hadLegacySecret = false;
    const sanitized = parsed
      .filter((item) => typeof item?.email === 'string' && item.email.trim().includes('@'))
      .map((item) => {
        if (item.p !== undefined || item.password !== undefined) {
          hadLegacySecret = true;
        }
        return {
          email: String(item.email).trim().toLowerCase(),
          contextLabel: String(item.contextLabel || 'Staff').slice(0, 80),
          updatedAt: Number(item.updatedAt || 0),
        };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 6);

    // Purge any legacy persisted secret fields immediately from device storage
    if (hadLegacySecret) {
      store.setItem(STAFF_STORAGE_KEY, JSON.stringify(sanitized));
    }
    return sanitized;
  } catch {
    return [];
  }
}

export function saveStaffAccount(
  email: string,
  contextLabel: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): SavedLoginAccount[] {
  const store = getSafeStorage(storage);
  if (!store) return [];
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) return loadSavedStaffAccounts(store);
  const prev = loadSavedStaffAccounts(store).filter((a) => a.email !== cleanEmail);
  const next: SavedLoginAccount[] = [
    {
      email: cleanEmail,
      contextLabel: String(contextLabel || 'Staff').slice(0, 80),
      updatedAt: Date.now(),
    },
    ...prev,
  ].slice(0, 6);
  try {
    store.setItem(STAFF_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota or storage restriction errors
  }
  return next;
}

export function removeSavedStaffAccount(
  email: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): SavedLoginAccount[] {
  const store = getSafeStorage(storage);
  if (!store) return [];
  const cleanEmail = email.trim().toLowerCase();
  const next = loadSavedStaffAccounts(store).filter((a) => a.email !== cleanEmail);
  try {
    if (next.length === 0) {
      store.removeItem(STAFF_STORAGE_KEY);
    } else {
      store.setItem(STAFF_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage error
  }
  return next;
}

export function loadSavedOwnerAccount(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): { email: string } | null {
  const store = getSafeStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(OWNER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { email?: string; p?: unknown; password?: unknown };
    if (!parsed?.email || typeof parsed.email !== 'string') return null;
    const cleanEmail = parsed.email.trim().toLowerCase();
    if (!cleanEmail.includes('@')) return null;
    if (parsed.p !== undefined || parsed.password !== undefined) {
      store.setItem(OWNER_STORAGE_KEY, JSON.stringify({ email: cleanEmail, updatedAt: Date.now() }));
    }
    return { email: cleanEmail };
  } catch {
    return null;
  }
}

export function saveOwnerAccount(
  email: string,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): void {
  const store = getSafeStorage(storage);
  if (!store) return;
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) return;
  try {
    store.setItem(OWNER_STORAGE_KEY, JSON.stringify({ email: cleanEmail, updatedAt: Date.now() }));
  } catch {
    // Ignore storage error
  }
}

export function clearSavedOwnerAccount(
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): void {
  const store = getSafeStorage(storage);
  if (!store) return;
  try {
    store.removeItem(OWNER_STORAGE_KEY);
  } catch {
    // Ignore storage error
  }
}
