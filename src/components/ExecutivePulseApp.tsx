import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChefHat,
  Clock,
  Copy,
  Crown,
  ExternalLink,
  Lock,
  LogOut,
  MessageCircle,
  Package,
  RefreshCw,
  ShieldAlert,
  ShoppingCart,
  Star,
  Store,
  TrendingUp,
  Utensils,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWebSocketRoom } from '../hooks/useWebSocketRoom.ts';
import {
  formatARS,
  ORDER_STATUS_META,
  type AuthUserSummary,
  type ExecutivePulseSnapshot,
  type MembershipSummary,
} from '../types.ts';
import { buildWhatsAppUrl } from '../utils/whatsappLink.ts';
import { InlineErrorAlert, useErrorReporter } from './ErrorReporterProvider.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { RestaurantLoginGate } from './RestaurantLoginGate.tsx';
import { SibericaLogoMark } from './SibericaLogo.tsx';

interface ExecutivePulseAppProps {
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
    switched?: MembershipSummary,
  ) => void;
}

type PulseSection = 'live' | 'cash' | 'alerts' | 'stock';

const PULSE_WS_EVENTS = new Set([
  'ws:ready',
  'order:created',
  'order:updated',
  'order:status_changed',
  'table:updated',
  'table:status_changed',
  'table:reset',
  'table_request:created',
  'table_request:resolved',
  'cash:updated',
  'qr_payment:approved',
  'menu:updated',
  'antifraud:alert',
  'feedback:created',
  'feedback:updated',
]);

function buildShareWhatsAppHref(phone: string, text: string): string {
  const direct = buildWhatsAppUrl(phone, text);
  if (direct) return direct;
  return `https://wa.me/?text=${encodeURIComponent(text.trim())}`;
}

function formatTimeAR(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('es-AR', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/Argentina/Buenos_Aires',
    });
  } catch {
    return '';
  }
}

