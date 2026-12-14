import { ApiClientError, apiRequest, type ApiRequester } from '../services/apiClient.ts';
import type {
  CashMovement,
  InvoiceRecord,
  Order,
  OrderStatus,
  PaymentMethod,
  TableStatus,
} from '../types.ts';

export const OFFLINE_QUEUE_STORAGE_KEY = 'restia:offline-queue:v1';
export const OFFLINE_IDMAP_STORAGE_KEY = 'restia:offline-idmap:v1';
export const OFFLINE_QUEUE_EVENT = 'siberica:offline-queue-changed';
export const OFFLINE_SYNC_TRIGGER_EVENT = 'siberica:sync-offline-now';

export type OfflineQueueItemStatus = 'pending' | 'syncing' | 'failed';

export interface OfflineManualOrderPayload {
  tempOrderId: number;
  idempotencyKey: string;
  tableId: number | null;
  tableCode: string;
  isCounter: boolean;
  items: Array<{
    productId: number;
    quantity: number;
    variantId?: string;
    modifierOptionIds?: string[];
    comboOptionIds?: string[];
    notes?: string;
  }>;
  customerNotes: string;
  autoAccept: boolean;
  promoCode?: string;
  optimisticOrder?: Order;
}

export interface OfflineOrderStatusPayload {
  orderId: number;
  targetStatus: OrderStatus;
  reason?: string;
}

export interface OfflineTableStatusPayload {
  tableId: number;
  tableCode: string;
  status: TableStatus;
}

export interface OfflineTableRequestResolvePayload {
  requestId: number;
  tableCode?: string;
}

export interface OfflineCashMovementPayload {
  clientOpId: string;
  registerId: number | null;
  type: 'income' | 'expense';
  category: string;
  paymentMethod: PaymentMethod;
  amountPesos: number;
  description: string;
  optimisticMovement?: CashMovement;
}

export interface OfflineCashInvoicePayload {
  clientOpId: string;
  registerId: number | null;
  orderId?: number | null;
  orderIds?: number[];
  markOrdersPaid?: boolean;
  tableCode?: string;
  invoiceType: 'Ticket X';
  customerName?: string;
  customerTaxId?: string;
  customerTaxCondition?: string;
  paymentMethod: PaymentMethod;
  payments?: Array<{ method: PaymentMethod; amountPesos: number; reference?: string }>;
  subtotalPesos?: number;
  discountPercent?: number;
  tipPesos?: number;
  notes?: string;
  supervisorPin?: string;
  discountReason?: string;
  optimisticInvoice?: InvoiceRecord;
}

export type OfflineQueueItem =
  | {
      id: string;
      tenantId: number;
      kind: 'manual_order';
      label: string;
      createdAt: string;
      status: OfflineQueueItemStatus;
      attempts: number;
      lastError?: string;
      payload: OfflineManualOrderPayload;
    }
  | {
      id: string;
      tenantId: number;
      kind: 'order_status';
      label: string;
      createdAt: string;
      status: OfflineQueueItemStatus;
      attempts: number;
      lastError?: string;
      payload: OfflineOrderStatusPayload;
    }
  | {
      id: string;
      tenantId: number;
      kind: 'table_status';
      label: string;
      createdAt: string;
      status: OfflineQueueItemStatus;
      attempts: number;
      lastError?: string;
      payload: OfflineTableStatusPayload;
    }
  | {
      id: string;
      tenantId: number;
      kind: 'table_request_resolve';
      label: string;
      createdAt: string;
      status: OfflineQueueItemStatus;
      attempts: number;
      lastError?: string;
      payload: OfflineTableRequestResolvePayload;
    }
  | {
      id: string;
      tenantId: number;
      kind: 'cash_movement';
      label: string;
      createdAt: string;
      status: OfflineQueueItemStatus;
      attempts: number;
      lastError?: string;
      payload: OfflineCashMovementPayload;
    }
  | {
      id: string;
      tenantId: number;
      kind: 'cash_invoice';
      label: string;
      createdAt: string;
      status: OfflineQueueItemStatus;
      attempts: number;
      lastError?: string;
      payload: OfflineCashInvoicePayload;
    };

