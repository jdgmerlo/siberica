import {
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  KeyRound,
  Lock,
  LogOut,
  Printer,
  RefreshCw,
  Usb,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  ORDER_STATUS_META,
  ROLE_LABELS,
  type AuthUserSummary,
  type MembershipSummary,
  type Order,
  type OrderStatus,
  type ProductStation,
  type RestaurantTable,
  type Tenant,
  type TenantEntitlements,
} from '../types.ts';
import {
  buildKitchenTicketEscPos,
  buildKitchenTicketText,
  bytesToBase64,
  isWebSerialSupported,
  sendEscPosOverWebSerial,
} from '../utils/escpos.ts';
import { ChangePasswordModal } from './ChangePasswordModal.tsx';
import { DemoSandboxBanner } from './DemoSandboxBanner.tsx';
import { InlineErrorAlert, useErrorReporter } from './ErrorReporterProvider.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { RestaurantLoginGate } from './RestaurantLoginGate.tsx';
import { QuickPinSwitchButton } from './StaffPinControls.tsx';
import { SystemVersionBanner } from './SystemVersionBanner.tsx';

interface KitchenKDSAppProps {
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

type KdsFilter = 'active' | 'new' | 'InPreparation' | 'Ready';
type StationFilter = 'all' | 'kitchen' | 'bar';

function playKitchenChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // Ignore browser audio autoplay restrictions
  }
}

