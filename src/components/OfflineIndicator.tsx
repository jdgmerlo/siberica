import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  OFFLINE_QUEUE_EVENT,
  readOfflineQueue,
  removeOfflineOp,
  retryFailedOfflineOps,
  triggerOfflineSyncNow,
  type OfflineQueueItem,
} from '../lib/offlineQueue.ts';

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  const [queue, setQueue] = useState<OfflineQueueItem[]>(() => readOfflineQueue());
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const refresh = () => setQueue(readOfflineQueue());
    refresh();
    window.addEventListener(OFFLINE_QUEUE_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const pendingCount = queue.filter((q) => q.status === 'pending' || q.status === 'syncing').length;
  const failedCount = queue.filter((q) => q.status === 'failed').length;

  if (isOnline && queue.length === 0) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-lg rounded-2xl border border-amber-300/90 bg-amber-50/95 text-xs text-amber-950 shadow-xl backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-2.5 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {!isOnline ? (
            <WifiOff className="h-4 w-4 shrink-0 text-amber-700" />
          ) : failedCount > 0 ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" />
          ) : (
            <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-blue-700" />
          )}
          <span className="font-semibold leading-snug">
            {!isOnline
              ? `Sin internet — Operación offline activa${
                  pendingCount > 0
                    ? ` · ${pendingCount} ${pendingCount === 1 ? 'operación en cola' : 'operaciones en cola'}`
                    : ' (tomá pedidos y cobrá Ticket X)'
                }.`
              : failedCount > 0
                ? `${failedCount} ${failedCount === 1 ? 'operación requiere revisión' : 'operaciones requieren revisión'} al sincronizar.`
                : `Sincronizando ${pendingCount} ${pendingCount === 1 ? 'operación pendiente' : 'operaciones pendientes'}...`}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isOnline && queue.length > 0 && (
            <button
              type="button"
              onClick={() => {
                retryFailedOfflineOps();
                triggerOfflineSyncNow();
              }}
              className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#061B36] hover:bg-amber-100"
            >
              Sincronizar
            </button>
          )}
          {queue.length > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-label="Ver cola offline"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-amber-300/80 bg-white/80 text-amber-900 hover:bg-white"
            >
              {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
      </div>

      {expanded && queue.length > 0 && (
        <div className="max-h-56 space-y-1.5 overflow-y-auto border-t border-amber-200/90 px-4 py-2.5">
          {queue.map((item) => (
            <div
              key={item.id}
              className="flex items-start justify-between gap-2 rounded-xl border border-amber-200/80 bg-white px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate font-semibold text-[#061B36]">{item.label}</p>
                <p className="text-[11px] text-slate-500">
                  {item.status === 'failed'
                    ? `Error: ${item.lastError || 'No se pudo sincronizar'}`
                    : item.status === 'syncing'
                      ? 'Enviando al servidor...'
                      : 'En espera de conexión'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => removeOfflineOp(item.id)}
                title="Descartar operación de la cola"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