export type NewOfflineQueueItem =
  | Omit<Extract<OfflineQueueItem, { kind: 'manual_order' }>, 'id' | 'createdAt' | 'status' | 'attempts'>
  | Omit<Extract<OfflineQueueItem, { kind: 'order_status' }>, 'id' | 'createdAt' | 'status' | 'attempts'>
  | Omit<Extract<OfflineQueueItem, { kind: 'table_status' }>, 'id' | 'createdAt' | 'status' | 'attempts'>
  | Omit<Extract<OfflineQueueItem, { kind: 'table_request_resolve' }>, 'id' | 'createdAt' | 'status' | 'attempts'>
  | Omit<Extract<OfflineQueueItem, { kind: 'cash_movement' }>, 'id' | 'createdAt' | 'status' | 'attempts'>
  | Omit<Extract<OfflineQueueItem, { kind: 'cash_invoice' }>, 'id' | 'createdAt' | 'status' | 'attempts'>;

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const memoryFallbackStorage = new Map<string, string>();

function getStorage(custom?: StorageAdapter): StorageAdapter {
  if (custom) return custom;
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    return window.localStorage;
  }
  return {
    getItem: (k) => memoryFallbackStorage.get(k) ?? null,
    setItem: (k, v) => {
      memoryFallbackStorage.set(k, v);
    },
    removeItem: (k) => {
      memoryFallbackStorage.delete(k);
    },
  };
}

function generateClientId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function emitQueueChanged(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_EVENT));
  }
}

export function triggerOfflineSyncNow(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(OFFLINE_SYNC_TRIGGER_EVENT));
  }
}

export function isNetworkOfflineError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (err instanceof ApiClientError) {
    return err.status === 0 || err.status === 502 || err.status === 503 || err.status === 504;
  }
  if (err instanceof TypeError) {
    return true;
  }
  if (err instanceof Error) {
    const msg = err.message.toLowerCase();
    return (
      msg.includes('failed to fetch') ||
      msg.includes('networkerror') ||
      msg.includes('network request failed') ||
      msg.includes('load failed') ||
      msg.includes('err_internet_disconnected') ||
      msg.includes('fetch failed') ||
      msg.includes('econnrefused') ||
      msg.includes('etimedout')
    );
  }
  return false;
}

export function readOfflineQueue(
  tenantId?: number | null,
  storage?: StorageAdapter,
): OfflineQueueItem[] {
  try {
    const raw = getStorage(storage).getItem(OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (item): item is OfflineQueueItem =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.tenantId === 'number' &&
        typeof item.kind === 'string',
    );
    if (typeof tenantId === 'number' && tenantId > 0) {
      return valid.filter((item) => item.tenantId === tenantId);
    }
    return valid;
  } catch {
    return [];
  }
}