export function ExecutivePulseApp({
  initialTenantId,
  authToken,
  authUser,
  memberships,
  authError,
  onLogin,
  onLogout,
  onSwitchSession,
}: ExecutivePulseAppProps) {
  const adminMemberships = useMemo(
    () => memberships.filter((m) => m.role === 'restaurant_admin'),
    [memberships],
  );

  const [selectedTenantId, setSelectedTenantId] = useState<number | null>(() => {
    if (initialTenantId && adminMemberships.some((m) => m.tenantId === initialTenantId)) {
      return initialTenantId;
    }
    return adminMemberships[0]?.tenantId ?? null;
  });

  useEffect(() => {
    if (initialTenantId && adminMemberships.some((m) => m.tenantId === initialTenantId)) {
      setSelectedTenantId(initialTenantId);
      return;
    }
    if (
      !selectedTenantId ||
      !adminMemberships.some((m) => m.tenantId === selectedTenantId)
    ) {
      setSelectedTenantId(adminMemberships[0]?.tenantId ?? null);
    }
  }, [adminMemberships, initialTenantId, selectedTenantId]);

  const activeMembership = useMemo(
    () => adminMemberships.find((m) => m.tenantId === selectedTenantId) || null,
    [adminMemberships, selectedTenantId],
  );

  const { setReporterContext } = useErrorReporter();
  useEffect(() => {
    if (activeMembership && authToken) {
      setReporterContext({
        sourceApp: 'admin',
        tenantId: activeMembership.tenantId,
        tenantName: activeMembership.tenantName,
        authToken,
        qrSessionId: null,
      });
    }
  }, [activeMembership, authToken, setReporterContext]);

  const [activeSection, setActiveSection] = useState<PulseSection>('live');
  const [selectedBranchId, setSelectedBranchId] = useState<number | null>(null);
  const [snapshot, setSnapshot] = useState<ExecutivePulseSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [planRestrictedMsg, setPlanRestrictedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [livePulseTick, setLivePulseTick] = useState<string>('');
  const [ownerWaPhone, setOwnerWaPhone] = useState('');
  const [copiedKey, setCopiedKey] = useState<'summary' | 'shopping' | null>(null);
  const debounceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setSelectedBranchId(null);
    setSnapshot(null);
    setPlanRestrictedMsg(null);
    setErrorMsg(null);
    if (activeMembership && typeof window !== 'undefined') {
      try {
        const savedPhone = window.localStorage.getItem(
          `siberica_owner_wa_phone_${activeMembership.tenantId}`,
        );
        setOwnerWaPhone(savedPhone || '');
      } catch {
        setOwnerWaPhone('');
      }
    }
  }, [activeMembership?.tenantId]);

  const handlePhoneChange = (nextPhone: string) => {
    setOwnerWaPhone(nextPhone);
    if (activeMembership && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          `siberica_owner_wa_phone_${activeMembership.tenantId}`,
          nextPhone,
        );
      } catch {
        // Ignore storage quota errors
      }
    }
  };

  const loadPulse = useCallback(
    async (silent = false) => {
      if (!authToken || !activeMembership) return;
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const params = new URLSearchParams({
          tenantId: String(activeMembership.tenantId),
        });
        if (selectedBranchId) {
          params.set('branchId', String(selectedBranchId));
        }
        const res = await fetch(`/api/admin/executive-pulse?${params.toString()}`, {
          headers: {
            Authorization: `Bearer ${authToken}`,
            'x-tenant-id': String(activeMembership.tenantId),
          },
        });
        const data = await res.json();
        if (
          res.status === 403 &&
          (data?.code === 'PLAN_UPGRADE_REQUIRED' ||
            data?.code === 'SUBSCRIPTION_BLOCKED' ||
            data?.code === 'PLAN_RESTRICTION')
        ) {
          setSnapshot(null);
          setPlanRestrictedMsg(
            data.error ||
              'Pulso Móvil Ejecutivo (/pulso) y el Resumen Nocturno por WhatsApp son exclusivos del Plan Enterprise.',
          );
          setErrorMsg(null);
          return;
        }
        if (!res.ok) {
          throw new Error(data?.error || 'No se pudo actualizar Pulso Ejecutivo.');
        }
        setPlanRestrictedMsg(null);
        setErrorMsg(null);
        setSnapshot(data.snapshot as ExecutivePulseSnapshot);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Error cargando Pulso Ejecutivo.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeMembership, authToken, selectedBranchId],
  );

  useEffect(() => {
    void loadPulse(false);
  }, [loadPulse]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  useWebSocketRoom({
    mode: 'staff',
    scope: 'tenant',
    authToken,
    tenantId: activeMembership?.tenantId || null,
    onEvent: (event) => {
      if (!PULSE_WS_EVENTS.has(event)) return;
      const nowLabel = new Date().toLocaleTimeString('es-AR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      setLivePulseTick(nowLabel);
      if (event === 'ws:ready') return;
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void loadPulse(true);
      }, 350);
    },
  });

  const handleCopyText = async (text: string, target: 'summary' | 'shopping') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(target);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === target ? null : prev));
      }, 2200);
    } catch {
      setErrorMsg('No se pudo copiar al portapapeles en este navegador.');
    }
  };

  if (!authToken || !authUser) {
    return (
      <RestaurantLoginGate
        title="Pulso Móvil Ejecutivo"
        subtitle="Ingresá con tu cuenta de Administrador para monitorear ventas, caja real, alertas antifraude y generar el Resumen Nocturno desde el celular."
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
      <div className="min-h-screen bg-[#F3F6FA] flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-[#DCE5F0] bg-white p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-[#061B36]">
            <Store className="h-6 w-6" />
          </div>
          <div>
            <h1 className="font-display text-lg font-extrabold text-[#061B36]">
              Acceso exclusivo para Dueños / Administradores
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Tu cuenta <strong className="font-mono text-xs">{authUser.email}</strong> no tiene
              permisos de <span className="font-semibold">Administrador del Local</span>.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <a
              href="/waiter"
              className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-[#DCE5F0] bg-white px-4 text-xs font-bold text-[#061B36] hover:bg-slate-50"
            >
              Ir a App Mozos
            </a>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-[#061B36] px-4 text-xs font-bold text-white hover:bg-slate-800"
            >
              Cerrar sesión
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (planRestrictedMsg) {
    return (
      <div className="min-h-screen bg-[#F3F6FA] text-[#061B36] flex flex-col">
        <header className="sticky top-0 z-30 border-b border-[#DCE5F0] bg-white/95 backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-3 px-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <SibericaLogoMark size={28} />
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-extrabold text-[#061B36]">
                  Pulso Móvil
                </p>
                <p className="truncate text-[11px] text-slate-500">{activeMembership.tenantName}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                Salir
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-lg flex-1 items-center justify-center p-4">
          <div className="w-full rounded-2xl border border-amber-200 bg-white p-6 sm:p-8 text-center space-y-5">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-700 border border-amber-200">
              <Lock className="h-6 w-6" />
            </div>
            <div className="space-y-2">
              <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-amber-700">
                Exclusivo Plan Enterprise
              </p>
              <h1 className="font-display text-xl font-extrabold tracking-tight text-[#061B36]">
                Pulso Móvil Ejecutivo &amp; Resumen Nocturno WhatsApp
              </h1>
              <p className="text-sm leading-relaxed text-slate-600">{planRestrictedMsg}</p>
            </div>

            <div className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-4 text-left space-y-2 text-xs text-slate-700">
              <p className="font-bold text-[#061B36]">Qué desbloquea Plan Enterprise:</p>
              <p>• App móvil instalable en tu celular con salón, cocina y caja en vivo.</p>
              <p>• Resumen Nocturno Ejecutivo en 1 clic listo para enviar por WhatsApp.</p>
              <p>• Ventas hoy vs. el mismo día de la semana pasada, alertas antifraude y lista de compras.</p>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <a
                href={`/admin?tenantId=${activeMembership.tenantId}&tab=subscription`}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white hover:bg-blue-800"
              >
                <Crown className="h-4 w-4" />
                Actualizar a Enterprise
              </a>
              <a
                href={`/admin?tenantId=${activeMembership.tenantId}`}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Volver a Admin
              </a>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const alertsTotalCount =
    (snapshot?.antifraudAlerts.length || 0) + (snapshot?.reputationAlerts.length || 0);
  const lowStockCount = snapshot?.lowStockItems.length || 0;
  const kitchenActiveCount =
    (snapshot?.realtime.kitchenQueuedCount || 0) +
    (snapshot?.realtime.kitchenInPrepCount || 0) +
    (snapshot?.realtime.kitchenReadyCount || 0);
  const deltaPositive = (snapshot?.salesComparison.deltaCents || 0) >= 0;

  const shoppingListText = snapshot
    ? [
        `*COMPRAS PARA MAÑANA · ${snapshot.tenant.name}*`,
        ...snapshot.lowStockItems.map(
          (st) =>
            `• ${st.productName}: ${
              st.isOutOfStock
                ? 'AGOTADO (0 u.)'
                : `${st.currentUnits} u. (mín ${st.minUnits} u.)`
            }`,
        ),
      ].join('\n')
    : '';

  const renderLiveSection = () => {
    if (!snapshot) return null;
    const { salesComparison, realtime, recentOrders } = snapshot;
    return (
      <div className="space-y-4">
        {/* VENTAS VS SEMANA PASADA */}
        <section className="rounded-2xl border border-[#DCE5F0] bg-white p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Facturación del Día
              </p>
              <p className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold tracking-tight text-[#061B36] tabular-nums">
                {formatARS(salesComparison.todayRevenueCents)}
              </p>
            </div>
            <div
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-xs font-bold tabular-nums ${
                salesComparison.lastWeekSameDayRevenueCents === 0
                  ? 'border-[#DCE5F0] bg-slate-50 text-slate-600'
                  : deltaPositive
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-red-200 bg-red-50 text-red-800'
              }`}
            >
              {salesComparison.lastWeekSameDayRevenueCents > 0 &&
                (deltaPositive ? (
                  <ArrowUpRight className="h-3.5 w-3.5" />
                ) : (
                  <ArrowDownRight className="h-3.5 w-3.5" />
                ))}
              {salesComparison.lastWeekSameDayRevenueCents > 0
                ? `${deltaPositive ? '+' : ''}${salesComparison.deltaPercent}%`
                : 'Sin base'}
            </div>
          </div>

          <div className="grid grid-cols-3 divide-x divide-[#DCE5F0] border-t border-[#DCE5F0] pt-3 text-xs">
            <div className="pr-2">
              <p className="text-[11px] text-slate-500">Pedidos hoy</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-[#061B36] tabular-nums">
                {salesComparison.todayOrdersCount}
              </p>
            </div>
            <div className="px-2">
              <p className="text-[11px] text-slate-500">Ticket prom.</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-[#061B36] tabular-nums">
                {formatARS(salesComparison.todayAverageTicketCents)}
              </p>
            </div>
            <div className="pl-2">
              <p className="truncate text-[11px] text-slate-500">
                {salesComparison.lastWeekDayLabel}
              </p>
              <p className="mt-0.5 font-mono text-sm font-bold text-slate-700 tabular-nums">
                {formatARS(salesComparison.lastWeekSameDayRevenueCents)}
              </p>
            </div>
          </div>

          {realtime.unpaidOrdersCount > 0 && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs">
              <span className="font-semibold text-amber-900">
                Pendiente de cobro en mesas ({realtime.unpaidOrdersCount})
              </span>
              <span className="font-mono font-extrabold text-amber-950 tabular-nums">
                {formatARS(realtime.unpaidTotalCents)}
              </span>
            </div>
          )}
        </section>

        {/* SALÓN Y COCINA EN VIVO */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <section className="rounded-2xl border border-[#DCE5F0] bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-sm font-bold text-[#061B36]">
                <Utensils className="h-4 w-4 text-blue-700" />
                Salón en Vivo
              </h2>
              <span className="font-mono text-xs font-bold text-blue-700 tabular-nums">
                {realtime.occupancyRatePct}% ocupado
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-2.5">
                <p className="text-[11px] text-slate-500">Ocupadas</p>
                <p className="mt-0.5 font-mono text-base font-extrabold text-[#061B36] tabular-nums">
                  {realtime.occupiedTables}/{realtime.totalTables}
                </p>
              </div>
              <div
                className={`rounded-xl border p-2.5 ${
                  realtime.attentionTables > 0 || realtime.pendingTableRequests > 0
                    ? 'border-amber-200 bg-amber-50'
                    : 'border-[#DCE5F0] bg-[#F8FAFC]'
                }`}
              >
                <p className="text-[11px] text-slate-600">Llamados activos</p>
                <p className="mt-0.5 font-mono text-base font-extrabold text-amber-900 tabular-nums">
                  {realtime.pendingTableRequests}
                </p>
              </div>
              <div className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-2.5">
                <p className="text-[11px] text-slate-500">Reservadas</p>
                <p className="mt-0.5 font-mono text-sm font-bold text-slate-800 tabular-nums">
                  {realtime.reservedTables}
                </p>
              </div>
              <div className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-2.5">
                <p className="text-[11px] text-slate-500">Libres</p>
                <p className="mt-0.5 font-mono text-sm font-bold text-emerald-700 tabular-nums">
                  {realtime.availableTables}
                </p>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-[#DCE5F0] bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-sm font-bold text-[#061B36]">
                <ChefHat className="h-4 w-4 text-amber-600" />
                Cocina &amp; Barra
              </h2>
              <span className="font-mono text-xs font-bold text-slate-600 tabular-nums">
                {kitchenActiveCount} en curso
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-2.5">
                <p className="text-[11px] text-slate-500">En cola</p>
                <p className="mt-0.5 font-mono text-base font-extrabold text-[#061B36] tabular-nums">
                  {realtime.kitchenQueuedCount}
                </p>
              </div>
              <div className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-2.5">
                <p className="text-[11px] text-slate-500">Preparando</p>
                <p className="mt-0.5 font-mono text-base font-extrabold text-blue-700 tabular-nums">
                  {realtime.kitchenInPrepCount}
                </p>
              </div>
              <div className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-2.5">
                <p className="text-[11px] text-slate-500">Listos p/ retirar</p>
                <p className="mt-0.5 font-mono text-sm font-bold text-emerald-700 tabular-nums">
                  {realtime.kitchenReadyCount}
                </p>
              </div>
              <div
                className={`rounded-xl border p-2.5 ${
                  realtime.delayedOrdersCount > 0
                    ? 'border-red-200 bg-red-50'
                    : 'border-[#DCE5F0] bg-[#F8FAFC]'
                }`}
              >
                <p className="text-[11px] text-slate-600">Demorados (&gt;20m)</p>
                <p
                  className={`mt-0.5 font-mono text-sm font-extrabold tabular-nums ${
                    realtime.delayedOrdersCount > 0 ? 'text-red-700' : 'text-slate-800'
                  }`}
                >
                  {realtime.delayedOrdersCount}
                </p>
              </div>
            </div>
          </section>
        </div>

        {/* ÚLTIMOS PEDIDOS */}
        <section className="rounded-2xl border border-[#DCE5F0] bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#DCE5F0] px-4 py-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Últimos Pedidos ({recentOrders.length})
            </h2>
            <span className="font-mono text-[11px] text-slate-400">Tiempo real</span>
          </div>
          {recentOrders.length === 0 ? (
            <p className="p-5 text-center text-xs text-slate-500">
              Todavía no hay pedidos registrados hoy en esta vista.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentOrders.slice(0, 6).map((ord) => (
                <div
                  key={ord.id}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-[#061B36]">#{ord.id}</span>
                      <span className="truncate font-semibold text-slate-800">
                        {ord.tableCode === 'MOSTRADOR' ? 'Mostrador' : `Mesa ${ord.tableCode}`}
                      </span>
                      <span className="rounded-md border border-[#DCE5F0] bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        {ORDER_STATUS_META[ord.status]?.label || ord.status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {ord.itemsCount} {ord.itemsCount === 1 ? 'ítem' : 'ítems'} ·{' '}
                      {formatTimeAR(ord.createdAt)} hs ·{' '}
                      {ord.paymentStatus === 'paid' ? 'Cobrado' : 'Pendiente cobro'}
                    </p>
                  </div>
                  <span className="font-mono text-sm font-bold text-[#061B36] tabular-nums shrink-0">
                    {formatARS(ord.totalCents)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  };

  const renderCashSection = () => {
    if (!snapshot) return null;
    const { cashSummary, paymentBreakdownToday, whatsappSummaryText } = snapshot;
    const whatsappHref = buildShareWhatsAppHref(ownerWaPhone, whatsappSummaryText);
    const closed = cashSummary.latestClosedRegister;

    return (
      <div className="space-y-4">
        {/* RESUMEN NOCTURNO EJECUTIVO EN 30 SEGUNDOS -> WHATSAPP */}
        <section className="rounded-2xl border border-[#061B36]/20 bg-white p-4 sm:p-5 space-y-3.5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-blue-700">
                Resumen Nocturno en 30 Segundos
              </p>
              <h2 className="mt-0.5 font-display text-base font-extrabold text-[#061B36]">
                Enviar reporte ejecutivo al WhatsApp del Dueño
              </h2>
            </div>
            <MessageCircle className="h-5 w-5 shrink-0 text-emerald-600" />
          </div>

          <label className="block text-xs font-semibold text-slate-700">
            WhatsApp del dueño (opcional, si lo dejás vacío elegís el contacto al abrir)
            <input
              type="tel"
              value={ownerWaPhone}
              onChange={(e) => handlePhoneChange(e.target.value)}
              placeholder="Ej: 1155667788"
              className="mt-1.5 w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] px-3.5 py-2.5 font-mono text-sm text-[#061B36] focus:border-blue-700 focus:bg-white focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800"
            >
              <MessageCircle className="h-4 w-4" />
              Enviar por WhatsApp
            </a>
            <button
              type="button"
              onClick={() => void handleCopyText(whatsappSummaryText, 'summary')}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#DCE5F0] bg-white px-4 text-xs font-bold text-[#061B36] hover:bg-slate-50"
            >
              {copiedKey === 'summary' ? (
                <>
                  <Check className="h-4 w-4 text-emerald-700" />
                  Texto copiado
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 text-slate-600" />
                  Copiar resumen
                </>
              )}
            </button>
          </div>

          <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-3.5 font-mono text-[11px] leading-relaxed text-slate-700">
            {whatsappSummaryText}
          </pre>
        </section>

        {/* CAJAS ABIERTAS */}
        <section className="rounded-2xl border border-[#DCE5F0] bg-white p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-[#061B36]">
              <Wallet className="h-4 w-4 text-emerald-700" />
              Cajas Abiertas ({cashSummary.openRegisters.length})
            </h3>
            <span className="font-mono text-[11px] text-slate-500">En curso</span>
          </div>

          {cashSummary.openRegisters.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#DCE5F0] bg-[#F8FAFC] p-4 text-center text-xs text-slate-500">
              No hay turnos de caja abiertos en este momento.
            </p>
          ) : (
            <div className="space-y-2.5">
              {cashSummary.openRegisters.map((reg) => (
                <div
                  key={reg.id}
                  className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-[#061B36]">
                        Caja #{reg.id} · {reg.branchName} ({reg.shiftName})
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Abrió {reg.openedByEmail} · {formatTimeAR(reg.openedAt)} hs
                        {reg.blindDrop ? ' · Arqueo ciego' : ''}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] uppercase tracking-wider text-slate-500">
                        Efectivo esperado
                      </p>
                      <p className="font-mono text-sm font-extrabold text-emerald-800 tabular-nums">
                        {formatARS(reg.expectedCashCents)}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 border-t border-[#DCE5F0] pt-2 text-[11px]">
                    <div>
                      <span className="text-slate-500">Tarjetas</span>
                      <p className="font-mono font-bold text-[#061B36] tabular-nums">
                        {formatARS(reg.cardInCents)}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Transf. / MP</span>
                      <p className="font-mono font-bold text-[#061B36] tabular-nums">
                        {formatARS(reg.transferInCents + reg.mercadoPagoInCents)}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-500">Salidas ef.</span>
                      <p className="font-mono font-bold text-red-700 tabular-nums">
                        -{formatARS(reg.cashExpenseCents)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* ÚLTIMO ARQUEO CERRADO */}
        {closed && (
          <section className="rounded-2xl border border-[#DCE5F0] bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-[#061B36]">
                  Último Cierre · Caja #{closed.id}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {closed.branchName} · {closed.shiftName} · Cerró {closed.closedByEmail} (
                  {formatTimeAR(closed.closedAt)} hs)
                </p>
              </div>
              <span
                className={`rounded-lg border px-2 py-1 font-mono text-xs font-extrabold tabular-nums ${
                  closed.differenceCents === 0
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-red-200 bg-red-50 text-red-800'
                }`}
              >
                Dif: {formatARS(closed.differenceCents)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
              <div className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-2.5">
                <p className="text-[11px] text-slate-500">Efectivo contado</p>
                <p className="mt-0.5 font-mono font-bold text-[#061B36] tabular-nums">
                  {formatARS(closed.declaredCashCents)}
                </p>
              </div>
              <div className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-2.5">
                <p className="text-[11px] text-slate-500">Efectivo esperado</p>
                <p className="mt-0.5 font-mono font-bold text-slate-700 tabular-nums">
                  {formatARS(closed.expectedCashCents)}
                </p>
              </div>
              <div className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-2.5">
                <p className="text-[11px] text-slate-500">Tarjetas</p>
                <p className="mt-0.5 font-mono font-bold text-[#061B36] tabular-nums">
                  {formatARS(closed.cardTotalCents)}
                </p>
              </div>
              <div className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-2.5">
                <p className="text-[11px] text-slate-500">Transf. + MP</p>
                <p className="mt-0.5 font-mono font-bold text-[#061B36] tabular-nums">
                  {formatARS(closed.digitalTotalCents)}
                </p>
              </div>
            </div>
          </section>
        )}

        {/* PLATA REAL POR MEDIO DE PAGO */}
        <section className="rounded-2xl border border-[#DCE5F0] bg-white overflow-hidden">
          <div className="border-b border-[#DCE5F0] px-4 py-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Cobrado Hoy por Medio de Pago
            </h3>
          </div>
          {paymentBreakdownToday.length === 0 ? (
            <p className="p-5 text-center text-xs text-slate-500">
              Sin comprobantes emitidos hoy.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {paymentBreakdownToday.map((item) => (
                <div
                  key={item.method}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[#061B36]">{item.label}</p>
                    <p className="text-[11px] text-slate-500">
                      {item.count} {item.count === 1 ? 'operación' : 'operaciones'}
                    </p>
                  </div>
                  <span className="font-mono text-sm font-extrabold text-[#061B36] tabular-nums">
                    {formatARS(item.totalCents)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  };

  const renderAlertsSection = () => {
    if (!snapshot) return null;
    const { antifraudAlerts, reputationAlerts } = snapshot;

    return (
      <div className="space-y-4">
        <section className="rounded-2xl border border-[#DCE5F0] bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#DCE5F0] px-4 py-3">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold text-[#061B36]">
              <ShieldAlert className="h-4 w-4 text-red-700" />
              Alertas Antifraude &amp; Arqueo ({antifraudAlerts.length})
            </h2>
            <span className="text-[11px] text-slate-500">Últimas 48 hs</span>
          </div>

          {antifraudAlerts.length === 0 ? (
            <div className="p-6 text-center space-y-1">
              <p className="text-sm font-bold text-emerald-800">Sin incidentes detectados</p>
              <p className="text-xs text-slate-500">
                No hubo anulaciones, notas de crédito, descuentos con PIN ni diferencias de caja.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {antifraudAlerts.map((al) => (
                <div key={al.id} className="px-4 py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                        al.severity === 'high'
                          ? 'border-red-200 bg-red-50 text-red-800'
                          : 'border-amber-200 bg-amber-50 text-amber-900'
                      }`}
                    >
                      {al.action}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {formatTimeAR(al.timestamp)} hs
                    </span>
                  </div>
                  <p className="text-xs font-medium text-[#061B36]">{al.details}</p>
                  <p className="font-mono text-[11px] text-slate-500">Operador: {al.actorEmail}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-[#DCE5F0] bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#DCE5F0] px-4 py-3">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold text-[#061B36]">
              <Star className="h-4 w-4 text-amber-600" />
              Reseñas Privadas (1–3★ sin resolver · {reputationAlerts.length})
            </h2>
          </div>

          {reputationAlerts.length === 0 ? (
            <p className="p-5 text-center text-xs text-slate-500">
              No hay alertas de reputación pendientes de atención.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {reputationAlerts.map((rep) => (
                <div key={rep.id} className="px-4 py-3 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-amber-800">
                      {rep.rating}★ · Mesa {rep.tableCode}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {formatTimeAR(rep.createdAt)} hs
                    </span>
                  </div>
                  <p className="text-slate-700">{rep.comment || 'Sin comentario adicional.'}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  };

  const renderStockSection = () => {
    if (!snapshot) return null;
    const { lowStockItems } = snapshot;

    return (
      <div className="space-y-4">
        <section className="rounded-2xl border border-[#DCE5F0] bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE5F0] px-4 py-3">
            <div>
              <h2 className="flex items-center gap-2 font-display text-sm font-bold text-[#061B36]">
                <ShoppingCart className="h-4 w-4 text-blue-700" />
                Comprar Mañana ({lowStockItems.length})
              </h2>
              <p className="text-[11px] text-slate-500">
                Productos agotados o por debajo del stock mínimo
              </p>
            </div>
            {lowStockItems.length > 0 && (
              <button
                type="button"
                onClick={() => void handleCopyText(shoppingListText, 'shopping')}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-white px-3 text-xs font-bold text-[#061B36] hover:bg-slate-50"
              >
                {copiedKey === 'shopping' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-700" />
                    Lista copiada
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-slate-600" />
                    Copiar lista
                  </>
                )}
              </button>
            )}
          </div>

          {lowStockItems.length === 0 ? (
            <div className="p-6 text-center space-y-1">
              <p className="text-sm font-bold text-emerald-800">Stock completo</p>
              <p className="text-xs text-slate-500">
                Todos los ítems controlados por unidad están por encima de su stock mínimo.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {lowStockItems.map((item) => (
                <div
                  key={item.productId}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-bold text-[#061B36]">{item.productName}</p>
                    <p className="text-[11px] text-slate-500">
                      {item.categoryName} · Mínimo sugerido: {item.minUnits} u.
                    </p>
                  </div>
                  <span
                    className={`rounded-lg border px-2.5 py-1 font-mono text-xs font-extrabold tabular-nums shrink-0 ${
                      item.isOutOfStock
                        ? 'border-red-200 bg-red-50 text-red-800'
                        : 'border-amber-200 bg-amber-50 text-amber-900'
                    }`}
                  >
                    {item.isOutOfStock ? 'AGOTADO (0 u.)' : `${item.currentUnits} u.`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F3F6FA] text-[#061B36] flex flex-col">
      {/* COMPACT MOBILE-FIRST HEADER (<= 56px) */}
      <header className="sticky top-0 z-30 border-b border-[#DCE5F0] bg-[#061B36] text-white">
        <div className="mx-auto flex h-14 max-w-[1200px] items-center justify-between gap-2 px-3 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <a href="/" className="shrink-0" title="Portal SIBERICA">
              <SibericaLogoMark size={28} />
            </a>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-display text-sm font-extrabold tracking-tight text-white">
                  Pulso Ejecutivo
                </span>
                <span
                  className="inline-block h-2 w-2 rounded-full bg-emerald-400"
                  title={livePulseTick ? `Sincronizado ${livePulseTick}` : 'En vivo'}
                />
              </div>
              {adminMemberships.length > 1 ? (
                <select
                  aria-label="Seleccionar restaurante"
                  value={activeMembership.tenantId}
                  onChange={(e) => setSelectedTenantId(Number(e.target.value))}
                  className="max-w-[165px] truncate bg-transparent text-[11px] font-semibold text-sky-300 focus:outline-none"
                >
                  {adminMemberships.map((m) => (
                    <option key={m.id} value={m.tenantId} className="bg-[#061B36] text-white">
                      {m.tenantName}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="truncate text-[11px] text-slate-300">{activeMembership.tenantName}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {snapshot && snapshot.branches.length > 1 && (
              <select
                aria-label="Filtrar sucursal"
                value={selectedBranchId ?? ''}
                onChange={(e) =>
                  setSelectedBranchId(e.target.value ? Number(e.target.value) : null)
                }
                className="max-w-[130px] rounded-lg border border-white/15 bg-[#0C284D] px-2 py-1.5 text-[11px] font-semibold text-white focus:outline-none"
              >
                <option value="">Todas las suc.</option>
                {snapshot.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}

            <PWAInstallButton compact />

            <button
              type="button"
              onClick={() => void loadPulse(true)}
              disabled={refreshing}
              aria-label="Actualizar tablero"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-white hover:bg-white/15 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>

            <a
              href={`/admin?tenantId=${activeMembership.tenantId}`}
              className="hidden sm:inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 text-xs font-semibold text-slate-200 hover:bg-white/15"
            >
              Admin
              <ExternalLink className="h-3 w-3" />
            </a>

            <button
              type="button"
              onClick={onLogout}
              aria-label="Cerrar sesión"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:bg-white/15"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* MAIN WORKSPACE */}
      <main className="mx-auto w-full max-w-[1200px] flex-1 px-3 py-4 pb-24 sm:px-6 lg:py-6 lg:pb-10 space-y-4">
        {errorMsg && <InlineErrorAlert message={errorMsg} onClear={() => setErrorMsg(null)} />}

        {loading && !snapshot ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-[#DCE5F0] bg-white p-10 text-center">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-blue-700 border-t-transparent" />
            <p className="mt-3 text-xs font-semibold text-slate-600">
              Conectando Pulso Ejecutivo en tiempo real...
            </p>
          </div>
        ) : snapshot ? (
          <>
            {/* EXECUTIVE QUICK KPI STRIP */}
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              <button
                type="button"
                onClick={() => setActiveSection('live')}
                className="rounded-xl border border-[#DCE5F0] bg-white p-3 text-left transition-colors hover:border-blue-300"
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                  <span>Ventas hoy</span>
                  <TrendingUp className="h-3.5 w-3.5 text-blue-700" />
                </div>
                <p className="mt-1 font-mono text-base font-extrabold text-[#061B36] tabular-nums">
                  {formatARS(snapshot.salesComparison.todayRevenueCents)}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setActiveSection('cash')}
                className="rounded-xl border border-[#DCE5F0] bg-white p-3 text-left transition-colors hover:border-emerald-300"
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                  <span>Caja / Resumen</span>
                  <Wallet className="h-3.5 w-3.5 text-emerald-700" />
                </div>
                <p className="mt-1 font-mono text-base font-extrabold text-emerald-800 tabular-nums">
                  {snapshot.cashSummary.openRegisters.length > 0
                    ? formatARS(
                        snapshot.cashSummary.openRegisters.reduce(
                          (acc, r) => acc + r.expectedCashCents,
                          0,
                        ),
                      )
                    : snapshot.cashSummary.latestClosedRegister
                      ? formatARS(snapshot.cashSummary.latestClosedRegister.declaredCashCents)
                      : '$0'}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setActiveSection('alerts')}
                className={`rounded-xl border p-3 text-left transition-colors ${
                  alertsTotalCount > 0
                    ? 'border-red-200 bg-red-50/70'
                    : 'border-[#DCE5F0] bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                  <span>Alertas</span>
                  <AlertTriangle
                    className={`h-3.5 w-3.5 ${
                      alertsTotalCount > 0 ? 'text-red-700' : 'text-slate-400'
                    }`}
                  />
                </div>
                <p
                  className={`mt-1 font-mono text-base font-extrabold tabular-nums ${
                    alertsTotalCount > 0 ? 'text-red-800' : 'text-[#061B36]'
                  }`}
                >
                  {alertsTotalCount}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setActiveSection('stock')}
                className={`rounded-xl border p-3 text-left transition-colors ${
                  lowStockCount > 0
                    ? 'border-amber-200 bg-amber-50/70'
                    : 'border-[#DCE5F0] bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                  <span>Faltantes</span>
                  <Package
                    className={`h-3.5 w-3.5 ${
                      lowStockCount > 0 ? 'text-amber-700' : 'text-slate-400'
                    }`}
                  />
                </div>
                <p
                  className={`mt-1 font-mono text-base font-extrabold tabular-nums ${
                    lowStockCount > 0 ? 'text-amber-900' : 'text-[#061B36]'
                  }`}
                >
                  {lowStockCount}
                </p>
              </button>
            </div>

            {/* MOBILE: SINGLE ACTIVE SECTION */}
            <div className="lg:hidden">
              {activeSection === 'live' && renderLiveSection()}
              {activeSection === 'cash' && renderCashSection()}
              {activeSection === 'alerts' && renderAlertsSection()}
              {activeSection === 'stock' && renderStockSection()}
            </div>

            {/* DESKTOP: EXECUTIVE 2-COLUMN LIVE CONTROL CENTER */}
            <div className="hidden lg:grid lg:grid-cols-12 lg:gap-5 lg:items-start">
              <div className="lg:col-span-6 space-y-5">
                {renderLiveSection()}
                {renderAlertsSection()}
              </div>
              <div className="lg:col-span-6 space-y-5">
                {renderCashSection()}
                {renderStockSection()}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" />
                Actualizado {formatTimeAR(snapshot.generatedAt)} hs
                {livePulseTick ? ` · WS ${livePulseTick}` : ''}
              </span>
              <a
                href={`/admin?tenantId=${activeMembership.tenantId}`}
                className="font-semibold text-blue-700 hover:underline sm:hidden"
              >
                Abrir Admin completo
              </a>
            </div>
          </>
        ) : null}
      </main>

      {/* MOBILE BOTTOM THUMB NAVIGATION */}
      <nav
        aria-label="Navegación Pulso Móvil"
        className="fixed bottom-0 inset-x-0 z-30 border-t border-[#DCE5F0] bg-white/95 backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4">
          <button
            type="button"
            onClick={() => setActiveSection('live')}
            className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors ${
              activeSection === 'live' ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <TrendingUp className="h-4 w-4" />
            <span>En vivo</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('cash')}
            className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors ${
              activeSection === 'cash' ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <Wallet className="h-4 w-4" />
            <span>Caja &amp; WA</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('alerts')}
            className={`relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors ${
              activeSection === 'alerts' ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <ShieldAlert className="h-4 w-4" />
            <span>
              Alertas{alertsTotalCount > 0 ? ` (${alertsTotalCount})` : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('stock')}
            className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors ${
              activeSection === 'stock' ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <ShoppingCart className="h-4 w-4" />
            <span>
              Compras{lowStockCount > 0 ? ` (${lowStockCount})` : ''}
            </span>
          </button>
        </div>
      </nav>
    </div>
  );
}
