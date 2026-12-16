import {
  AlertTriangle,
  ArrowRightLeft,
  BellRing,
  Check,
  CheckCircle2,
  Edit3,
  ExternalLink,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  Plus,
  PlusCircle,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Star,
  Tag,
  Truck,
  Unlink,
  Usb,
  Utensils,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useOfflineSyncQueue } from '../hooks/useOfflineSyncQueue.ts';
import { useWebSocketRoom } from '../hooks/useWebSocketRoom.ts';
import { SibericaLogoMark } from './SibericaLogo.tsx';
import {
  formatCachedTime,
  readOfflineCache,
  saveOfflineCache,
  workspaceCacheKey,
} from '../lib/offlineCache.ts';
import {
  enqueueOfflineOp,
  isNetworkOfflineError,
  mergeOfflineQueueIntoOrders,
} from '../lib/offlineQueue.ts';
import {
  DEFAULT_PRINTER_CONFIG,
  ORDER_CHANNEL_LABELS,
  ORDER_STATUS_META,
  ROLE_LABELS,
  formatARS,
  type AuthUserSummary,
  type Category,
  type DiningRoom,
  type GuestFeedbackRecord,
  type MembershipSummary,
  type Order,
  type OrderItem,
  type OrderStatus,
  type Product,
  type PromotionRecord,
  type QrPaymentIntentRecord,
  type RestaurantTable,
  type TableRequestRecord,
  type TableStatus,
  type Tenant,
  type TenantEntitlements,
} from '../types.ts';
import {
  buildKitchenTicketEscPos,
  buildKitchenTicketText,
  isWebSerialSupported,
  sendEscPosOverWebSerial,
} from '../utils/escpos.ts';
import { ChangePasswordModal } from './ChangePasswordModal.tsx';
import { DemoSandboxBanner } from './DemoSandboxBanner.tsx';
import { InlineErrorAlert, useErrorReporter } from './ErrorReporterProvider.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { RestaurantLoginGate } from './RestaurantLoginGate.tsx';
import { QuickPinSwitchButton, SupervisorPinOverrideModal } from './StaffPinControls.tsx';
import { SystemVersionBanner } from './SystemVersionBanner.tsx';
import { getActiveAutoPromotions, previewPromotionDiscount } from '../utils/promotionsClient.ts';
import { TABLE_STATUS_BADGE, type DraftOrderLine } from './waiter/waiterTypes.ts';
import { WaiterEditOrderModal } from './waiter/WaiterEditOrderModal.tsx';
import { WaiterManualOrderModal } from './waiter/WaiterManualOrderModal.tsx';
import { WaiterTableModals } from './waiter/WaiterTableModals.tsx';

interface WaiterKitchenAppProps {
  initialTenantId: number | null;
  authToken: string | null;
  authUser: AuthUserSummary | null;
  memberships: MembershipSummary[];
  authError: string | null;
  onLogin: (email: string, password: string) => Promise<void>;
  onLogout: () => void;
  onSwitchSession?: (
    token: string,
    user: AuthUserSummary,
    memberships: MembershipSummary[],
  ) => void;
}