function writeOfflineQueue(items: OfflineQueueItem[], storage?: StorageAdapter): void {
  try {
    const store = getStorage(storage);
    if (items.length === 0) {
      store.removeItem(OFFLINE_QUEUE_STORAGE_KEY);
    } else {
      store.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(items));
    }
    emitQueueChanged();
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function readIdMap(tenantId: number, storage?: StorageAdapter): Record<string, number> {
  try {
    const raw = getStorage(storage).getItem(`${OFFLINE_IDMAP_STORAGE_KEY}:${tenantId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function saveIdMap(tenantId: number, map: Record<string, number>, storage?: StorageAdapter): void {
  try {
    getStorage(storage).setItem(`${OFFLINE_IDMAP_STORAGE_KEY}:${tenantId}`, JSON.stringify(map));
  } catch {
    // Ignore
  }
}

export function enqueueOfflineOp(
  item: NewOfflineQueueItem,
  storage?: StorageAdapter,
): OfflineQueueItem {
  const queue = readOfflineQueue(undefined, storage);
  const created: OfflineQueueItem = {
    ...item,
    id: generateClientId('oq'),
    createdAt: new Date().toISOString(),
    status: 'pending',
    attempts: 0,
  } as OfflineQueueItem;
  queue.push(created);
  writeOfflineQueue(queue, storage);
  return created;
}

export function removeOfflineOp(id: string, storage?: StorageAdapter): void {
  const queue = readOfflineQueue(undefined, storage);
  const next = queue.filter((item) => item.id !== id);
  if (next.length !== queue.length) {
    writeOfflineQueue(next, storage);
  }
}

export function retryFailedOfflineOps(tenantId?: number | null, storage?: StorageAdapter): void {
  const queue = readOfflineQueue(undefined, storage);
  let changed = false;
  const next = queue.map((item) => {
    if (
      item.status === 'failed' &&
      (!tenantId || item.tenantId === tenantId)
    ) {
      changed = true;
      return { ...item, status: 'pending' as const, lastError: undefined };
    }
    return item;
  });
  if (changed) {
    writeOfflineQueue(next, storage);
  }
}

export function clearFailedOfflineOps(tenantId?: number | null, storage?: StorageAdapter): void {
  const queue = readOfflineQueue(undefined, storage);
  const next = queue.filter((item) => {
    if (item.status !== 'failed') return true;
    if (tenantId && item.tenantId !== tenantId) return true;
    return false;
  });
  if (next.length !== queue.length) {
    writeOfflineQueue(next, storage);
  }
}

export function resolveMappedOrderId(
  orderId: number,
  idMap: Record<string, number>,
): number {
  if (orderId < 0 && typeof idMap[String(orderId)] === 'number') {
    return idMap[String(orderId)];
  }
  return orderId;
}

export function mergeOfflineQueueIntoOrders(
  baseOrders: Order[],
  tenantId: number,
  storage?: StorageAdapter,
): Order[] {
  const queue = readOfflineQueue(tenantId, storage);
  if (queue.length === 0) return baseOrders;

  const statusOverrides = new Map<number, OrderStatus>();
  const paidOrderIds = new Set<number>();
  const optimisticOrders: Order[] = [];

  for (const item of queue) {
    if (item.kind === 'manual_order' && item.payload.optimisticOrder) {
      optimisticOrders.push(item.payload.optimisticOrder);
    } else if (item.kind === 'order_status') {
      statusOverrides.set(item.payload.orderId, item.payload.targetStatus);
    } else if (item.kind === 'cash_invoice' && item.payload.markOrdersPaid !== false) {
      if (item.payload.orderId) paidOrderIds.add(item.payload.orderId);
      if (Array.isArray(item.payload.orderIds)) {
        for (const oid of item.payload.orderIds) paidOrderIds.add(oid);
      }
    }
  }

  const combined = [...optimisticOrders, ...baseOrders];
  const seenIds = new Set<number>();
  const deduped: Order[] = [];

  for (const ord of combined) {
    if (seenIds.has(ord.id)) continue;
    seenIds.add(ord.id);
    const nextStatus = statusOverrides.get(ord.id) || ord.status;
    const nextPaid = paidOrderIds.has(ord.id) ? 'paid' : ord.paymentStatus;
    deduped.push(
      nextStatus !== ord.status || nextPaid !== ord.paymentStatus
        ? { ...ord, status: nextStatus, paymentStatus: nextPaid }
        : ord,
    );
  }

  return deduped;
}

export interface FlushOfflineQueueResult {
  syncedCount: number;
  failedCount: number;
  remainingCount: number;
  abortedOffline: boolean;
}

const activeFlushesByTenant = new Map<number, Promise<FlushOfflineQueueResult>>();

export async function flushOfflineQueue(opts: {
  tenantId: number;
  authToken: string;
  requester?: ApiRequester;
  storage?: StorageAdapter;
  onSyncedItem?: (item: OfflineQueueItem, response: unknown) => void;
}): Promise<FlushOfflineQueueResult> {
  const existing = activeFlushesByTenant.get(opts.tenantId);
  if (existing) {
    return existing;
  }

  const run = (async (): Promise<FlushOfflineQueueResult> => {
    const requester = opts.requester || apiRequest;
    const storage = opts.storage;
    const idMap = readIdMap(opts.tenantId, storage);

    let syncedCount = 0;
    let failedCount = 0;
    let abortedOffline = false;

    const snapshot = readOfflineQueue(opts.tenantId, storage);
    for (const candidate of snapshot) {
      if (candidate.status === 'failed') {
        continue;
      }

      // Mark syncing in storage
      const fullBefore = readOfflineQueue(undefined, storage);
      writeOfflineQueue(
        fullBefore.map((it) =>
          it.id === candidate.id ? { ...it, status: 'syncing' as const } : it,
        ),
        storage,
      );

      try {
        let response: unknown = null;

        if (candidate.kind === 'manual_order') {
          const p = candidate.payload;
          const res = await requester<{ order?: Order }>('/api/staff/orders/manual', {
            method: 'POST',
            token: opts.authToken,
            tenantId: opts.tenantId,
            body: {
              tenantId: opts.tenantId,
              tableId: p.tableId,
              isCounter: p.isCounter,
              items: p.items,
              customerNotes: p.customerNotes,
              autoAccept: p.autoAccept,
              promoCode: p.promoCode,
              idempotencyKey: p.idempotencyKey,
            },
          });
          response = res;
          if (res?.order?.id && p.tempOrderId < 0) {
            idMap[String(p.tempOrderId)] = res.order.id;
            saveIdMap(opts.tenantId, idMap, storage);
          }
        } else if (candidate.kind === 'order_status') {
          const resolvedOrderId = resolveMappedOrderId(candidate.payload.orderId, idMap);
          if (resolvedOrderId < 0) {
            throw new Error(
              'El pedido original todavía no se sincronizó. Reintentá luego de sincronizar el pedido.',
            );
          }
          response = await requester(`/api/staff/orders/${resolvedOrderId}/status`, {
            method: 'PATCH',
            token: opts.authToken,
            tenantId: opts.tenantId,
            body: {
              tenantId: opts.tenantId,
              status: candidate.payload.targetStatus,
              ...(candidate.payload.reason ? { reason: candidate.payload.reason } : {}),
            },
          });
        } else if (candidate.kind === 'table_status') {
          response = await requester(`/api/staff/tables/${candidate.payload.tableId}/status`, {
            method: 'PATCH',
            token: opts.authToken,
            tenantId: opts.tenantId,
            body: { tenantId: opts.tenantId, status: candidate.payload.status },
          });
        } else if (candidate.kind === 'table_request_resolve') {
          response = await requester(
            `/api/staff/table-requests/${candidate.payload.requestId}/resolve`,
            {
              method: 'PATCH',
              token: opts.authToken,
              tenantId: opts.tenantId,
              body: { tenantId: opts.tenantId },
            },
          );
        } else if (candidate.kind === 'cash_movement') {
          const p = candidate.payload;
          response = await requester('/api/admin/cash/movements', {
            method: 'POST',
            token: opts.authToken,
            tenantId: opts.tenantId,
            body: {
              tenantId: opts.tenantId,
              registerId: p.registerId,
              type: p.type,
              category: p.category,
              paymentMethod: p.paymentMethod,
              amountPesos: p.amountPesos,
              description: p.description,
              clientOpId: p.clientOpId,
            },
          });
        } else if (candidate.kind === 'cash_invoice') {
          const p = candidate.payload;
          const mappedOrderId =
            typeof p.orderId === 'number' ? resolveMappedOrderId(p.orderId, idMap) : p.orderId;
          const mappedOrderIds = Array.isArray(p.orderIds)
            ? p.orderIds.map((oid) => resolveMappedOrderId(oid, idMap))
            : undefined;
          if (
            (typeof mappedOrderId === 'number' && mappedOrderId < 0) ||
            (mappedOrderIds && mappedOrderIds.some((id) => id < 0))
          ) {
            throw new Error(
              'El comprobante referencia un pedido offline que falló al sincronizarse.',
            );
          }
          response = await requester('/api/admin/cash/invoices', {
            method: 'POST',
            token: opts.authToken,
            tenantId: opts.tenantId,
            body: {
              tenantId: opts.tenantId,
              registerId: p.registerId,
              orderId: mappedOrderId ?? null,
              orderIds: mappedOrderIds,
              markOrdersPaid: p.markOrdersPaid,
              tableCode: p.tableCode,
              invoiceType: p.invoiceType,
              customerName: p.customerName,
              customerTaxId: p.customerTaxId,
              customerTaxCondition: p.customerTaxCondition,
              paymentMethod: p.paymentMethod,
              payments: p.payments,
              subtotalPesos: p.subtotalPesos,
              discountPercent: p.discountPercent,
              tipPesos: p.tipPesos,
              notes: p.notes,
              supervisorPin: p.supervisorPin,
              discountReason: p.discountReason,
              clientOpId: p.clientOpId,
            },
          });
        }

        // Remove synced item from storage
        const fullAfter = readOfflineQueue(undefined, storage);
        writeOfflineQueue(
          fullAfter.filter((it) => it.id !== candidate.id),
          storage,
        );
        syncedCount += 1;
        opts.onSyncedItem?.(candidate, response);
      } catch (err) {
        if (isNetworkOfflineError(err)) {
          // Restore to pending and stop FIFO loop until connection returns
          const fullBack = readOfflineQueue(undefined, storage);
          writeOfflineQueue(
            fullBack.map((it) =>
              it.id === candidate.id ? { ...it, status: 'pending' as const } : it,
            ),
            storage,
          );
          abortedOffline = true;
          break;
        }

        const errMsg = err instanceof Error ? err.message : 'Error sincronizando operación.';
        const fullFailed = readOfflineQueue(undefined, storage);
        writeOfflineQueue(
          fullFailed.map((it) =>
            it.id === candidate.id
              ? {
                  ...it,
                  status: 'failed' as const,
                  attempts: it.attempts + 1,
                  lastError: errMsg,
                }
              : it,
          ),
          storage,
        );
        failedCount += 1;
      }
    }

    const remaining = readOfflineQueue(opts.tenantId, storage);
    return {
      syncedCount,
      failedCount,
      remainingCount: remaining.length,
      abortedOffline,
    };
  })();

  activeFlushesByTenant.set(opts.tenantId, run);
  try {
    return await run;
  } finally {
    activeFlushesByTenant.delete(opts.tenantId);
  }
}
