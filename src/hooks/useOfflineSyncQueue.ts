import { useCallback, useEffect, useRef, useState } from 'react';
import { useOnlineStatus } from '../components/OfflineIndicator.tsx';
import {
  OFFLINE_QUEUE_EVENT,
  OFFLINE_SYNC_TRIGGER_EVENT,
  clearFailedOfflineOps,
  flushOfflineQueue,
  readOfflineQueue,
  removeOfflineOp,
  retryFailedOfflineOps,
  type OfflineQueueItem,
} from '../lib/offlineQueue.ts';

export function useOfflineSyncQueue(opts: {
  tenantId: number | null;
  authToken: string | null;
  onFlushed?: (syncedCount: number) => void | Promise<void>;
}) {
  const { tenantId, authToken, onFlushed } = opts;
  const isOnline = useOnlineStatus();
  const [queueItems, setQueueItems] = useState<OfflineQueueItem[]>(() =>
    readOfflineQueue(tenantId),
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const onFlushedRef = useRef(onFlushed);
  onFlushedRef.current = onFlushed;

  const refreshQueue = useCallback(() => {
    setQueueItems(readOfflineQueue(tenantId));
  }, [tenantId]);

  useEffect(() => {
    refreshQueue();
    const handleQueueChange = () => refreshQueue();
    window.addEventListener(OFFLINE_QUEUE_EVENT, handleQueueChange);
    window.addEventListener('storage', handleQueueChange);
    return () => {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, handleQueueChange);
      window.removeEventListener('storage', handleQueueChange);
    };
  }, [refreshQueue]);

  const syncNow = useCallback(async () => {
    if (!tenantId || !authToken) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const currentPending = readOfflineQueue(tenantId).filter((it) => it.status !== 'failed');
    if (currentPending.length === 0) return;

    setIsSyncing(true);
    try {
      const result = await flushOfflineQueue({
        tenantId,
        authToken,
      });
      refreshQueue();
      if (result.syncedCount > 0 && onFlushedRef.current) {
        await onFlushedRef.current(result.syncedCount);
      }
    } finally {
      setIsSyncing(false);
    }
  }, [authToken, refreshQueue, tenantId]);

  // Auto-sync when coming back online or when pending items appear while online
  const pendingCount = queueItems.filter((i) => i.status === 'pending').length;
  useEffect(() => {
    if (!isOnline || !tenantId || !authToken || pendingCount === 0) return;
    void syncNow();
  }, [authToken, isOnline, pendingCount, syncNow, tenantId]);

  useEffect(() => {
    const handleOnline = () => {
      void syncNow();
    };
    const handleManualTrigger = () => {
      if (tenantId) {
        retryFailedOfflineOps(tenantId);
      }
      void syncNow();
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener(OFFLINE_SYNC_TRIGGER_EVENT, handleManualTrigger);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener(OFFLINE_SYNC_TRIGGER_EVENT, handleManualTrigger);
    };
  }, [syncNow, tenantId]);

  const discardFailed = useCallback(() => {
    clearFailedOfflineOps(tenantId);
    refreshQueue();
  }, [refreshQueue, tenantId]);

  const discardItem = useCallback(
    (id: string) => {
      removeOfflineOp(id);
      refreshQueue();
    },
    [refreshQueue],
  );

  return {
    isOnline,
    queueItems,
    pendingCount,
    failedCount: queueItems.filter((i) => i.status === 'failed').length,
    isSyncing,
    syncNow,
    discardFailed,
    discardItem,
  };
}