export function WaiterKitchenApp({
  initialTenantId,
  authToken,
  authUser,
  memberships,
  authError,
  onLogin,
  onLogout,
  onSwitchSession,
}: WaiterKitchenAppProps) {
  const waiterMemberships = useMemo(
    () => memberships.filter((m) => ['waiter', 'restaurant_admin'].includes(m.role)),
    [memberships],
  );

  const [selectedTenantId, setSelectedTenantId] = useState<number | null>(initialTenantId);
  const activeMembership = useMemo(
    () =>
      waiterMemberships.find((m) => m.tenantId === selectedTenantId) ||
      waiterMemberships[0] ||
      null,
    [waiterMemberships, selectedTenantId],
  );

  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [entitlements, setEntitlements] = useState<TenantEntitlements | null>(null);
  const [diningRooms, setDiningRooms] = useState<DiningRoom[]>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [promotions, setPromotions] = useState<PromotionRecord[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [openQrSessionIds, setOpenQrSessionIds] = useState<Set<string> | null>(null);
  const [tableRequests, setTableRequests] = useState<TableRequestRecord[]>([]);
  const [guestFeedbacks, setGuestFeedbacks] = useState<GuestFeedbackRecord[]>([]);
  const [qrPaymentIntents, setQrPaymentIntents] = useState<QrPaymentIntentRecord[]>([]);
  const [busyPaymentIntentId, setBusyPaymentIntentId] = useState<number | null>(null);
  const [busyFeedbackId, setBusyFeedbackId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<number | null>(null);
  const { setReporterContext } = useErrorReporter();
  const [confirmResetTableId, setConfirmResetTableId] = useState<number | null>(null);
  const [resettingTableId, setResettingTableId] = useState<number | null>(null);
  const [offlineTicketModal, setOfflineTicketModal] = useState<{
    title: string;
    text: string;
    escposBytes: Uint8Array;
  } | null>(null);

  const [waiterTab, setWaiterTab] = useState<'orders' | 'tables' | 'alerts'>(() => {
    if (typeof window !== 'undefined') {
      const t = new URLSearchParams(window.location.search).get('tab');
      if (t === 'orders' || t === 'tables' || t === 'alerts') return t;
      if (t === 'waitlist') return 'alerts';
    }
    return 'orders';
  });
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | OrderStatus>('all');
  const [tableStatusFilter, setTableStatusFilter] = useState<'all' | TableStatus>('all');
  const [tableRoomFilter, setTableRoomFilter] = useState<number | 'all'>('all');
  const [alertsExpanded, setAlertsExpanded] = useState(true);

  const [changePwdOpen, setChangePwdOpen] = useState(false);

  // Manual Order Modal State
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualTarget, setManualTarget] = useState<'counter' | number>('counter');
  const [manualCategoryFilter, setManualCategoryFilter] = useState<number | 'all'>('all');
  const [manualSearch, setManualSearch] = useState('');
  const [manualPromoCode, setManualPromoCode] = useState('');
  const [manualLines, setManualLines] = useState<DraftOrderLine[]>([]);
  const [manualNotes, setManualNotes] = useState('');
  const [manualAutoAccept, setManualAutoAccept] = useState(true);
  const [manualSubmitting, setManualSubmitting] = useState(false);
  const [configuringProduct, setConfiguringProduct] = useState<Product | null>(null);
  const [configVariantId, setConfigVariantId] = useState<string | undefined>(undefined);
  const [configModIds, setConfigModIds] = useState<string[]>([]);
  const [configComboByGroup, setConfigComboByGroup] = useState<Record<string, string[]>>({});
  const [configItemNotes, setConfigItemNotes] = useState('');
  const [configItemQty, setConfigItemQty] = useState(1);

  // Antifraud Supervisor PIN Override Modal State
  const [supervisorOverride, setSupervisorOverride] = useState<{
    title: string;
    description: string;
    pending:
      | { kind: 'transition'; orderId: number; status: OrderStatus }
      | {
          kind: 'edit';
          orderId: number;
          customerNotes: string;
          items: Array<{
            productId: number;
            quantity: number;
            variantId?: string;
            modifierOptionIds: string[];
            comboOptionIds?: string[];
            notes: string;
          }>;
        };
  } | null>(null);
  const [supervisorOverrideBusy, setSupervisorOverrideBusy] = useState(false);
  const [supervisorOverrideError, setSupervisorOverrideError] = useState<string | null>(null);

  // Edit Active Order Items Modal
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [editLines, setEditLines] = useState<DraftOrderLine[]>([]);
  const [editCustomerNotes, setEditCustomerNotes] = useState('');
  const [editProductToAddId, setEditProductToAddId] = useState<number | ''>('');
  const [editSubmitting, setEditSubmitting] = useState(false);

  // Move / Merge Table Modals
  const [moveSourceTable, setMoveSourceTable] = useState<RestaurantTable | null>(null);
  const [moveTargetTableId, setMoveTargetTableId] = useState<number | ''>('');
  const [movingTable, setMovingTable] = useState(false);

  const [mergePrimaryTable, setMergePrimaryTable] = useState<RestaurantTable | null>(null);
  const [mergeSecondaryIds, setMergeSecondaryIds] = useState<number[]>([]);
  const [mergingTables, setMergingTables] = useState(false);

  useEffect(() => {
    setReporterContext({
      sourceApp: 'waiter',
      tenantId: activeMembership?.tenantId || null,
      tenantName: tenant?.name || activeMembership?.tenantName || null,
      authToken,
      qrSessionId: null,
    });
  }, [activeMembership, tenant?.name, authToken, setReporterContext]);

  useEffect(() => {
    if (typeof window === 'undefined' || !authToken || !activeMembership) return;
    const url = new URL(window.location.href);
    const nextTid = String(activeMembership.tenantId);
    if (url.searchParams.get('tenantId') !== nextTid || url.searchParams.get('tab') !== waiterTab) {
      url.searchParams.set('tenantId', nextTid);
      url.searchParams.set('tab', waiterTab);
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, [authToken, activeMembership, waiterTab]);

  const fetchWorkspace = useCallback(
    async (silent = false) => {
      if (!authToken || !activeMembership) return;
      if (!silent) {
        setLoading(true);
        setErrorMsg(null);
      }
      try {
        const res = await fetch(`/api/staff/workspace?tenantId=${activeMembership.tenantId}`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (res.status === 401) {
          onLogout();
          return;
        }
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'No se pudo cargar la operación.');
        }
        setTenant(data.tenant);
        if (data.entitlements) {
          setEntitlements(data.entitlements as TenantEntitlements);
        }
        setDiningRooms(data.diningRooms || []);
        setTables(data.tables || []);
        setCategories(data.categories || []);
        setProducts(data.products || []);
        setPromotions(data.promotions || []);
        setOrders(data.orders || []);
        if (Array.isArray(data.openQrSessionIds)) {
          setOpenQrSessionIds(new Set<string>(data.openQrSessionIds));
        }
        setTableRequests(data.tableRequests || []);
        setGuestFeedbacks(data.guestFeedbacks || []);
        setQrPaymentIntents(data.qrPaymentIntents || []);
        if (data.entitlements?.plan?.featuresJson?.offlineMenuCache !== false) {
          saveOfflineCache(workspaceCacheKey(activeMembership.tenantId), {
            tenant: data.tenant,
            entitlements: data.entitlements || null,
            diningRooms: data.diningRooms || [],
            tables: data.tables || [],
            categories: data.categories || [],
            products: data.products || [],
            promotions: data.promotions || [],
            orders: data.orders || [],
            openQrSessionIds: data.openQrSessionIds || [],
            tableRequests: data.tableRequests || [],
            guestFeedbacks: data.guestFeedbacks || [],
            qrPaymentIntents: data.qrPaymentIntents || [],
          });
        }
      } catch (err) {
        const isNetworkIssue =
          (typeof navigator !== 'undefined' && !navigator.onLine) || err instanceof TypeError;
        if (isNetworkIssue && (!silent || tables.length === 0)) {
          const cached = readOfflineCache<{
            tenant?: Tenant | null;
            entitlements?: TenantEntitlements | null;
            diningRooms?: DiningRoom[];
            tables?: RestaurantTable[];
            categories?: Category[];
            products?: Product[];
            promotions?: PromotionRecord[];
            orders?: Order[];
            openQrSessionIds?: string[];
            tableRequests?: TableRequestRecord[];
            guestFeedbacks?: GuestFeedbackRecord[];
            qrPaymentIntents?: QrPaymentIntentRecord[];
          }>(workspaceCacheKey(activeMembership.tenantId));
          if (cached?.data && cached.data.entitlements?.plan?.featuresJson?.offlineMenuCache !== false) {
            if (cached.data.tenant) setTenant(cached.data.tenant);
            if (cached.data.entitlements) setEntitlements(cached.data.entitlements);
            setDiningRooms(cached.data.diningRooms || []);
            setTables(cached.data.tables || []);
            setCategories(cached.data.categories || []);
            setProducts(cached.data.products || []);
            setPromotions(cached.data.promotions || []);
            setOrders(cached.data.orders || []);
            if (Array.isArray(cached.data.openQrSessionIds)) {
              setOpenQrSessionIds(new Set<string>(cached.data.openQrSessionIds));
            }
            setTableRequests(cached.data.tableRequests || []);
            setGuestFeedbacks(cached.data.guestFeedbacks || []);
            setQrPaymentIntents(cached.data.qrPaymentIntents || []);
            setNoticeMsg(
              `Sin internet (copia ${formatCachedTime(cached.savedAt)}): podés seguir cargando pedidos manuales, cambiando estados y marcando mesas en cola offline.`,
            );
            return;
          }
        }
        if (!silent) {
          setErrorMsg(err instanceof Error ? err.message : 'Error cargando salón.');
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [authToken, activeMembership, tables.length, onLogout],
  );

  useEffect(() => {
    void fetchWorkspace(false);
  }, [fetchWorkspace]);

  useEffect(() => {
    if (!authToken || !activeMembership) return;
    const intervalId = window.setInterval(() => {
      void fetchWorkspace(true);
    }, 5_000);
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void fetchWorkspace(true);
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [authToken, activeMembership, fetchWorkspace]);

  const { queueItems: offlineQueueItems } = useOfflineSyncQueue({
    tenantId: activeMembership?.tenantId || null,
    authToken,
    onFlushed: async (syncedCount) => {
      setNoticeMsg(
        `Conexión restablecida: se sincronizaron ${syncedCount} ${
          syncedCount === 1 ? 'operación pendiente' : 'operaciones pendientes'
        } del salón.`,
      );
      await fetchWorkspace(true);
    },
  });

  const persistWorkspaceSnapshot = useCallback(
    (patch: {
      orders?: Order[];
      tables?: RestaurantTable[];
      tableRequests?: TableRequestRecord[];
      openQrSessionIds?: Set<string> | null;
    }) => {
      if (!activeMembership) return;
      const key = workspaceCacheKey(activeMembership.tenantId);
      const cached = readOfflineCache<Record<string, unknown>>(key);
      if (!cached?.data) return;
      saveOfflineCache(key, {
        ...cached.data,
        ...(patch.orders ? { orders: patch.orders } : {}),
        ...(patch.tables ? { tables: patch.tables } : {}),
        ...(patch.tableRequests ? { tableRequests: patch.tableRequests } : {}),
        ...(patch.openQrSessionIds ? { openQrSessionIds: Array.from(patch.openQrSessionIds) } : {}),
      });
    },
    [activeMembership],
  );

  useWebSocketRoom({
    mode: 'staff',
    authToken,
    tenantId: activeMembership?.tenantId || null,
    scope: 'tenant',
    onEvent: (event, payload) => {
      if (event === 'ws:ready') {
        if ((payload as { reconnected?: boolean } | null)?.reconnected) {
          void fetchWorkspace(true);
        }
        return;
      }
      if (event === 'table:moved') {
        void fetchWorkspace(true);
        return;
      }
      if (event === 'saas:version_updated' && payload) {
        const info = payload as {
          systemVersion?: string;
          systemVersionNotes?: string;
          systemVersionUpdatedAt?: string;
        };
        setEntitlements((prev) =>
          prev
            ? {
                ...prev,
                systemVersion: info.systemVersion || prev.systemVersion,
                systemVersionNotes:
                  info.systemVersionNotes !== undefined
                    ? info.systemVersionNotes
                    : prev.systemVersionNotes,
                systemVersionUpdatedAt:
                  info.systemVersionUpdatedAt || prev.systemVersionUpdatedAt,
              }
            : prev,
        );
        return;
      }
      if (event === 'tenant:version_updated' && payload) {
        const info = payload as { appVersion?: string; systemVersion?: string };
        if (info.appVersion) {
          setTenant((prev) => (prev ? { ...prev, appVersion: info.appVersion } : prev));
          setEntitlements((prev) =>
            prev
              ? {
                  ...prev,
                  appVersion: info.appVersion,
                  systemVersion: info.systemVersion || prev.systemVersion,
                }
              : prev,
          );
        }
        return;
      }
      if (event === 'order:created' || event === 'order:status_changed') {
        const ord = payload as Order;
        setOrders((prev) => {
          const exists = prev.some((o) => o.id === ord.id);
          return exists ? prev.map((o) => (o.id === ord.id ? ord : o)) : [ord, ...prev];
        });
        if (event === 'order:created') {
          setOpenQrSessionIds((prev) => {
            const next = new Set(prev || []);
            next.add(ord.qrSessionId);
            return next;
          });
        }
      }
      if (event === 'table:status_changed' || event === 'table:reset') {
        const tbl = payload as RestaurantTable;
        setTables((prev) => {
          const exists = prev.some((t) => t.id === tbl.id);
          return exists ? prev.map((t) => (t.id === tbl.id ? tbl : t)) : [...prev, tbl];
        });
        if (event === 'table:reset') {
          setTableRequests((prev) => prev.filter((r) => r.tableId !== tbl.id));
          void fetchWorkspace(true);
        }
      }
      if (event === 'table_request:created') {
        const reqRow = payload as TableRequestRecord;
        setTableRequests((prev) => {
          if (prev.some((r) => r.id === reqRow.id)) return prev;
          return [reqRow, ...prev];
        });
      }
      if (event === 'table_request:resolved') {
        const resolved = payload as TableRequestRecord;
        setTableRequests((prev) => prev.filter((r) => r.id !== resolved.id));
      }
      if (event === 'feedback:negative_alert' || event === 'feedback:updated') {
        const fb = payload as GuestFeedbackRecord;
        setGuestFeedbacks((prev) => {
          const exists = prev.some((f) => f.id === fb.id);
          return exists ? prev.map((f) => (f.id === fb.id ? fb : f)) : [fb, ...prev];
        });
      }
      if (
        event === 'qr_payment:created' ||
        event === 'qr_payment:updated' ||
        event === 'qr_payment:approved'
      ) {
        const intent = payload as QrPaymentIntentRecord;
        setQrPaymentIntents((prev) => {
          const exists = prev.some((p) => p.id === intent.id);
          return exists ? prev.map((p) => (p.id === intent.id ? intent : p)) : [intent, ...prev];
        });
        if (event === 'qr_payment:approved') {
          setNoticeMsg(
            `Pago QR aprobado para Mesa ${intent.tableCode} (${formatARS(intent.totalCents)}).`,
          );
          void fetchWorkspace(true);
        }
      }
      if (
        event === 'menu:updated' ||
        event === 'reservation:updated' ||
        event === 'tenant:updated' ||
        event === 'tenant:subscription_updated' ||
        event === 'tenant:printer_updated'
      ) {
        void fetchWorkspace(true);
      }
      if (event === 'antifraud:alert' && payload) {
        const alertInfo = payload as {
          type?: string;
          orderId?: number;
          invoiceNumber?: string;
          actorEmail?: string;
          usedSupervisorPin?: boolean;
          reason?: string;
        };
        const label =
          alertInfo.type === 'order_cancelled'
            ? `Anulación pedido #${alertInfo.orderId || ''}`
            : alertInfo.type === 'order_edited'
              ? `Edición sensible pedido #${alertInfo.orderId || ''}`
              : alertInfo.type === 'credit_note_issued'
                ? `Nota de Crédito ${alertInfo.invoiceNumber || ''}`
                : 'Descuento con autorización';
        setNoticeMsg(
          `Control antifraude · ${label} (${alertInfo.actorEmail || 'Equipo'})${alertInfo.usedSupervisorPin ? ' · Con PIN supervisor' : ''}`,
        );
      }
    },
  });

  const salonTables = useMemo(
    () => tables.filter((t) => t.code.toUpperCase() !== 'MOSTRADOR'),
    [tables],
  );

  // Match orders belonging to the table's current sitting
  const tableSessionStartMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const t of tables) {
      map.set(t.id, new Date(t.sessionStartedAt || 0).getTime());
    }
    return map;
  }, [tables]);

  const mergedOrders = useMemo(
    () =>
      activeMembership
        ? mergeOfflineQueueIntoOrders(orders, activeMembership.tenantId)
        : orders,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orders, activeMembership, offlineQueueItems],
  );

  const currentSittingOrders = useMemo(
    () =>
      mergedOrders.filter((ord) => {
        if (ord.id < 0 || ord.qrSessionId.startsWith('offline-sess-')) {
          return true;
        }
        if (openQrSessionIds) {
          return openQrSessionIds.has(ord.qrSessionId);
        }
        const startedAt = tableSessionStartMap.get(ord.tableId) ?? 0;
        const orderCreated = new Date(ord.createdAt).getTime();
        return orderCreated >= startedAt;
      }),
    [mergedOrders, openQrSessionIds, tableSessionStartMap],
  );

  const activeOrdersOnScreen = useMemo(() => {
    const seen = new Set<number>();
    const combined: Order[] = [];
    for (const o of currentSittingOrders) {
      if (['Received', 'Accepted', 'InPreparation', 'Ready'].includes(o.status) && !seen.has(o.id)) {
        seen.add(o.id);
        combined.push(o);
      }
    }
    for (const o of mergedOrders) {
      const ch = o.orderChannel || 'dine_in';
      if (
        ['pickup', 'delivery', 'counter'].includes(ch) &&
        ['Received', 'Accepted', 'InPreparation', 'Ready'].includes(o.status) &&
        !seen.has(o.id)
      ) {
        seen.add(o.id);
        combined.push(o);
      }
    }
    return combined;
  }, [currentSittingOrders, mergedOrders]);

  const availableManualProducts = useMemo(() => {
    const q = manualSearch.toLowerCase().trim();
    return products.filter((p) => {
      if (!p.isAvailable) return false;
      if (manualCategoryFilter !== 'all' && p.categoryId !== manualCategoryFilter) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q);
    });
  }, [products, manualCategoryFilter, manualSearch]);

  const addSimpleManualProduct = useCallback((product: Product) => {
    const hasOptions =
      product.variantsJson.length > 0 ||
      product.modifierGroupsJson.length > 0 ||
      (product.isCombo && (product.comboGroupsJson?.length ?? 0) > 0);
    if (hasOptions) {
      setConfiguringProduct(product);
      setConfigVariantId(product.variantsJson[0]?.id);
      const defaults: string[] = [];
      for (const grp of product.modifierGroupsJson) {
        if (grp.required && grp.options[0]) defaults.push(grp.options[0].id);
      }
      setConfigModIds(defaults);
      const comboDefaults: Record<string, string[]> = {};
      for (const grp of product.comboGroupsJson || []) {
        comboDefaults[grp.id] = grp.required && grp.options[0] ? [grp.options[0].id] : [];
      }
      setConfigComboByGroup(comboDefaults);
      setConfigItemNotes('');
      setConfigItemQty(1);
      return;
    }

    const key = `${product.id}::::`;
    setManualLines((prev) => {
      const existing = prev.find((l) => l.key === key);
      if (existing) {
        return prev.map((l) => (l.key === key ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [
        ...prev,
        {
          key,
          productId: product.id,
          productName: product.name,
          quantity: 1,
          unitPriceCents: product.priceCents,
          modifierOptionIds: [],
          modifiersSummary: [],
          comboOptionIds: [],
          comboSummary: [],
          notes: '',
        },
      ];
    });
  }, []);

  const manualSubtotalCents = manualLines.reduce(
    (acc, l) => acc + l.unitPriceCents * l.quantity,
    0,
  );
  const activeAutoDineInPromos = useMemo(
    () => getActiveAutoPromotions(promotions, 'dine_in'),
    [promotions],
  );
  const manualPromoPreview = useMemo(
    () =>
      previewPromotionDiscount({
        promotions,
        channel: 'dine_in',
        subtotalCents: manualSubtotalCents,
        items: manualLines.map((l) => ({
          unitPriceCents: l.unitPriceCents,
          quantity: l.quantity,
        })),
        promoCode: manualPromoCode,
      }),
    [promotions, manualSubtotalCents, manualLines, manualPromoCode],
  );
  const manualTotalCents = Math.max(0, manualSubtotalCents - manualPromoPreview.discountCents);

  if (!authToken || !authUser) {
    return (
      <RestaurantLoginGate
        title="App Mozos & Salón"
        subtitle="Ingresá con el correo y contraseña de tu restaurante para gestionar mesas, llamados y pedidos del salón."
        onLogin={onLogin}
        onDemoEntered={(demo) => {
          onSwitchSession?.(demo.token, demo.user, demo.memberships);
          setSelectedTenantId(demo.tenantId);
        }}
        errorMessage={authError}
      />
    );
  }

  if (!activeMembership) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs">
          <Utensils className="mx-auto h-9 w-9 text-slate-400" />
          <h1 className="mt-3 text-lg font-extrabold text-slate-900">Sin acceso a App Mozos</h1>
          <p className="mt-2 text-sm text-slate-600">
            Tu cuenta <strong className="font-mono text-xs">{authUser.email}</strong> no tiene rol
            de Salón/Mozo o Administrador.
          </p>
          <div className="mt-5 flex gap-2">
            <a
              href="/kitchen"
              className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Ir a Cocina
            </a>
            <button
              type="button"
              onClick={onLogout}
              className="flex-1 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
            >
              Cambiar usuario
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (
    entitlements &&
    (entitlements.isSubscriptionBlocked || !entitlements.plan.featuresJson.waiterApp)
  ) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="mt-3 text-lg font-extrabold text-slate-900">
            {entitlements.isSubscriptionBlocked
              ? 'Suscripción pendiente'
              : 'App Mozos disponible desde Plan Pro'}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            {entitlements.isSubscriptionBlocked
              ? entitlements.blockReason ||
                'Tu suscripción no está activa. Regularizala desde el Panel Admin.'
              : `La App Mozos & Salón (/waiter) está habilitada desde Plan Pro. Tu plan actual (${entitlements.plan.name}) opera desde Carta QR y el módulo Pedidos QR en Administración.`}
          </p>
          <div className="mt-5 flex gap-2">
            <a
              href={`/admin?tenantId=${activeMembership.tenantId}`}
              className="flex-1 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"
            >
              Ir a Panel Admin
            </a>
            <button
              type="button"
              onClick={onLogout}
              className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Salir
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleTransitionOrder = async (
    orderId: number,
    status: OrderStatus,
    override?: { supervisorPin: string; reason: string },
  ) => {
    setBusyOrderId(orderId);
    setErrorMsg(null);
    const enqueueOfflineTransition = () => {
      enqueueOfflineOp({
        tenantId: activeMembership.tenantId,
        kind: 'order_status',
        label: `Pedido #${orderId} → ${ORDER_STATUS_META[status]?.label || status}`,
        payload: {
          orderId,
          targetStatus: status,
          reason: override?.reason,
        },
      });
      setOrders((prev) => {
        const next = prev.map((o) =>
          o.id === orderId ? { ...o, status, updatedAt: new Date().toISOString() } : o,
        );
        persistWorkspaceSnapshot({ orders: next });
        return next;
      });
      setNoticeMsg(
        `Sin internet: pedido #${orderId} pasado a "${ORDER_STATUS_META[status]?.label || status}" en cola local.`,
      );
    };

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (status === 'Cancelled') {
          throw new Error('Anular un pedido requiere conexión para auditoría y validación de PIN.');
        }
        enqueueOfflineTransition();
        return;
      }

      const res = await fetch(`/api/staff/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          tenantId: activeMembership.tenantId,
          status,
          supervisorPin: override?.supervisorPin,
          reason: override?.reason,
        }),
      });
      const data = await res.json();
      if (res.status === 403 && data?.code === 'SUPERVISOR_PIN_REQUIRED') {
        setSupervisorOverrideError(override ? data.error || 'PIN o motivo inválido.' : null);
        setSupervisorOverride({
          title: 'Autorización para Anular Pedido',
          description:
            data.error ||
            `El pedido #${orderId} requiere PIN de Supervisor y motivo para su anulación.`,
          pending: { kind: 'transition', orderId, status },
        });
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo actualizar el pedido.');
      }
      setSupervisorOverride(null);
      setSupervisorOverrideError(null);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? data.order : o)));
      if (status === 'Cancelled') {
        setNoticeMsg(`Pedido #${orderId} anulado y registrado en auditoría antifraude.`);
      }
    } catch (err) {
      if (status !== 'Cancelled' && isNetworkOfflineError(err)) {
        enqueueOfflineTransition();
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando pedido.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleTableStatus = async (tableId: number, status: TableStatus) => {
    setErrorMsg(null);
    const tbl = tables.find((t) => t.id === tableId);
    const enqueueOfflineTableStatus = () => {
      enqueueOfflineOp({
        tenantId: activeMembership.tenantId,
        kind: 'table_status',
        label: `Mesa ${tbl?.code || tableId} → ${TABLE_STATUS_BADGE[status]?.label || status}`,
        payload: {
          tableId,
          tableCode: tbl?.code || String(tableId),
          status,
        },
      });
      setTables((prev) => {
        const next = prev.map((t) => (t.id === tableId ? { ...t, status } : t));
        persistWorkspaceSnapshot({ tables: next });
        return next;
      });
      setNoticeMsg(
        `Sin internet: Mesa ${tbl?.code || tableId} actualizada a "${TABLE_STATUS_BADGE[status]?.label || status}" en cola local.`,
      );
    };

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        enqueueOfflineTableStatus();
        return;
      }

      const res = await fetch(`/api/staff/tables/${tableId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ tenantId: activeMembership.tenantId, status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error actualizando mesa.');
      setTables((prev) => prev.map((t) => (t.id === tableId ? data.table : t)));
    } catch (err) {
      if (isNetworkOfflineError(err)) {
        enqueueOfflineTableStatus();
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando mesa.');
    }
  };

  const handleResetTable = async (table: RestaurantTable) => {
    setResettingTableId(table.id);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await fetch(`/api/staff/tables/${table.id}/reset`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ tenantId: activeMembership.tenantId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo resetear la mesa.');
      setTables((prev) => prev.map((t) => (t.id === table.id ? data.table : t)));
      setTableRequests((prev) => prev.filter((r) => r.tableId !== table.id));
      setConfirmResetTableId(null);
      setNoticeMsg(
        `Mesa ${table.code} reseteada para nuevos clientes. El historial anterior quedó guardado en administración.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error reseteando mesa.');
    } finally {
      setResettingTableId(null);
    }
  };

  const handleConfirmQrPayment = async (intentId: number) => {
    setBusyPaymentIntentId(intentId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/staff/qr-payments/${intentId}/confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ tenantId: activeMembership.tenantId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo confirmar el cobro QR.');
      setNoticeMsg(
        `Cobro QR #${intentId} confirmado (${formatARS(data.intent.totalCents)}).`,
      );
      void fetchWorkspace(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error confirmando cobro QR.');
    } finally {
      setBusyPaymentIntentId(null);
    }
  };

  const handleResolveFeedback = async (feedbackId: number) => {
    setBusyFeedbackId(feedbackId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/staff/feedback/${feedbackId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ tenantId: activeMembership.tenantId, status: 'resolved' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo marcar como atendido.');
      setGuestFeedbacks((prev) =>
        prev.map((f) => (f.id === feedbackId ? data.feedback : f)),
      );
      setNoticeMsg('Alerta de experiencia en mesa marcada como atendida.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando alerta de feedback.');
    } finally {
      setBusyFeedbackId(null);
    }
  };

  const handleResolveRequest = async (requestId: number) => {
    setErrorMsg(null);
    const reqRow = tableRequests.find((r) => r.id === requestId);
    const enqueueOfflineResolve = () => {
      enqueueOfflineOp({
        tenantId: activeMembership.tenantId,
        kind: 'table_request_resolve',
        label: `Atender llamado ${reqRow ? `Mesa ${reqRow.tableCode}` : `#${requestId}`}`,
        payload: {
          requestId,
          tableCode: reqRow?.tableCode,
        },
      });
      setTableRequests((prev) => {
        const next = prev.filter((r) => r.id !== requestId);
        persistWorkspaceSnapshot({ tableRequests: next });
        return next;
      });
      setNoticeMsg(
        `Sin internet: atención de ${reqRow ? `Mesa ${reqRow.tableCode}` : `llamado #${requestId}`} guardada en cola offline.`,
      );
    };

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        enqueueOfflineResolve();
        return;
      }

      const res = await fetch(`/api/staff/table-requests/${requestId}/resolve`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ tenantId: activeMembership.tenantId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error marcando atención.');
      setTableRequests((prev) => prev.filter((r) => r.id !== requestId));
      if (data.table) {
        setTables((prev) => prev.map((t) => (t.id === data.table.id ? data.table : t)));
      }
    } catch (err) {
      if (isNetworkOfflineError(err)) {
        enqueueOfflineResolve();
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Error resolviendo solicitud.');
    }
  };

  // --- MANUAL ORDER HELPERS ---
  const openManualModalFor = (target: 'counter' | number = 'counter') => {
    setManualTarget(target);
    setManualLines([]);
    setManualNotes('');
    setManualPromoCode('');
    setManualAutoAccept(true);
    setManualCategoryFilter('all');
    setManualSearch('');
    setConfiguringProduct(null);
    setManualModalOpen(true);
  };

  const confirmConfiguredManualProduct = () => {
    if (!configuringProduct) return;
    let unitPrice = configuringProduct.priceCents;
    let variantName: string | undefined;
    if (configuringProduct.variantsJson.length > 0) {
      const chosen =
        configuringProduct.variantsJson.find((v) => v.id === configVariantId) ||
        configuringProduct.variantsJson[0];
      unitPrice += chosen.priceDeltaCents;
      variantName = chosen.name;
    }
    const modifiersSummary: string[] = [];
    for (const grp of configuringProduct.modifierGroupsJson) {
      for (const opt of grp.options) {
        if (configModIds.includes(opt.id)) {
          unitPrice += opt.priceDeltaCents;
          modifiersSummary.push(opt.name);
        }
      }
    }
    const comboOptionIds: string[] = [];
    const comboSummary: string[] = [];
    for (const grp of configuringProduct.comboGroupsJson || []) {
      const picked = configComboByGroup[grp.id] || [];
      for (const opt of grp.options) {
        if (picked.includes(opt.id)) {
          comboOptionIds.push(opt.id);
          comboSummary.push(`${grp.name}: ${opt.productName}`);
          unitPrice += Math.max(0, opt.extraPriceCents || 0);
        }
      }
    }
    const cleanNotes = configItemNotes.trim();
    const key = `${configuringProduct.id}:${configVariantId || ''}:${configModIds.slice().sort().join(',')}:${comboOptionIds.slice().sort().join(',')}:${cleanNotes}`;
    setManualLines((prev) => {
      const existing = prev.find((l) => l.key === key);
      if (existing) {
        return prev.map((l) =>
          l.key === key ? { ...l, quantity: l.quantity + configItemQty } : l,
        );
      }
      return [
        ...prev,
        {
          key,
          productId: configuringProduct.id,
          productName: configuringProduct.name,
          quantity: configItemQty,
          unitPriceCents: Math.max(0, unitPrice),
          variantId: configVariantId,
          variantName,
          modifierOptionIds: configModIds,
          modifiersSummary,
          comboOptionIds,
          comboSummary,
          notes: cleanNotes,
        },
      ];
    });
    setConfiguringProduct(null);
  };

  const handleSubmitManualOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (manualLines.length === 0 || manualSubmitting) return;
    setManualSubmitting(true);
    setErrorMsg(null);
    const isCounter = manualTarget === 'counter';
    const targetTableObj = isCounter
      ? tables.find((t) => t.code.toUpperCase() === 'MOSTRADOR') || null
      : tables.find((t) => t.id === manualTarget) || null;
    const targetTableCode = isCounter ? 'MOSTRADOR' : targetTableObj?.code || `M-${manualTarget}`;
    const idempotencyKey = `manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const payload = {
      tenantId: activeMembership.tenantId,
      isCounter,
      tableId: isCounter ? null : manualTarget,
      customerNotes: manualNotes.trim(),
      autoAccept: manualAutoAccept,
      promoCode: manualPromoCode.trim() || undefined,
      idempotencyKey,
      items: manualLines.map((l) => ({
        productId: l.productId,
        quantity: l.quantity,
        variantId: l.variantId,
        modifierOptionIds: l.modifierOptionIds,
        comboOptionIds: l.comboOptionIds || [],
        notes: l.notes,
      })),
    };
    const queueLabel = isCounter
      ? `Pedido Mostrador (${manualLines.reduce((acc, l) => acc + l.quantity, 0)} ítems)`
      : `Pedido Mesa ${targetTableCode} (${manualLines.reduce((acc, l) => acc + l.quantity, 0)} ítems)`;

    const saveOfflineManualOrder = () => {
      const nowIso = new Date().toISOString();
      const tempOrderId = -Math.floor(Date.now() % 100_000_000);
      const qrSessionId = `offline-sess-${targetTableCode}`;
      const optimisticItems: OrderItem[] = manualLines.map((l, idx) => {
        const prod = products.find((p) => p.id === l.productId);
        return {
          id: `offline-it-${tempOrderId}-${idx}`,
          productId: l.productId,
          productName: l.productName,
          station: prod?.station || 'kitchen',
          unitPriceCents: l.unitPriceCents,
          variantName: l.variantName || null,
          modifiersSummary: l.modifiersSummary,
          comboSummary: l.comboSummary || [],
          quantity: l.quantity,
          lineTotalCents: l.unitPriceCents * l.quantity,
          notes: l.notes,
        };
      });

      const optimisticOrder: Order = {
        id: tempOrderId,
        tenantId: activeMembership.tenantId,
        branchId: targetTableObj?.branchId || tenant?.id || 1,
        tableId: targetTableObj?.id || (typeof manualTarget === 'number' ? manualTarget : 0),
        tableCode: targetTableCode,
        qrSessionId,
        idempotencyKey,
        orderChannel: isCounter ? 'counter' : 'dine_in',
        waiterEmail: authUser.email,
        status: manualAutoAccept ? 'Accepted' : 'Received',
        paymentStatus: 'unpaid',
        itemsJson: optimisticItems,
        totalCents: manualTotalCents,
        discountCents: manualPromoPreview.discountCents,
        promoCode: manualPromoCode.trim() || undefined,
        customerNotes: manualNotes.trim(),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      enqueueOfflineOp({
        tenantId: activeMembership.tenantId,
        kind: 'manual_order',
        label: `${queueLabel} · ${formatARS(manualTotalCents)}`,
        payload: {
          tempOrderId,
          idempotencyKey,
          tableId: payload.tableId,
          tableCode: targetTableCode,
          isCounter,
          items: payload.items,
          customerNotes: payload.customerNotes,
          autoAccept: payload.autoAccept,
          promoCode: payload.promoCode,
          optimisticOrder,
        },
      });

      setOpenQrSessionIds((prev) => {
        const next = new Set(prev || []);
        next.add(qrSessionId);
        return next;
      });
      if (!isCounter && targetTableObj) {
        setTables((prev) => {
          const next = prev.map((t) =>
            t.id === targetTableObj.id ? { ...t, status: 'occupied' as TableStatus } : t,
          );
          persistWorkspaceSnapshot({ tables: next });
          return next;
        });
      }
      setManualModalOpen(false);
      setNoticeMsg(
        `Sin internet: pedido guardado en cola offline para ${targetTableCode} (${formatARS(manualTotalCents)}). Se sincronizará automáticamente al volver la señal.`,
      );

      // Prepare thermal ticket immediately offline (and auto-print via USB WebSerial if linked)
      const cfg = tenant?.printerConfigJson || DEFAULT_PRINTER_CONFIG;
      const ticketParams = {
        tenantName: tenant?.name || activeMembership.tenantName,
        station: 'all' as const,
        orderId: Math.abs(tempOrderId),
        tableCode: `${targetTableCode} (OFFLINE)`,
        createdAt: nowIso,
        items: optimisticItems,
        customerNotes: manualNotes.trim(),
        paperWidthMm: cfg.paperWidthMm || 80,
      };
      const escposBytes = buildKitchenTicketEscPos(ticketParams);
      const ticketText = buildKitchenTicketText(ticketParams);
      if (cfg.kitchenMode === 'serial' && isWebSerialSupported()) {
        void sendEscPosOverWebSerial(escposBytes, false).catch(() => {});
      }
      if (manualAutoAccept) {
        setOfflineTicketModal({
          title: `Comanda Offline · ${targetTableCode}`,
          text: ticketText,
          escposBytes,
        });
      }
    };

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        saveOfflineManualOrder();
        return;
      }

      const res = await fetch('/api/staff/orders/manual', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo cargar el pedido manual.');
      setManualModalOpen(false);
      setNoticeMsg(
        `Pedido #${data.order.id} cargado para ${data.order.tableCode}${manualAutoAccept ? ' y enviado directo a Cocina' : ''}.`,
      );
      void fetchWorkspace(true);
    } catch (err) {
      if (isNetworkOfflineError(err)) {
        saveOfflineManualOrder();
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Error creando pedido manual.');
    } finally {
      setManualSubmitting(false);
    }
  };

  // --- EDIT ACTIVE ORDER ITEMS ---
  const openEditOrderModal = (ord: Order) => {
    setEditingOrder(ord);
    setEditCustomerNotes(ord.customerNotes || '');
    setEditProductToAddId('');
    setEditLines(
      ord.itemsJson.map((it) => {
        const matchedProduct = products.find((p) => p.id === it.productId);
        const variantObj =
          matchedProduct && it.variantName
            ? matchedProduct.variantsJson.find((v) => v.name === it.variantName)
            : undefined;
        const modOptionIds: string[] = [];
        if (matchedProduct && it.modifiersSummary.length > 0) {
          for (const grp of matchedProduct.modifierGroupsJson) {
            for (const opt of grp.options) {
              if (it.modifiersSummary.includes(opt.name)) {
                modOptionIds.push(opt.id);
              }
            }
          }
        }
        const comboIds: string[] = [];
        if (matchedProduct && Array.isArray(it.comboSummary) && it.comboSummary.length > 0) {
          for (const grp of matchedProduct.comboGroupsJson || []) {
            for (const opt of grp.options) {
              if (it.comboSummary.includes(`${grp.name}: ${opt.productName}`)) {
                comboIds.push(opt.id);
              }
            }
          }
        }
        return {
          key: it.id,
          productId: it.productId,
          productName: it.productName,
          quantity: it.quantity,
          unitPriceCents: it.unitPriceCents,
          variantId: variantObj?.id,
          variantName: it.variantName || undefined,
          modifierOptionIds: modOptionIds,
          modifiersSummary: it.modifiersSummary || [],
          comboOptionIds: comboIds,
          comboSummary: it.comboSummary || [],
          notes: it.notes || '',
        };
      }),
    );
  };

  const submitEditOrder = async (
    orderId: number,
    customerNotes: string,
    items: Array<{
      productId: number;
      quantity: number;
      variantId?: string;
      modifierOptionIds: string[];
      comboOptionIds?: string[];
      notes: string;
    }>,
    override?: { supervisorPin: string; reason: string },
  ) => {
    setEditSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/staff/orders/${orderId}/items`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          tenantId: activeMembership.tenantId,
          customerNotes,
          items,
          supervisorPin: override?.supervisorPin,
          reason: override?.reason,
        }),
      });
      const data = await res.json();
      if (res.status === 403 && data?.code === 'SUPERVISOR_PIN_REQUIRED') {
        setSupervisorOverrideError(override ? data.error || 'PIN o motivo inválido.' : null);
        setSupervisorOverride({
          title: 'Autorización para Modificar Pedido en Curso',
          description:
            data.error ||
            `Reducir o quitar ítems del pedido #${orderId} requiere PIN de Supervisor y motivo.`,
          pending: { kind: 'edit', orderId, customerNotes, items },
        });
        return;
      }
      if (!res.ok) throw new Error(data.error || 'No se pudo modificar el pedido.');
      setSupervisorOverride(null);
      setSupervisorOverrideError(null);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? data.order : o)));
      setNoticeMsg(`Pedido #${orderId} actualizado correctamente.`);
      setEditingOrder(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error modificando ítems.');
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleSaveEditedOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingOrder || editLines.length === 0 || editSubmitting) return;
    await submitEditOrder(
      editingOrder.id,
      editCustomerNotes.trim(),
      editLines.map((l) => ({
        productId: l.productId,
        quantity: l.quantity,
        variantId: l.variantId,
        modifierOptionIds: l.modifierOptionIds,
        comboOptionIds: l.comboOptionIds || [],
        notes: l.notes,
      })),
    );
  };

  const handleConfirmSupervisorOverride = async (auth: {
    supervisorPin: string;
    reason: string;
  }) => {
    if (!supervisorOverride) return;
    setSupervisorOverrideBusy(true);
    setSupervisorOverrideError(null);
    try {
      if (supervisorOverride.pending.kind === 'transition') {
        await handleTransitionOrder(
          supervisorOverride.pending.orderId,
          supervisorOverride.pending.status,
          auth,
        );
      } else {
        await submitEditOrder(
          supervisorOverride.pending.orderId,
          supervisorOverride.pending.customerNotes,
          supervisorOverride.pending.items,
          auth,
        );
      }
    } finally {
      setSupervisorOverrideBusy(false);
    }
  };

  // --- MOVE / MERGE / UNMERGE TABLES ---
  const handleMoveTable = async (e: FormEvent) => {
    e.preventDefault();
    if (!moveSourceTable || !moveTargetTableId || movingTable) return;
    setMovingTable(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/staff/tables/move', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          tenantId: activeMembership.tenantId,
          sourceTableId: moveSourceTable.id,
          targetTableId: Number(moveTargetTableId),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo trasladar la mesa.');
      setNoticeMsg(
        `Consumo trasladado de Mesa ${data.sourceTable.code} a Mesa ${data.targetTable.code} (${data.movedOrdersCount} pedidos).`,
      );
      setMoveSourceTable(null);
      setMoveTargetTableId('');
      void fetchWorkspace(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error trasladando mesa.');
    } finally {
      setMovingTable(false);
    }
  };

  const handleMergeTables = async (e: FormEvent) => {
    e.preventDefault();
    if (!mergePrimaryTable || mergeSecondaryIds.length === 0 || mergingTables) return;
    setMergingTables(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/staff/tables/merge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          tenantId: activeMembership.tenantId,
          primaryTableId: mergePrimaryTable.id,
          secondaryTableIds: mergeSecondaryIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudieron unir las mesas.');
      setNoticeMsg(
        `Se unieron ${mergeSecondaryIds.length} mesa(s) a Mesa principal ${mergePrimaryTable.code}.`,
      );
      setMergePrimaryTable(null);
      setMergeSecondaryIds([]);
      void fetchWorkspace(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error uniendo mesas.');
    } finally {
      setMergingTables(false);
    }
  };

  const handleUnmergeTable = async (tableId: number) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/staff/tables/${tableId}/unmerge`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ tenantId: activeMembership.tenantId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo desunir la mesa.');
      setTables((prev) => prev.map((t) => (t.id === tableId ? data.table : t)));
      setNoticeMsg(`Mesa ${data.table.code} separada e independiente.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error separando mesa.');
    }
  };

  const editTotalCents = editLines.reduce((acc, l) => acc + l.unitPriceCents * l.quantity, 0);

  const pendingFeedbackAlerts = guestFeedbacks.filter(
    (f) => f.routedTo === 'private_alert' && f.status !== 'resolved',
  );
  const pendingQrPayments = qrPaymentIntents.filter((p) => p.status === 'pending');
  const urgentCount =
    tableRequests.length + pendingFeedbackAlerts.length + pendingQrPayments.length;

  const filteredSalonTables = salonTables.filter((tbl) => {
    if (tableStatusFilter !== 'all' && tbl.status !== tableStatusFilter) return false;
    if (tableRoomFilter !== 'all' && tbl.diningRoomId !== tableRoomFilter) return false;
    return true;
  });

  const filteredActiveOrders = activeOrdersOnScreen.filter((ord) =>
    orderStatusFilter === 'all' ? true : ord.status === orderStatusFilter,
  );

  return (
    <div className="min-h-screen bg-[#F3F6FA] text-[#061B36] flex flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#061B36] text-white">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2.5 px-3.5 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <a href="/" title="Portal SIBERICA" className="shrink-0">
              <SibericaLogoMark size={36} />
            </a>
            <div className="min-w-0">
              {waiterMemberships.length > 1 ? (
                <select
                  value={activeMembership.tenantId}
                  onChange={(e) => setSelectedTenantId(Number(e.target.value))}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-sm font-bold text-white focus:border-sky-500 focus:outline-none"
                >
                  {waiterMemberships.map((m) => (
                    <option key={m.id} value={m.tenantId}>
                      {m.tenantName}
                    </option>
                  ))}
                </select>
              ) : (
                <h1 className="truncate font-display text-sm sm:text-base font-extrabold tracking-tight text-white">
                  Salón &amp; Mozos · {tenant?.name || activeMembership.tenantName}
                </h1>
              )}
              <p className="truncate text-[11px] text-slate-400">
                {ROLE_LABELS[activeMembership.role]} · {authUser.email} · v
                {tenant?.appVersion || entitlements?.appVersion || entitlements?.systemVersion || '1.0.0'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openManualModalFor('counter')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-600 px-3 text-xs font-bold text-white hover:bg-blue-700 transition-colors"
            >
              <PlusCircle className="h-4 w-4" />
              <span className="hidden sm:inline">Pedido Manual</span>
              <span className="sm:hidden">Pedido</span>
            </button>

            <div className="hidden sm:flex">
              <PWAInstallButton compact />
            </div>

            {onSwitchSession && entitlements?.plan?.featuresJson?.staffPinAntifraud && (
              <QuickPinSwitchButton
                authToken={authToken}
                tenantId={activeMembership.tenantId}
                currentEmail={authUser.email}
                currentRoleLabel={ROLE_LABELS[activeMembership.role]}
                darkSurface
                onSwitchSession={(token, user, nextMemberships, switched) => {
                  onSwitchSession(token, user, nextMemberships);
                  if (switched) {
                    setSelectedTenantId(switched.tenantId);
                  }
                  setNoticeMsg(`Operador cambiado a ${user.email}.`);
                }}
              />
            )}

            <button
              type="button"
              onClick={() => setChangePwdOpen(true)}
              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors"
              title="Cambiar mi contraseña"
            >
              <KeyRound className="h-3.5 w-3.5 text-sky-400" />
            </button>

            <button
              type="button"
              onClick={() => void fetchWorkspace(false)}
              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
              title="Actualizar"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-2.5 sm:px-3 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              title="Cerrar sesión"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Salir</span>
            </button>
          </div>
        </div>

        {/* TOP SEGMENTED TABS (DESKTOP + TABLET, ALSO VISIBLE ON MOBILE FOR INSTANT ACCESS) */}
        <div className="mx-auto flex max-w-[1440px] items-center gap-1.5 border-t border-slate-800/80 px-3.5 py-2 sm:px-6">
          <button
            type="button"
            onClick={() => setWaiterTab('orders')}
            className={`flex-1 sm:flex-none inline-flex min-h-[38px] items-center justify-center gap-2 rounded-xl px-3.5 text-xs font-bold transition-all whitespace-nowrap ${
              waiterTab === 'orders'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Receipt className="h-3.5 w-3.5" />
            <span>Pedidos</span>
            <span
              className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                waiterTab === 'orders' ? 'bg-white/20 text-white' : 'bg-slate-800 text-slate-300'
              }`}
            >
              {activeOrdersOnScreen.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setWaiterTab('tables')}
            className={`flex-1 sm:flex-none inline-flex min-h-[38px] items-center justify-center gap-2 rounded-xl px-3.5 text-xs font-bold transition-all whitespace-nowrap ${
              waiterTab === 'tables'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Utensils className="h-3.5 w-3.5" />
            <span>Mesas</span>
            <span
              className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                waiterTab === 'tables' ? 'bg-white/20 text-white' : 'bg-slate-800 text-slate-300'
              }`}
            >
              {salonTables.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setWaiterTab('alerts')}
            className={`flex-1 sm:flex-none inline-flex min-h-[38px] items-center justify-center gap-2 rounded-xl px-3.5 text-xs font-bold transition-all whitespace-nowrap ${
              waiterTab === 'alerts'
                ? 'bg-blue-600 text-white'
                : urgentCount > 0
                  ? 'border border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  : 'bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <BellRing className="h-3.5 w-3.5" />
            <span>Alertas</span>
            <span
              className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                waiterTab === 'alerts'
                  ? 'bg-white/20 text-white'
                  : urgentCount > 0
                    ? 'bg-amber-500 text-slate-950 font-extrabold'
                    : 'bg-slate-800 text-slate-300'
              }`}
            >
              {urgentCount}
            </span>
          </button>
        </div>
      </header>

      <DemoSandboxBanner
        tenantId={activeMembership.tenantId}
        tenantSlug={tenant?.slug}
        activeApp="waiter"
        demoQrToken={salonTables[0]?.qrToken}
      />

      <main className="mx-auto w-full max-w-[1440px] flex-1 p-3.5 pb-24 sm:p-6 sm:pb-8 space-y-4">
        <SystemVersionBanner
          appVersion={tenant?.appVersion || entitlements?.appVersion}
          systemVersion={entitlements?.systemVersion}
          systemVersionNotes={entitlements?.systemVersionNotes}
          authToken={authToken}
          tenantId={activeMembership.tenantId}
          onUpdated={(nextVer) => {
            setTenant((prev) => (prev ? { ...prev, appVersion: nextVer } : prev));
            setEntitlements((prev) => (prev ? { ...prev, appVersion: nextVer } : prev));
          }}
        />
        {errorMsg && <InlineErrorAlert message={errorMsg} onClear={() => setErrorMsg(null)} />}
        {noticeMsg && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-emerald-800">
            <span>{noticeMsg}</span>
            <button
              type="button"
              onClick={() => setNoticeMsg(null)}
              className="rounded-lg p-1.5 text-emerald-700 hover:bg-emerald-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {activeAutoDineInPromos.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
            <div className="flex flex-wrap items-center gap-2">
              <Tag className="h-4 w-4 shrink-0 text-amber-700" />
              <span className="font-extrabold">Happy Hour / Promo activa ahora:</span>
              {activeAutoDineInPromos.map((p) => (
                <span
                  key={p.id}
                  className="rounded-lg border border-amber-200 bg-white px-2 py-0.5 font-semibold text-amber-900"
                >
                  {p.name} ({p.startHour}h–{p.endHour}h)
                </span>
              ))}
            </div>
            <span className="text-[11px] font-medium text-amber-800">
              Se aplica automático en pedidos nuevos
            </span>
          </div>
        )}

        {/* COMPACT URGENT CALLS STRIP WHEN VIEWING ORDERS OR TABLES */}
        {waiterTab !== 'alerts' && urgentCount > 0 && (
          <section className="rounded-2xl border border-amber-300 bg-amber-50/90 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setAlertsExpanded((v) => !v)}
                className="flex items-center gap-2 text-left text-xs font-extrabold text-amber-950"
              >
                <BellRing className="h-4 w-4 text-amber-700 shrink-0" />
                <span>
                  {tableRequests.length > 0 && `${tableRequests.length} llamado(s) de mesa`}
                  {tableRequests.length > 0 && (pendingQrPayments.length > 0 || pendingFeedbackAlerts.length > 0) ? ' · ' : ''}
                  {pendingQrPayments.length > 0 && `${pendingQrPayments.length} pago(s) QR`}
                  {pendingQrPayments.length > 0 && pendingFeedbackAlerts.length > 0 ? ' · ' : ''}
                  {pendingFeedbackAlerts.length > 0 && `${pendingFeedbackAlerts.length} alerta(s) feedback`}
                </span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setWaiterTab('alerts')}
                  className="text-[11px] font-bold text-amber-900 underline"
                >
                  Ver todo
                </button>
                <button
                  type="button"
                  onClick={() => setAlertsExpanded((v) => !v)}
                  className="rounded-lg border border-amber-300 bg-white px-2 py-1 text-[11px] font-semibold text-amber-900"
                >
                  {alertsExpanded ? 'Ocultar' : 'Mostrar'}
                </button>
              </div>
            </div>

            {alertsExpanded && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {tableRequests.map((reqRow) => (
                  <div
                    key={`req-${reqRow.id}`}
                    className="flex min-w-[230px] shrink-0 items-center justify-between gap-2.5 rounded-xl border border-amber-200 bg-white px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-extrabold text-slate-900">
                        Mesa {reqRow.tableCode}
                      </p>
                      <p className="text-[11px] font-medium text-slate-600 truncate">
                        {reqRow.type === 'request_bill' ? 'Pide la cuenta' : 'Llama al mozo'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleResolveRequest(reqRow.id)}
                      className="min-h-[36px] shrink-0 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      Atendido
                    </button>
                  </div>
                ))}

                {pendingQrPayments.map((intent) => (
                  <div
                    key={`pay-${intent.id}`}
                    className="flex min-w-[240px] shrink-0 items-center justify-between gap-2.5 rounded-xl border border-sky-200 bg-white px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-extrabold text-slate-900 tabular-nums">
                        Mesa {intent.tableCode} · {formatARS(intent.totalCents)}
                      </p>
                      <p className="text-[11px] text-sky-800">Pago QR por confirmar</p>
                    </div>
                    <button
                      type="button"
                      disabled={busyPaymentIntentId === intent.id}
                      onClick={() => void handleConfirmQrPayment(intent.id)}
                      className="min-h-[36px] shrink-0 rounded-lg bg-sky-700 px-3 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                    >
                      Confirmar
                    </button>
                  </div>
                ))}

                {pendingFeedbackAlerts.map((fb) => (
                  <div
                    key={`fb-${fb.id}`}
                    className="flex min-w-[240px] shrink-0 items-center justify-between gap-2.5 rounded-xl border border-red-200 bg-white px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-extrabold text-red-700">
                        Mesa {fb.tableCode} · {fb.rating}/5 ★
                      </p>
                      <p className="text-[11px] text-slate-600 truncate">
                        {fb.comment || 'Alerta privada de experiencia'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyFeedbackId === fb.id}
                      onClick={() => void handleResolveFeedback(fb.id)}
                      className="min-h-[36px] shrink-0 rounded-lg bg-red-700 px-3 text-xs font-semibold text-white hover:bg-red-800"
                    >
                      Atender
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 1: PEDIDOS ACTIVOS */}
        {waiterTab === 'orders' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900">
                  Pedidos Activos ({filteredActiveOrders.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Aceptá pedidos QR para enviar a cocina o entregá los platos listos.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openManualModalFor('counter')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-blue-700 bg-sky-50 px-3 text-xs font-bold text-blue-800 hover:bg-sky-100"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                + Nuevo Pedido Manual
              </button>
            </div>

            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {(
                [
                  { id: 'all', label: `Todos (${activeOrdersOnScreen.length})` },
                  {
                    id: 'Received',
                    label: `Nuevos (${activeOrdersOnScreen.filter((o) => o.status === 'Received').length})`,
                  },
                  {
                    id: 'Accepted',
                    label: `Aceptados (${activeOrdersOnScreen.filter((o) => o.status === 'Accepted').length})`,
                  },
                  {
                    id: 'InPreparation',
                    label: `Cocina (${activeOrdersOnScreen.filter((o) => o.status === 'InPreparation').length})`,
                  },
                  {
                    id: 'Ready',
                    label: `Listos (${activeOrdersOnScreen.filter((o) => o.status === 'Ready').length})`,
                  },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setOrderStatusFilter(f.id)}
                  className={`min-h-[38px] whitespace-nowrap rounded-xl px-3 text-xs font-semibold transition-colors ${
                    orderStatusFilter === f.id
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {filteredActiveOrders.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-600">
                  Sin pedidos activos en esta vista.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setWaiterTab('tables')}
                    className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Ver Mesas del Salón ({salonTables.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => openManualModalFor('counter')}
                    className="min-h-[42px] rounded-xl bg-blue-700 px-4 text-xs font-bold text-white hover:bg-blue-800"
                  >
                    Cargar Pedido Manual
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {filteredActiveOrders.map((ord) => {
                  const meta = ORDER_STATUS_META[ord.status] || ORDER_STATUS_META.Received;
                  const canEditItems =
                    ord.paymentStatus === 'unpaid' &&
                    ['Received', 'Accepted', 'InPreparation'].includes(ord.status);

                  return (
                    <div
                      key={ord.id}
                      className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-shadow hover:shadow-[0_6px_18px_-6px_rgba(15,23,42,0.08)] space-y-3"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-sm font-extrabold text-slate-900">
                                {ord.tableCode === 'MOSTRADOR'
                                  ? 'Mostrador'
                                  : `Mesa ${ord.tableCode}`}{' '}
                                · #{ord.id}
                              </span>
                              {(ord.orderChannel && ord.orderChannel !== 'dine_in') ||
                              ord.deliveryCustomerName ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-800">
                                  <Truck className="h-3 w-3" />
                                  {ORDER_CHANNEL_LABELS[ord.orderChannel || 'dine_in']}
                                  {ord.deliveryCustomerName ? ` · ${ord.deliveryCustomerName}` : ''}
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-0.5 font-mono text-xs font-bold text-blue-800 tabular-nums">
                              {formatARS(ord.totalCents)}
                              {ord.trackingCode ? ` · ${ord.trackingCode}` : ''}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.bgClass} ${meta.textClass}`}
                          >
                            {meta.label}
                          </span>
                        </div>

                        <ul className="mt-3 space-y-1.5 text-xs text-slate-700">
                          {ord.itemsJson.map((it) => (
                            <li key={it.id} className="leading-snug">
                              <strong className="font-mono tabular-nums text-slate-900">
                                {it.quantity}×
                              </strong>{' '}
                              <span className="font-medium">{it.productName}</span>
                              {it.variantName ? ` (${it.variantName})` : ''}
                              {it.modifiersSummary.length > 0
                                ? ` + ${it.modifiersSummary.join(', ')}`
                                : ''}
                              {Array.isArray(it.comboSummary) && it.comboSummary.length > 0 && (
                                <span className="block pl-4 text-[11px] font-medium text-amber-800">
                                  Combo: {it.comboSummary.join(' · ')}
                                </span>
                              )}
                              {it.notes ? ` — "${it.notes}"` : ''}
                            </li>
                          ))}
                        </ul>

                        {ord.deliveryAddress && (
                          <p className="mt-2.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
                            Envío: {ord.deliveryAddress}
                          </p>
                        )}
                        {ord.customerNotes && (
                          <p className="mt-2.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
                            Nota: {ord.customerNotes}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                        {ord.status === 'Received' && (
                          <>
                            <button
                              type="button"
                              disabled={busyOrderId === ord.id}
                              onClick={() => void handleTransitionOrder(ord.id, 'Accepted')}
                              className="flex-1 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                            >
                              <Check className="h-4 w-4" />
                              Aceptar a Cocina
                            </button>
                            <button
                              type="button"
                              disabled={busyOrderId === ord.id}
                              onClick={() => void handleTransitionOrder(ord.id, 'Rejected')}
                              className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                            >
                              <XCircle className="h-4 w-4" />
                              Rechazar
                            </button>
                          </>
                        )}
                        {ord.status === 'Ready' && (
                          <button
                            type="button"
                            disabled={busyOrderId === ord.id}
                            onClick={() => void handleTransitionOrder(ord.id, 'Delivered')}
                            className="flex-1 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                          >
                            <Check className="h-4 w-4" />
                            Entregado en Mesa
                          </button>
                        )}
                        {canEditItems && (
                          <button
                            type="button"
                            onClick={() => openEditOrderModal(ord)}
                            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            Editar ítems
                          </button>
                        )}
                        {ord.paymentStatus === 'unpaid' &&
                          ['Accepted', 'InPreparation', 'Ready'].includes(ord.status) && (
                            <button
                              type="button"
                              disabled={busyOrderId === ord.id}
                              onClick={() => void handleTransitionOrder(ord.id, 'Cancelled')}
                              className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                              title="Anular pedido (requiere permiso o PIN de Supervisor)"
                            >
                              <ShieldAlert className="h-3.5 w-3.5" />
                              Anular
                            </button>
                          )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: MESAS DEL SALÓN */}
        {waiterTab === 'tables' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900">
                  Mesas del Salón ({filteredSalonTables.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Tocá una mesa para cargar pedido, cambiar estado, mover, unir o resetear.
                </p>
              </div>

              {diningRooms.length > 1 && (
                <select
                  value={tableRoomFilter === 'all' ? 'all' : String(tableRoomFilter)}
                  onChange={(e) =>
                    setTableRoomFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
                  }
                  className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800"
                >
                  <option value="all">Todas las salas</option>
                  {diningRooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {(
                [
                  { id: 'all', label: `Todas (${salonTables.length})` },
                  {
                    id: 'available',
                    label: `Libres (${salonTables.filter((t) => t.status === 'available').length})`,
                  },
                  {
                    id: 'browsing',
                    label: `Mirando carta (${salonTables.filter((t) => t.status === 'browsing').length})`,
                  },
                  {
                    id: 'occupied',
                    label: `Ocupadas (${salonTables.filter((t) => t.status === 'occupied').length})`,
                  },
                  {
                    id: 'attention_needed',
                    label: `Atención (${salonTables.filter((t) => t.status === 'attention_needed').length})`,
                  },
                  {
                    id: 'reserved',
                    label: `Reservadas (${salonTables.filter((t) => t.status === 'reserved').length})`,
                  },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTableStatusFilter(f.id)}
                  className={`min-h-[38px] whitespace-nowrap rounded-xl px-3 text-xs font-semibold transition-colors ${
                    tableStatusFilter === f.id
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {filteredSalonTables.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                {salonTables.length === 0
                  ? 'Aún no hay mesas configuradas. Creá mesas desde el panel Admin del restaurante.'
                  : 'No hay mesas en el filtro seleccionado.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {filteredSalonTables.map((tbl) => {
                  const room = diningRooms.find((r) => r.id === tbl.diningRoomId);
                  const badge = TABLE_STATUS_BADGE[tbl.status] || TABLE_STATUS_BADGE.available;
                  const parentTable = tbl.mergedIntoTableId
                    ? tables.find((pt) => pt.id === tbl.mergedIntoTableId)
                    : null;
                  const childMergedTables = tables.filter((ct) => ct.mergedIntoTableId === tbl.id);

                  const sittingOrders = currentSittingOrders.filter(
                    (o) =>
                      o.tableId === tbl.id &&
                      o.status !== 'Rejected' &&
                      o.status !== 'Cancelled',
                  );
                  const sittingTotalCents = sittingOrders.reduce((acc, o) => acc + o.totalCents, 0);
                  const confirmingReset = confirmResetTableId === tbl.id;

                  return (
                    <div
                      key={tbl.id}
                      className={`flex flex-col justify-between rounded-2xl border p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-shadow hover:shadow-[0_6px_18px_-6px_rgba(15,23,42,0.08)] ${
                        parentTable
                          ? 'border-indigo-200 bg-indigo-50/40'
                          : 'border-slate-200/90 bg-white'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-mono text-lg font-extrabold text-slate-900">
                              {tbl.code}
                            </p>
                            <p className="text-xs text-slate-500">
                              {room?.name || 'Salón'} · {tbl.seats} lugares
                            </p>
                          </div>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${badge.classes}`}
                          >
                            {badge.label}
                          </span>
                        </div>

                        {parentTable && (
                          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-[11px]">
                            <span className="font-semibold text-indigo-800">
                              Unida a {parentTable.code}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleUnmergeTable(tbl.id)}
                              className="inline-flex items-center gap-1 font-bold text-indigo-700 hover:underline"
                            >
                              <Unlink className="h-3 w-3" />
                              Desunir
                            </button>
                          </div>
                        )}

                        {childMergedTables.length > 0 && (
                          <div className="mt-2.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-900">
                            Grupo unido con:{' '}
                            {childMergedTables.map((ct) => ct.code).join(', ')}
                          </div>
                        )}

                        <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                          <span className="text-slate-600">
                            Consumo ({sittingOrders.length} ped.)
                          </span>
                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            {formatARS(sittingTotalCents)}
                          </span>
                        </div>

                        <div className="mt-3 grid grid-cols-2 gap-1.5">
                          {(['available', 'occupied', 'attention_needed', 'reserved'] as const).map(
                            (st) => (
                              <button
                                key={st}
                                type="button"
                                onClick={() => void handleTableStatus(tbl.id, st)}
                                className={`min-h-[36px] rounded-lg px-2 text-[11px] font-semibold transition-colors ${
                                  tbl.status === st
                                    ? 'bg-slate-900 text-white'
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                              >
                                {TABLE_STATUS_BADGE[st].label}
                              </button>
                            ),
                          )}
                        </div>
                      </div>

                      <div className="mt-3.5 pt-3 border-t border-slate-100 space-y-2">
                        {!parentTable && (
                          <div className="grid grid-cols-3 gap-1.5">
                            <button
                              type="button"
                              onClick={() => openManualModalFor(tbl.id)}
                              className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl bg-sky-50 px-2 text-xs font-bold text-blue-800 hover:bg-sky-100"
                              title="Cargar pedido manual en esta mesa"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              Pedido
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setMoveSourceTable(tbl);
                                setMoveTargetTableId('');
                              }}
                              className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              title="Mover pedidos a otra mesa"
                            >
                              <ArrowRightLeft className="h-3.5 w-3.5" />
                              Mover
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setMergePrimaryTable(tbl);
                                setMergeSecondaryIds([]);
                              }}
                              className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              title="Unir otras mesas a esta mesa"
                            >
                              <Link2 className="h-3.5 w-3.5" />
                              Unir
                            </button>
                          </div>
                        )}

                        <div className="flex items-center gap-2">
                          {confirmingReset ? (
                            <>
                              <button
                                type="button"
                                disabled={resettingTableId === tbl.id}
                                onClick={() => void handleResetTable(tbl)}
                                className="flex-1 min-h-[40px] rounded-xl bg-red-700 px-2.5 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-50"
                              >
                                Confirmar Reset
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmResetTableId(null)}
                                className="min-h-[40px] rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                              >
                                No
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => setConfirmResetTableId(tbl.id)}
                                className="flex-1 inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                              >
                                <RotateCcw className="h-3.5 w-3.5 text-blue-700" />
                                Resetear
                              </button>
                              <a
                                href={`/qr/${encodeURIComponent(tbl.qrToken)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-blue-800 hover:bg-slate-100"
                              >
                                QR
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: ALERTAS EN SALÓN */}
        {waiterTab === 'alerts' && (
          <div className="space-y-4">
            {pendingFeedbackAlerts.length > 0 && (
              <section className="rounded-2xl border border-red-300 bg-red-50 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-red-900">
                  <AlertTriangle className="h-4 w-4 text-red-700" />
                  Alerta Privada de Experiencia en Mesa ({pendingFeedbackAlerts.length})
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {pendingFeedbackAlerts.map((fb) => (
                    <div
                      key={fb.id}
                      className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-white px-3.5 py-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-extrabold text-slate-900">
                            Mesa {fb.tableCode}
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-xs font-bold text-red-700">
                            <Star className="h-3.5 w-3.5 fill-red-600 text-red-600" />
                            {fb.rating}/5
                          </span>
                        </div>
                        <p className="text-xs text-slate-700">
                          {fb.comment
                            ? `“${fb.comment}”`
                            : 'Calificó con baja puntuación antes de pedir la cuenta.'}
                        </p>
                        {fb.guestName && (
                          <p className="text-[11px] text-slate-500">
                            {fb.guestName} {fb.guestContact ? `· ${fb.guestContact}` : ''}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={busyFeedbackId === fb.id}
                        onClick={() => void handleResolveFeedback(fb.id)}
                        className="shrink-0 min-h-[40px] rounded-xl bg-red-700 px-3 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                      >
                        Atender ahora
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {pendingQrPayments.length > 0 && (
              <section className="rounded-2xl border border-sky-300 bg-sky-50 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-sky-950">
                  <CheckCircle2 className="h-4 w-4 text-sky-700" />
                  Cobros QR Autogestionados Pendientes ({pendingQrPayments.length})
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {pendingQrPayments.map((intent) => (
                    <div
                      key={intent.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-sky-200 bg-white px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-mono font-extrabold text-slate-900">
                          Mesa {intent.tableCode} · {formatARS(intent.totalCents)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {intent.mode === 'split_equal'
                            ? `Dividido (${intent.splitPeopleCount}p)`
                            : intent.mode === 'selected_items'
                              ? 'Por ítems'
                              : 'Cuenta completa'}{' '}
                          ·{' '}
                          {intent.provider === 'mercadopago_simulated'
                            ? 'Checkout QR Demo'
                            : 'Mercado Pago'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busyPaymentIntentId === intent.id}
                        onClick={() => void handleConfirmQrPayment(intent.id)}
                        className="shrink-0 min-h-[40px] rounded-xl bg-sky-700 px-3 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                      >
                        Confirmar pago
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {tableRequests.length > 0 && (
              <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-amber-900">
                  <BellRing className="h-4 w-4 text-amber-700" />
                  Llamados Activos de Mesas ({tableRequests.length})
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {tableRequests.map((reqRow) => (
                    <div
                      key={reqRow.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {reqRow.type === 'request_bill' ? (
                          <Receipt className="h-4 w-4 shrink-0 text-blue-700" />
                        ) : (
                          <BellRing className="h-4 w-4 shrink-0 text-amber-600" />
                        )}
                        <div className="min-w-0">
                          <p className="font-mono text-xs font-extrabold text-slate-900">
                            Mesa {reqRow.tableCode}
                          </p>
                          <p className="text-xs font-medium text-slate-600">
                            {reqRow.type === 'request_bill' ? 'Pide la cuenta' : 'Llama al mozo'}
                          </p>
                          {reqRow.note && (
                            <p className="mt-0.5 truncate text-[11px] font-semibold text-blue-800">
                              {reqRow.note}
                            </p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleResolveRequest(reqRow.id)}
                        className="shrink-0 min-h-[40px] rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        Atendido
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {urgentCount === 0 && (
              <section className="rounded-2xl border border-slate-200/90 bg-white p-8 text-center shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <BellRing className="mx-auto h-7 w-7 text-slate-300" />
                <p className="mt-2 text-xs font-semibold text-slate-600">
                  Sin llamados, pagos QR pendientes ni alertas activas en este momento.
                </p>
              </section>
            )}
          </div>
        )}
      </main>

      {/* THUMB-FRIENDLY MOBILE BOTTOM NAVIGATION BAR */}
      <nav
        aria-label="Navegación mozo"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-800 bg-[#061B36]/95 backdrop-blur-md text-white sm:hidden"
      >
        <div className="grid grid-cols-3 gap-1.5 px-2.5 py-2">
          <button
            type="button"
            onClick={() => setWaiterTab('orders')}
            className={`flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-bold transition-colors ${
              waiterTab === 'orders' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Receipt className="h-4 w-4" />
            <span>Pedidos ({activeOrdersOnScreen.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setWaiterTab('tables')}
            className={`flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-bold transition-colors ${
              waiterTab === 'tables' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Utensils className="h-4 w-4" />
            <span>Mesas ({salonTables.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setWaiterTab('alerts')}
            className={`flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-bold transition-colors ${
              waiterTab === 'alerts'
                ? 'bg-blue-600 text-white'
                : urgentCount > 0
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'text-slate-400 hover:text-white'
            }`}
          >
            <BellRing className="h-4 w-4" />
            <span>Alertas ({urgentCount})</span>
          </button>
        </div>
      </nav>

      <WaiterManualOrderModal
        open={manualModalOpen}
        onClose={() => setManualModalOpen(false)}
        onSubmit={(e) => void handleSubmitManualOrder(e)}
        manualTarget={manualTarget}
        onChangeManualTarget={setManualTarget}
        salonTables={salonTables}
        manualSearch={manualSearch}
        onChangeManualSearch={setManualSearch}
        activeAutoDineInPromos={activeAutoDineInPromos}
        categories={categories}
        manualCategoryFilter={manualCategoryFilter}
        onChangeManualCategoryFilter={setManualCategoryFilter}
        availableManualProducts={availableManualProducts}
        onAddProduct={addSimpleManualProduct}
        manualLines={manualLines}
        onUpdateLineQty={(key, delta) =>
          setManualLines((prev) =>
            prev
              .map((x) => (x.key === key ? { ...x, quantity: x.quantity + delta } : x))
              .filter((x) => x.quantity > 0),
          )
        }
        manualPromoCode={manualPromoCode}
        onChangeManualPromoCode={setManualPromoCode}
        manualNotes={manualNotes}
        onChangeManualNotes={setManualNotes}
        manualAutoAccept={manualAutoAccept}
        onChangeManualAutoAccept={setManualAutoAccept}
        manualPromoPreview={manualPromoPreview}
        manualTotalCents={manualTotalCents}
        manualSubmitting={manualSubmitting}
        configuringProduct={configuringProduct}
        onCloseConfiguringProduct={() => setConfiguringProduct(null)}
        configVariantId={configVariantId}
        onChangeConfigVariantId={setConfigVariantId}
        configModIds={configModIds}
        onChangeConfigModIds={setConfigModIds}
        configComboByGroup={configComboByGroup}
        onChangeConfigComboByGroup={setConfigComboByGroup}
        configItemNotes={configItemNotes}
        onChangeConfigItemNotes={setConfigItemNotes}
        configItemQty={configItemQty}
        onChangeConfigItemQty={setConfigItemQty}
        onConfirmConfiguredProduct={confirmConfiguredManualProduct}
      />

      <WaiterEditOrderModal
        editingOrder={editingOrder}
        onClose={() => setEditingOrder(null)}
        onSubmit={(e) => void handleSaveEditedOrder(e)}
        editLines={editLines}
        onUpdateLineQty={(key, delta) =>
          setEditLines((prev) =>
            prev
              .map((x) => (x.key === key ? { ...x, quantity: x.quantity + delta } : x))
              .filter((x) => x.quantity > 0),
          )
        }
        onRemoveLine={(key) => setEditLines((prev) => prev.filter((x) => x.key !== key))}
        onAddProductLine={(p) =>
          setEditLines((prev) => [
            ...prev,
            {
              key: `new-${p.id}-${Date.now()}`,
              productId: p.id,
              productName: p.name,
              quantity: 1,
              unitPriceCents: p.priceCents,
              modifierOptionIds: [],
              modifiersSummary: [],
              notes: '',
            },
          ])
        }
        products={products}
        editProductToAddId={editProductToAddId}
        onChangeEditProductToAddId={setEditProductToAddId}
        editCustomerNotes={editCustomerNotes}
        onChangeEditCustomerNotes={setEditCustomerNotes}
        editTotalCents={editTotalCents}
        editSubmitting={editSubmitting}
      />

      <WaiterTableModals
        salonTables={salonTables}
        moveSourceTable={moveSourceTable}
        moveTargetTableId={moveTargetTableId}
        movingTable={movingTable}
        onCloseMoveModal={() => setMoveSourceTable(null)}
        onChangeMoveTargetTableId={setMoveTargetTableId}
        onSubmitMoveTable={(e) => void handleMoveTable(e)}
        mergePrimaryTable={mergePrimaryTable}
        mergeSecondaryIds={mergeSecondaryIds}
        mergingTables={mergingTables}
        onCloseMergeModal={() => setMergePrimaryTable(null)}
        onToggleMergeSecondaryId={(tableId) =>
          setMergeSecondaryIds((prev) =>
            prev.includes(tableId) ? prev.filter((x) => x !== tableId) : [...prev, tableId],
          )
        }
        onSubmitMergeTables={(e) => void handleMergeTables(e)}
      />

      <SupervisorPinOverrideModal
        open={Boolean(supervisorOverride)}
        title={supervisorOverride?.title}
        description={supervisorOverride?.description || ''}
        busy={supervisorOverrideBusy}
        error={supervisorOverrideError}
        onClose={() => {
          setSupervisorOverride(null);
          setSupervisorOverrideError(null);
        }}
        onConfirm={(auth) => void handleConfirmSupervisorOverride(auth)}
      />

      <ChangePasswordModal
        isOpen={changePwdOpen}
        onClose={() => setChangePwdOpen(false)}
        authToken={authToken}
        userEmail={authUser.email}
      />

      {offlineTicketModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Printer className="h-4 w-4 text-blue-700" />
                <h3 className="font-display text-sm font-extrabold">{offlineTicketModal.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setOfflineTicketModal(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <pre className="max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-slate-800">
              {offlineTicketModal.text}
            </pre>
            <div className="flex flex-wrap gap-2">
              {isWebSerialSupported() && (
                <button
                  type="button"
                  onClick={() => {
                    void sendEscPosOverWebSerial(offlineTicketModal.escposBytes, true)
                      .then((res) => {
                        if (res.printed) {
                          setNoticeMsg('Comanda offline enviada a impresora térmica USB.');
                        } else if (res.reason) {
                          setErrorMsg(res.reason);
                        }
                      })
                      .catch((err) => {
                        setErrorMsg(
                          err instanceof Error ? err.message : 'No se pudo imprimir por USB.',
                        );
                      });
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 py-2.5 px-3 text-xs font-bold text-blue-800 hover:bg-blue-100"
                >
                  <Usb className="h-3.5 w-3.5" />
                  Imprimir USB
                </button>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 rounded-xl bg-blue-700 py-2.5 px-3 text-xs font-bold text-white hover:bg-blue-800"
              >
                Imprimir / PDF
              </button>
              <button
                type="button"
                onClick={() => setOfflineTicketModal(null)}
                className="w-full rounded-xl border border-slate-200 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Listo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
