import { registerSW } from 'virtual:pwa-register';

export interface PwaUpdateState {
  needRefresh: boolean;
  offlineReady: boolean;
  updating: boolean;
  dismissed: boolean;
}

let state: PwaUpdateState = {
  needRefresh: false,
  offlineReady: false,
  updating: false,
  dismissed: false,
};

let initialized = false;
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
const listeners = new Set<() => void>();

function emitChange() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // ignore subscriber error
    }
  }
}

export function getPwaUpdateState(): PwaUpdateState {
  return state;
}

export function subscribePwaUpdates(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function initPwaUpdates() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  let checkIntervalId: number | null = null;

  updateSWFn = registerSW({
    immediate: true,
    onNeedRefresh() {
      const online = typeof navigator === 'undefined' || navigator.onLine;
      state = {
        ...state,
        needRefresh: true,
        updating: online,
        dismissed: true,
      };
      emitChange();
      if (online && updateSWFn) {
        void updateSWFn(true).catch(() => {
          state = { ...state, updating: false };
          emitChange();
        });
      }
    },
    onOfflineReady() {
      state = {
        ...state,
        offlineReady: false,
      };
      emitChange();
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;

      const checkForUpdate = () => {
        if (typeof navigator !== 'undefined' && !navigator.onLine) return;
        void registration.update().catch(() => {});
      };

      // Check shortly after startup, then periodically (installed PWAs often stay open all shift)
      window.setTimeout(checkForUpdate, 10_000);
      if (checkIntervalId !== null) {
        window.clearInterval(checkIntervalId);
      }
      checkIntervalId = window.setInterval(checkForUpdate, 5 * 60_000);

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          checkForUpdate();
        }
      });
      window.addEventListener('online', checkForUpdate);
    },
  });
}

export async function applyPwaUpdate() {
  if (!updateSWFn) {
    window.location.reload();
    return;
  }
  state = { ...state, updating: true };
  emitChange();
  try {
    await updateSWFn(true);
  } catch {
    window.location.reload();
  }
}

export function dismissPwaUpdatePrompt() {
  state = { ...state, dismissed: true, offlineReady: false };
  emitChange();
}

export function dismissPwaOfflineReady() {
  state = { ...state, offlineReady: false };
  emitChange();
}