export function KitchenKDSApp({
  initialTenantId,
  authToken,
  authUser,
  memberships,
  authError,
  onLogin,
  onLogout,
  onSwitchSession,
}: KitchenKDSAppProps) {
  const kitchenMemberships = useMemo(
    () => memberships.filter((m) => ['kitchen', 'restaurant_admin'].includes(m.role)),
    [memberships],
  );

  const [selectedTenantId, setSelectedTenantId] = useState<number | null>(initialTenantId);
  const activeMembership = useMemo(
    () =>
      kitchenMemberships.find((m) => m.tenantId === selectedTenantId) ||
      kitchenMemberships[0] ||
      null,
    [kitchenMemberships, selectedTenantId],
  );

  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [entitlements, setEntitlements] = useState<TenantEntitlements | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [openQrSessionIds, setOpenQrSessionIds] = useState<Set<string> | null>(null);
  const [filter, setFilter] = useState<KdsFilter>(() => {
    if (typeof window !== 'undefined') {
      const f = new URLSearchParams(window.location.search).get('filter');
      if (f === 'active' || f === 'new' || f === 'InPreparation' || f === 'Ready') return f;
    }
    return 'active';
  });
  const [stationFilter, setStationFilter] = useState<StationFilter>(() => {
    if (typeof window !== 'undefined') {
      const s = new URLSearchParams(window.location.search).get('station');
      if (s === 'all' || s === 'kitchen' || s === 'bar') return s;
    }
    return 'all';
  });
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [autoPrintEnabled, setAutoPrintEnabled] = useState(false);
  const [autoPrintSynced, setAutoPrintSynced] = useState(false);
  const [printNotice, setPrintNotice] = useState<string | null>(null);
  const [previewTicketText, setPreviewTicketText] = useState<string | null>(null);
  const [cachedDemoQrToken, setCachedDemoQrToken] = useState<string | null>(null);
  const [changePwdOpen, setChangePwdOpen] = useState(false);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const { setReporterContext } = useErrorReporter();
  const [busyOrderId, setBusyOrderId] = useState<number | null>(null);

  const printedOrderIdsRef = useRef<Set<number>>(new Set());
  const serialSupported = isWebSerialSupported();

  useEffect(() => {
    setReporterContext({
      sourceApp: 'kitchen',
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
    if (
      url.searchParams.get('tenantId') !== nextTid ||
      url.searchParams.get('filter') !== filter ||
      url.searchParams.get('station') !== stationFilter
    ) {
      url.searchParams.set('tenantId', nextTid);
      url.searchParams.set('filter', filter);
      url.searchParams.set('station', stationFilter);
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, [authToken, activeMembership, filter, stationFilter]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const dispatchStationTicket = useCallback(
    async (ord: Order, isAuto: boolean, targetStation?: ProductStation) => {
      if (!authToken || !activeMembership || !tenant) return;
      const cfg = tenant.printerConfigJson || DEFAULT_PRINTER_CONFIG;

      const byStation: Record<ProductStation, typeof ord.itemsJson> = {
        kitchen: ord.itemsJson.filter((it) => (it.station || 'kitchen') === 'kitchen'),
        bar: ord.itemsJson.filter((it) => it.station === 'bar'),
      };

      const stationsToPrint: ProductStation[] = targetStation
        ? [targetStation]
        : (['kitchen', 'bar'] as ProductStation[]).filter((st) => byStation[st].length > 0);

      for (const st of stationsToPrint) {
        const itemsForStation = byStation[st];
        if (itemsForStation.length === 0) continue;

        const enabled = st === 'bar' ? cfg.barEnabled : cfg.kitchenEnabled;
        const mode = st === 'bar' ? cfg.barMode : cfg.kitchenMode;
        if (isAuto && !enabled) continue;

        const escposBytes = buildKitchenTicketEscPos({
          tenantName: tenant.name,
          station: st,
          orderId: ord.id,
          tableCode: ord.tableCode,
          createdAt: ord.createdAt,
          items: itemsForStation,
          customerNotes: ord.customerNotes,
          paperWidthMm: cfg.paperWidthMm || 80,
        });

        try {
          if (mode === 'tcp') {
            if (typeof navigator !== 'undefined' && !navigator.onLine) {
              throw new TypeError('offline');
            }
            const res = await fetch('/api/staff/print-escpos', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${authToken}`,
              },
              body: JSON.stringify({
                tenantId: activeMembership.tenantId,
                station: st,
                rawBase64: bytesToBase64(escposBytes),
              }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Error enviando a impresora de red.');
            setPrintNotice(
              `Comanda #${ord.id} (${st === 'bar' ? 'Barra' : 'Cocina'}) impresa por red.`,
            );
          } else if (mode === 'serial') {
            const result = await sendEscPosOverWebSerial(escposBytes, !isAuto);
            if (result.printed) {
              setPrintNotice(
                `Comanda #${ord.id} (${st === 'bar' ? 'Barra' : 'Cocina'}) enviada por USB.`,
              );
            } else if (!isAuto) {
              setPrintNotice(result.reason || 'Seleccioná una impresora USB primero.');
            }
          } else if (!isAuto) {
            setPreviewTicketText(
              buildKitchenTicketText({
                tenantName: tenant.name,
                station: st,
                orderId: ord.id,
                tableCode: ord.tableCode,
                createdAt: ord.createdAt,
                items: itemsForStation,
                customerNotes: ord.customerNotes,
                paperWidthMm: cfg.paperWidthMm || 80,
              }),
            );
          }
        } catch (err) {
          if (!isAuto) {
            if (mode === 'tcp' && isNetworkOfflineError(err)) {
              setPreviewTicketText(
                buildKitchenTicketText({
                  tenantName: tenant.name,
                  station: st,
                  orderId: ord.id,
                  tableCode: ord.tableCode,
                  createdAt: ord.createdAt,
                  items: itemsForStation,
                  customerNotes: ord.customerNotes,
                  paperWidthMm: cfg.paperWidthMm || 80,
                }),
              );
              setPrintNotice(
                'Sin conexión con el servidor TCP: abrimos la comanda lista para imprimir desde el navegador o por USB.',
              );
            } else {
              setErrorMsg(
                err instanceof Error ? err.message : 'Error imprimiendo comanda térmica.',
              );
            }
          }
        }
      }
    },
    [authToken, activeMembership, tenant],
  );

  const fetchKitchenWorkspace = useCallback(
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
          throw new Error(data.error || 'No se pudo cargar la cola de cocina.');
        }
        setTenant(data.tenant);
        if (data.entitlements) {
          setEntitlements(data.entitlements as TenantEntitlements);
        }
        if (!autoPrintSynced && data.tenant?.printerConfigJson) {
          setAutoPrintEnabled(Boolean(data.tenant.printerConfigJson.autoPrintOnAccept));
          setAutoPrintSynced(true);
        }
        const loadedOrders: Order[] = data.orders || [];
        // Seed already-seen orders on initial load so we don't print old orders automatically
        if (printedOrderIdsRef.current.size === 0) {
          for (const o of loadedOrders) {
            printedOrderIdsRef.current.add(o.id);
          }
        }
        setOrders(loadedOrders);
        if (Array.isArray(data.openQrSessionIds)) {
          setOpenQrSessionIds(new Set<string>(data.openQrSessionIds));
        }
        const demoTable = Array.isArray(data.tables)
          ? (data.tables as RestaurantTable[]).find((t) => t.code !== 'MOSTRADOR')
          : null;
        if (demoTable?.qrToken) {
          setCachedDemoQrToken(demoTable.qrToken);
        }
        if (data.entitlements?.plan?.featuresJson?.offlineMenuCache !== false) {
          saveOfflineCache(workspaceCacheKey(activeMembership.tenantId), {
            tenant: data.tenant,
            entitlements: data.entitlements || null,
            tables: data.tables || [],
            orders: loadedOrders,
            openQrSessionIds: data.openQrSessionIds || [],
          });
        }
      } catch (err) {
        const isNetworkIssue =
          (typeof navigator !== 'undefined' && !navigator.onLine) || err instanceof TypeError;
        if (isNetworkIssue && (!silent || orders.length === 0)) {
          const cached = readOfflineCache<{
            tenant?: Tenant | null;
            entitlements?: TenantEntitlements | null;
            orders?: Order[];
            openQrSessionIds?: string[];
          }>(workspaceCacheKey(activeMembership.tenantId));
          if (cached?.data && cached.data.entitlements?.plan?.featuresJson?.offlineMenuCache !== false) {
            if (cached.data.tenant) setTenant(cached.data.tenant);
            if (cached.data.entitlements) setEntitlements(cached.data.entitlements);
            setOrders(cached.data.orders || []);
            if (Array.isArray(cached.data.openQrSessionIds)) {
              setOpenQrSessionIds(new Set<string>(cached.data.openQrSessionIds));
            }
            setNoticeMsg(
              `Sin internet (copia ${formatCachedTime(cached.savedAt)}): podés iniciar/terminar comandas e imprimir por USB en modo offline.`,
            );
            return;
          }
        }
        if (!silent) {
          setErrorMsg(err instanceof Error ? err.message : 'Error cargando cocina.');
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [authToken, activeMembership, autoPrintSynced, orders.length, onLogout],
  );

  useEffect(() => {
    void fetchKitchenWorkspace(false);
  }, [fetchKitchenWorkspace]);

  useEffect(() => {
    if (!authToken || !activeMembership) return;
    const intervalId = window.setInterval(() => {
      void fetchKitchenWorkspace(true);
    }, 5_000);
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void fetchKitchenWorkspace(true);
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [authToken, activeMembership, fetchKitchenWorkspace]);

  const { queueItems: offlineQueueItems } = useOfflineSyncQueue({
    tenantId: activeMembership?.tenantId || null,
    authToken,
    onFlushed: async (syncedCount) => {
      setNoticeMsg(
        `Conexión restablecida: se sincronizaron ${syncedCount} ${
          syncedCount === 1 ? 'cambio pendiente' : 'cambios pendientes'
        } de cocina.`,
      );
      await fetchKitchenWorkspace(true);
    },
  });

  useWebSocketRoom({
    mode: 'staff',
    authToken,
    tenantId: activeMembership?.tenantId || null,
    scope: 'tenant',
    onEvent: (event, payload) => {
      if (event === 'ws:ready') {
        if ((payload as { reconnected?: boolean } | null)?.reconnected) {
          void fetchKitchenWorkspace(true);
        }
        return;
      }
      if (event === 'table:moved') {
        void fetchKitchenWorkspace(true);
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
        if (
          soundEnabled &&
          (event === 'order:created' ||
            (event === 'order:status_changed' && ord.status === 'Accepted'))
        ) {
          playKitchenChime();
        }
        if (
          autoPrintEnabled &&
          ord.status === 'Accepted' &&
          !printedOrderIdsRef.current.has(ord.id)
        ) {
          printedOrderIdsRef.current.add(ord.id);
          void dispatchStationTicket(ord, true);
        }
      }
      if (
        event === 'table:reset' ||
        event === 'tenant:printer_updated' ||
        event === 'tenant:updated' ||
        event === 'tenant:subscription_updated'
      ) {
        void fetchKitchenWorkspace(true);
      }
    },
  });

  const mergedOrders = useMemo(
    () =>
      activeMembership
        ? mergeOfflineQueueIntoOrders(orders, activeMembership.tenantId)
        : orders,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orders, activeMembership, offlineQueueItems],
  );

  const activeSessionOrders = useMemo(
    () =>
      mergedOrders.filter(
        (o) =>
          o.id < 0 ||
          o.qrSessionId.startsWith('offline-sess-') ||
          !openQrSessionIds ||
          openQrSessionIds.has(o.qrSessionId),
      ),
    [mergedOrders, openQrSessionIds],
  );

  if (!authToken || !authUser) {
    return (
      <RestaurantLoginGate
        title="Monitor Cocina & Barra"
        subtitle="Ingresá con una cuenta de Cocina o Administrador del restaurante para recibir comandas en tiempo real."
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
      <div className="min-h-screen bg-[#090d16] flex flex-col items-center justify-center p-4 text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/95 p-6 text-center shadow-2xl">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-800 bg-slate-950 text-slate-300">
            <ChefHat className="h-6 w-6" />
          </div>
          <h1 className="mt-3 font-display text-lg font-extrabold text-white">
            Sin acceso a Cocina y Barra
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Tu cuenta <strong className="font-mono text-xs text-slate-200">{authUser.email}</strong>{' '}
            no tiene perfil de Cocina o Administración asignado.
          </p>
          <div className="mt-5 flex gap-2">
            <a
              href="/waiter"
              className="flex-1 rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:bg-slate-800"
            >
              Ir a App Mozos
            </a>
            <button
              type="button"
              onClick={onLogout}
              className="flex-1 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-600"
            >
              Cambiar cuenta
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (
    entitlements &&
    (entitlements.isSubscriptionBlocked || !entitlements.plan.featuresJson.kitchenKds)
  ) {
    return (
      <div className="min-h-screen bg-[#090d16] flex flex-col items-center justify-center p-4 text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-slate-900/95 p-6 text-center shadow-2xl">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-400">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="mt-3 font-display text-lg font-extrabold text-white">
            {entitlements.isSubscriptionBlocked
              ? 'Suscripción pendiente'
              : 'Monitor de Cocina y Barra disponible desde Plan Pro'}
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            {entitlements.isSubscriptionBlocked
              ? entitlements.blockReason ||
                'Tu suscripción no está activa. Regularizala desde el Panel Admin.'
              : `El Monitor de Cocina y Barra (/kitchen) está disponible desde Plan Pro. Tu plan actual (${entitlements.plan.name}) gestiona los pedidos QR desde Administración.`}
          </p>
          <div className="mt-5 flex gap-2">
            <a
              href={`/admin?tenantId=${activeMembership.tenantId}`}
              className="flex-1 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
            >
              Ir a Panel Admin
            </a>
            <button
              type="button"
              onClick={onLogout}
              className="flex-1 rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:bg-slate-800"
            >
              Salir
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleTransitionOrder = async (orderId: number, status: OrderStatus) => {
    setBusyOrderId(orderId);
    setErrorMsg(null);
    const enqueueOfflineKdsTransition = () => {
      enqueueOfflineOp({
        tenantId: activeMembership.tenantId,
        kind: 'order_status',
        label: `Cocina · Comanda #${orderId} → ${ORDER_STATUS_META[status]?.label || status}`,
        payload: {
          orderId,
          targetStatus: status,
        },
      });
      setOrders((prev) => {
        const next = prev.map((o) =>
          o.id === orderId ? { ...o, status, updatedAt: new Date().toISOString() } : o,
        );
        const key = workspaceCacheKey(activeMembership.tenantId);
        const cached = readOfflineCache<Record<string, unknown>>(key);
        if (cached?.data) {
          saveOfflineCache(key, { ...cached.data, orders: next });
        }
        return next;
      });
      setNoticeMsg(
        `Sin internet: comanda #${orderId} marcada "${ORDER_STATUS_META[status]?.label || status}" en cola local.`,
      );
    };

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        enqueueOfflineKdsTransition();
        return;
      }

      const res = await fetch(`/api/staff/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ tenantId: activeMembership.tenantId, status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo actualizar la comanda.');
      setOrders((prev) => prev.map((o) => (o.id === orderId ? data.order : o)));
    } catch (err) {
      if (isNetworkOfflineError(err)) {
        enqueueOfflineKdsTransition();
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Error actualizando comanda.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleLinkUsbPrinter = async () => {
    setErrorMsg(null);
    try {
      const testBytes = buildKitchenTicketEscPos({
        tenantName: tenant?.name || activeMembership.tenantName,
        station: 'kitchen',
        orderId: 0,
        tableCode: 'TEST-USB',
        createdAt: new Date().toISOString(),
        items: [
          {
            id: 'test-1',
            productId: 0,
            productName: 'Vinculacion USB Exitosa',
            station: 'kitchen',
            unitPriceCents: 0,
            variantName: null,
            modifiersSummary: [],
            quantity: 1,
            lineTotalCents: 0,
            notes: '',
          },
        ],
        paperWidthMm: tenant?.printerConfigJson?.paperWidthMm || 80,
      });
      const res = await sendEscPosOverWebSerial(testBytes, true);
      setPrintNotice(
        res.printed
          ? 'Impresora térmica USB vinculada y probada correctamente.'
          : res.reason || 'No se vinculó impresora USB.',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error vinculando impresora USB.');
    }
  };

  const newCount = activeSessionOrders.filter(
    (o) => o.status === 'Received' || o.status === 'Accepted',
  ).length;
  const prepCount = activeSessionOrders.filter((o) => o.status === 'InPreparation').length;
  const readyCount = activeSessionOrders.filter((o) => o.status === 'Ready').length;

  const visibleOrders = activeSessionOrders
    .filter((o) => {
      if (filter === 'active') return ['Received', 'Accepted', 'InPreparation'].includes(o.status);
      if (filter === 'new') return o.status === 'Received' || o.status === 'Accepted';
      return o.status === filter;
    })
    .filter((o) => {
      if (stationFilter === 'all') return true;
      return o.itemsJson.some((it) => (it.station || 'kitchen') === stationFilter);
    })
    .sort((a, b) => a.id - b.id);

  return (
    <div className="min-h-screen bg-[#070B12] text-slate-100 flex flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#061B36]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <a href="/" title="Portal SIBERICA" className="shrink-0">
              <SibericaLogoMark size={36} />
            </a>
            <div className="min-w-0">
              {kitchenMemberships.length > 1 ? (
                <select
                  value={activeMembership.tenantId}
                  onChange={(e) => setSelectedTenantId(Number(e.target.value))}
                  className="rounded-xl border border-slate-700 bg-slate-800 px-2.5 py-1 text-sm font-bold text-white"
                >
                  {kitchenMemberships.map((m) => (
                    <option key={m.id} value={m.tenantId}>
                      {m.tenantName}
                    </option>
                  ))}
                </select>
              ) : (
                <h1 className="truncate font-display text-base font-extrabold text-white">
                  Cocina · {tenant?.name || activeMembership.tenantName}
                </h1>
              )}
              <p className="truncate text-xs text-slate-400">
                {ROLE_LABELS[activeMembership.role]} · {authUser.email} · v
                {tenant?.appVersion || entitlements?.appVersion || entitlements?.systemVersion || '1.0.0'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Status tabs */}
            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1">
              {(
                [
                  { id: 'active', label: `Activas (${newCount + prepCount})` },
                  { id: 'new', label: `Nuevas (${newCount})` },
                  { id: 'InPreparation', label: `En Fuego (${prepCount})` },
                  { id: 'Ready', label: `Listas (${readyCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    filter === tab.id
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Station filter */}
            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1">
              {(
                [
                  { id: 'all', label: 'Todo' },
                  { id: 'kitchen', label: 'Cocina' },
                  { id: 'bar', label: 'Barra' },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStationFilter(st.id)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    stationFilter === st.id
                      ? 'bg-blue-700 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAutoPrintEnabled((p) => !p)}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors ${
                autoPrintEnabled
                  ? 'border-emerald-600/80 bg-emerald-950/60 text-emerald-300'
                  : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
              title="Auto-imprimir comandas de cocina cuando el mozo acepta el pedido"
            >
              <Printer className="h-3.5 w-3.5" />
              <span className="hidden md:inline">
                {autoPrintEnabled ? 'Auto-Print ON' : 'Auto-Print OFF'}
              </span>
            </button>

            {serialSupported && (
              <button
                type="button"
                onClick={() => void handleLinkUsbPrinter()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-2.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700"
                title="Vincular impresora térmica USB"
              >
                <Usb className="h-3.5 w-3.5 text-sky-400" />
                <span className="hidden lg:inline">Vincular USB</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-2.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700"
              title="Sonido de nuevas comandas"
            >
              {soundEnabled ? (
                <Volume2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <VolumeX className="h-4 w-4 text-slate-400" />
              )}
              <span className="hidden sm:inline">{soundEnabled ? 'Audio' : 'Silencio'}</span>
            </button>

            <PWAInstallButton compact />

            {onSwitchSession && entitlements?.plan?.featuresJson?.staffPinAntifraud && (
              <QuickPinSwitchButton
                darkSurface
                authToken={authToken}
                tenantId={activeMembership.tenantId}
                currentEmail={authUser.email}
                currentRoleLabel={ROLE_LABELS[activeMembership.role]}
                onSwitchSession={(tok, usr, mems, switched) => {
                  onSwitchSession(tok, usr, mems);
                  if (switched) {
                    setNoticeMsg(
                      `Operador cambiado a ${usr.displayName || usr.email} (${ROLE_LABELS[switched.role]}).`,
                    );
                  }
                }}
              />
            )}

            <button
              type="button"
              onClick={() => setChangePwdOpen(true)}
              className="inline-flex min-h-[38px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 px-2.5 text-slate-200 transition-colors hover:bg-slate-700"
              title="Cambiar mi contraseña"
            >
              <KeyRound className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => void fetchKitchenWorkspace(false)}
              className="inline-flex min-h-[38px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 px-2.5 text-slate-200 transition-colors hover:bg-slate-700"
              title="Actualizar comandas"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>
      </header>

      <DemoSandboxBanner
        darkSurface
        tenantId={activeMembership.tenantId}
        tenantSlug={tenant?.slug}
        activeApp="kitchen"
        demoQrToken={cachedDemoQrToken}
      />

      <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 space-y-5">
        <SystemVersionBanner
          darkSurface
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
        {errorMsg && <InlineErrorAlert message={errorMsg} dark onClear={() => setErrorMsg(null)} />}
        {noticeMsg && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-950/60 px-4 py-2.5 text-xs font-medium text-amber-200">
            <span>{noticeMsg}</span>
            <button
              type="button"
              onClick={() => setNoticeMsg(null)}
              className="rounded-lg p-1 hover:bg-amber-900/70"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        {printNotice && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-blue-700/70 bg-blue-950/70 px-4 py-2.5 text-xs font-medium text-sky-200">
            <span>{printNotice}</span>
            <button
              type="button"
              onClick={() => setPrintNotice(null)}
              className="rounded-lg p-1 hover:bg-blue-900"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {visibleOrders.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/50 p-14 text-center">
            <ChefHat className="mx-auto h-10 w-10 text-slate-600" />
            <h2 className="mt-3 font-display text-base font-bold text-slate-200">
              Sin comandas en esta vista
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Las comandas enviadas desde las mesas QR o cargadas por el mozo aparecerán aquí
              automáticamente en tiempo real.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visibleOrders.map((ord) => {
              const meta = ORDER_STATUS_META[ord.status] || ORDER_STATUS_META.Accepted;
              const elapsedMin = Math.max(
                0,
                Math.floor((nowMs - new Date(ord.createdAt).getTime()) / 60_000),
              );
              const isLate = elapsedMin >= 20 && ord.status !== 'Ready';

              const displayItems =
                stationFilter === 'all'
                  ? ord.itemsJson
                  : ord.itemsJson.filter((it) => (it.station || 'kitchen') === stationFilter);

              return (
                <article
                  key={ord.id}
                  className={`flex flex-col justify-between rounded-2xl border p-5 transition-colors ${
                    isLate
                      ? 'border-red-500/80 bg-[#101724] shadow-[0_0_0_1px_rgba(239,68,68,0.22)]'
                      : ord.status === 'InPreparation'
                        ? 'border-amber-500/60 bg-[#101724]'
                        : 'border-slate-800 bg-[#101724]'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3 border-b border-slate-800/90 pb-3.5">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-lg font-extrabold text-white">
                            {ord.tableCode === 'MOSTRADOR' ||
                            ord.tableCode === 'DELIVERY' ||
                            ord.tableCode === 'RETIRO' ||
                            ord.tableCode === 'PEDIDOSYA' ||
                            ord.tableCode === 'RAPPI'
                              ? ord.tableCode
                              : `Mesa ${ord.tableCode}`}
                          </span>
                          {ord.orderChannel && ord.orderChannel !== 'dine_in' && (
                            <span className="rounded-md bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-amber-300 border border-amber-500/30">
                              {ord.orderChannel}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
                          Comanda #{ord.id} ·{' '}
                          {new Date(ord.createdAt).toLocaleTimeString('es-AR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                          {ord.deliveryCustomerName ? ` · ${ord.deliveryCustomerName}` : ''}
                        </p>
                        {ord.deliveryAddress && (
                          <p className="mt-0.5 text-[11px] font-medium text-sky-300">
                            {ord.deliveryAddress}
                          </p>
                        )}
                      </div>
                      <div className="text-right">
                        <span
                          className={`inline-block rounded-lg border px-2.5 py-0.5 text-xs font-semibold ${meta.bgClass} ${meta.textClass}`}
                        >
                          {meta.label}
                        </span>
                        <p
                          className={`mt-1.5 flex items-center justify-end gap-1 font-mono text-xs font-bold tabular-nums ${
                            isLate ? 'text-red-400' : 'text-slate-400'
                          }`}
                        >
                          <Clock className="h-3.5 w-3.5" />
                          {elapsedMin} min {isLate ? '(Demorado)' : ''}
                        </p>
                      </div>
                    </div>

                    <ul className="mt-3.5 space-y-2 text-sm">
                      {displayItems.map((it) => (
                        <li
                          key={it.id}
                          className="rounded-xl border border-slate-800/90 bg-slate-950/75 px-3.5 py-2.5"
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <div className="flex items-baseline gap-2">
                              <span className="font-mono text-base font-extrabold text-amber-400 tabular-nums">
                                {it.quantity}×
                              </span>
                              <span className="font-bold text-white">{it.productName}</span>
                            </div>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              {it.station === 'bar' ? 'Barra' : 'Cocina'}
                            </span>
                          </div>
                          {it.variantName && (
                            <p className="mt-0.5 text-xs text-slate-400">
                              Variante: {it.variantName}
                            </p>
                          )}
                          {it.modifiersSummary.length > 0 && (
                            <p className="mt-0.5 text-xs text-sky-300">
                              + {it.modifiersSummary.join(', ')}
                            </p>
                          )}
                          {Array.isArray(it.comboSummary) && it.comboSummary.length > 0 && (
                            <p className="mt-0.5 text-xs font-medium text-amber-300">
                              Combo: {it.comboSummary.join(' · ')}
                            </p>
                          )}
                          {it.notes && (
                            <p className="mt-1.5 rounded-lg bg-amber-950/80 px-2.5 py-1 text-xs font-semibold text-amber-200">
                              Nota plato: {it.notes}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>

                    {ord.customerNotes && (
                      <div className="mt-3 rounded-xl border border-amber-700/50 bg-amber-950/40 px-3 py-2 text-xs font-medium text-amber-200">
                        Observación mesa: {ord.customerNotes}
                      </div>
                    )}
                  </div>

                  <div className="mt-4 pt-3.5 border-t border-slate-800/90 space-y-2">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void dispatchStationTicket(
                            ord,
                            false,
                            stationFilter === 'all' ? undefined : stationFilter,
                          )
                        }
                        className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700"
                        title="Imprimir comanda térmica de cocina"
                      >
                        <Printer className="h-3.5 w-3.5 text-sky-400" />
                        Comanda
                      </button>

                      {(ord.status === 'Received' || ord.status === 'Accepted') && (
                        <button
                          type="button"
                          disabled={busyOrderId === ord.id || ord.status !== 'Accepted'}
                          onClick={() => void handleTransitionOrder(ord.id, 'InPreparation')}
                          title={
                            ord.status !== 'Accepted'
                              ? 'El mozo debe aceptar el pedido antes de iniciar la preparación'
                              : 'Comenzar preparación en cocina'
                          }
                          className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
                            ord.status === 'Accepted'
                              ? 'bg-amber-600 text-white hover:bg-amber-500 disabled:opacity-50'
                              : 'cursor-not-allowed border border-slate-700 bg-slate-800/70 text-slate-400'
                          }`}
                        >
                          <Flame className="h-4 w-4" />
                          Iniciar Preparación
                        </button>
                      )}

                      {ord.status === 'InPreparation' && (
                        <button
                          type="button"
                          disabled={busyOrderId === ord.id}
                          onClick={() => void handleTransitionOrder(ord.id, 'Ready')}
                          className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Marcar Listo
                        </button>
                      )}
                    </div>

                    {ord.status === 'Received' && (
                      <p className="rounded-xl border border-amber-800/60 bg-amber-950/50 px-2.5 py-1.5 text-center text-[11px] font-semibold text-amber-200">
                        Esperando que el mozo acepte el pedido en Salón
                      </p>
                    )}

                    {ord.status === 'Ready' && (
                      <p className="text-center text-xs font-semibold text-emerald-400">
                        Esperando retiro de mozo en pase
                      </p>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* THERMAL BROWSER FALLBACK TICKET PREVIEW MODAL */}
      {previewTicketText && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-sm font-extrabold">Vista Comanda Térmica</h3>
              <button
                type="button"
                onClick={() => setPreviewTicketText(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <pre className="max-h-96 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-slate-800">
              {previewTicketText}
            </pre>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPreviewTicketText(null)}
                className="flex-1 rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 rounded-xl bg-blue-700 py-2.5 text-xs font-bold text-white hover:bg-blue-800"
              >
                Imprimir Navegador
              </button>
            </div>
          </div>
        </div>
      )}

      <ChangePasswordModal
        isOpen={changePwdOpen}
        onClose={() => setChangePwdOpen(false)}
        authToken={authToken}
        userEmail={authUser.email}
      />
    </div>
  );
}
