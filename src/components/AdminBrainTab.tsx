import {
  Activity,
  Brain,
  Check,
  Clock,
  Crown,
  Flame,
  Lock,
  Pause,
  Play,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  TrendingUp,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  formatARS,
  type BrainAutonomyMode,
  type BrainConfigRecord,
  type BrainDecisionPillar,
  type BrainDecisionRecord,
  type BrainDecisionStatus,
  type BrainWorkspacePayload,
} from '../types.ts';

interface AdminBrainTabProps {
  tenantId: number;
  authToken: string;
  enterpriseEnabled: boolean;
  refreshSignal: number;
  onUpgradeEnterprise: () => void;
  onWorkspaceSynced: () => Promise<void> | void;
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
}

type BrainSubTab = 'log' | 'floor_kds' | 'margins_flash';

const PILLAR_LABELS: Record<BrainDecisionPillar, string> = {
  qr_floor: 'Salón QR',
  kds_shield: 'Escudo KDS',
  margin_shield: 'Márgenes',
  flash_anti_waste: 'Flash Anti-Merma',
  system: 'Sistema',
};

const STATUS_LABELS: Record<BrainDecisionStatus, string> = {
  executed: 'Ejecutada',
  pending_approval: 'Por aprobar',
  approved: 'Aprobada',
  reverted: 'Revertida',
  dismissed: 'Descartada',
};

const MODE_LABELS: Record<BrainAutonomyMode, { label: string; hint: string }> = {
  copilot: {
    label: 'Copiloto',
    hint: 'Propone todas las acciones en la Bitácora para que apruebes en 1 clic.',
  },
  balanced: {
    label: 'Equilibrado',
    hint: 'Opera Salón QR y Escudo KDS solo; propone precios y Ofertas Flash.',
  },
  autopilot: {
    label: 'Piloto Automático',
    hint: 'Ejecuta los 4 pilares solo con límites de margen y reversión 1 clic.',
  },
};

export function AdminBrainTab({
  tenantId,
  authToken,
  enterpriseEnabled,
  refreshSignal,
  onUpgradeEnterprise,
  onWorkspaceSynced,
  onFeedback,
  onError,
}: AdminBrainTabProps) {
  const [workspace, setWorkspace] = useState<BrainWorkspacePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [subTab, setSubTab] = useState<BrainSubTab>('log');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Bitácora filters
  const [pillarFilter, setPillarFilter] = useState<'all' | BrainDecisionPillar>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | BrainDecisionStatus>('all');

  // Config draft synced from workspace.config
  const [draft, setDraft] = useState<BrainConfigRecord | null>(null);

  // Inline product direct cost inputs (pesos string keyed by productId)
  const [costInputs, setCostInputs] = useState<Record<number, string>>({});

  const headers = useMemo(
    () => ({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
      'x-tenant-id': String(tenantId),
    }),
    [authToken, tenantId],
  );

  const loadBrainWorkspace = useCallback(
    async (silent = false) => {
      if (!enterpriseEnabled) return;
      if (!silent) setLoading(true);
      try {
        const res = await fetch('/api/admin/brain', { headers });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'No se pudo cargar SIBERICA Brain.');
        const payload = data as BrainWorkspacePayload;
        setWorkspace(payload);
        setDraft(payload.config);
        setCostInputs((prev) => {
          const next = { ...prev };
          for (const item of payload.liveSnapshot.margins.items) {
            if (next[item.productId] === undefined) {
              next[item.productId] = item.costCents > 0 ? String(Math.round(item.costCents / 100)) : '';
            }
          }
          return next;
        });
      } catch (err) {
        if (!silent) {
          onError(err instanceof Error ? err.message : 'Error cargando SIBERICA Brain.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [enterpriseEnabled, headers, onError],
  );

  useEffect(() => {
    void loadBrainWorkspace(false);
  }, [loadBrainWorkspace]);

  useEffect(() => {
    if (refreshSignal > 0 && enterpriseEnabled) {
      void loadBrainWorkspace(true);
    }
  }, [refreshSignal, enterpriseEnabled, loadBrainWorkspace]);

  if (!enterpriseEnabled) {
    return (
      <div className="space-y-6 max-w-4xl mx-auto">
        <div className="rounded-2xl border border-[#DCE5F0] bg-white p-8 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[#DCE5F0] pb-6">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#061B36] text-sky-400">
                <Brain className="h-6 w-6" />
              </div>
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-amber-700">
                  <Lock className="h-3.5 w-3.5" />
                  Exclusivo Plan Enterprise
                </div>
                <h2 className="mt-1 font-display text-xl font-extrabold tracking-tight text-[#061B36]">
                  SIBERICA Brain · Piloto Automático Operativo
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  El motor autónomo que administra el salón en tiempo real, protege tu cocina del colapso,
                  cuida tus márgenes ante subas de insumos y liquida excedentes sin perder rentabilidad.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onUpgradeEnterprise}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0066E6] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#0052BD]"
            >
              <Crown className="h-4 w-4" />
              Actualizar a Plan Enterprise
            </button>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#061B36]">
                <QrCode className="h-4 w-4 text-[#0066E6]" />
                1. Reglas de Salón + QR Inteligente
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Detecta escaneos QR para marcar mesas como &ldquo;Mirando carta&rdquo;, confirma ocupación
                al pedir o llamar al mozo y libera automáticamente mesas sin consumo o ya cobradas.
              </p>
            </div>
            <div className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#061B36]">
                <ShieldAlert className="h-4 w-4 text-[#0066E6]" />
                2. Escudo Anti-Colapso KDS
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Mide las comandas activas en cocina/barra y suma minutos extra de demora en Tienda Online
                o pausa Delivery ante picos críticos, restaurando los tiempos al normalizarse la cola.
              </p>
            </div>
            <div className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#061B36]">
                <TrendingUp className="h-4 w-4 text-[#0066E6]" />
                3. Escudo de Márgenes + Flash Anti-Merma
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Detecta caídas de rentabilidad por aumentos de insumos, sugiere o ajusta precios redondeados
                y activa Ofertas Flash en horas flojas respetando un margen mínimo protegido.
              </p>
            </div>
            <div className="rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#061B36]">
                <Activity className="h-4 w-4 text-[#0066E6]" />
                4. Bitácora del Cerebro (Control en 1 Clic)
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Cada decisión muestra exactamente qué cambió, por qué motivo y permite revertir o pausar
                el piloto automático en un solo clic.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const updateConfigPatch = async (patch: Partial<BrainConfigRecord>, successMessage: string) => {
    setBusyAction('config');
    try {
      const res = await fetch('/api/admin/brain/config', {
        method: 'PUT',
        headers,
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo actualizar SIBERICA Brain.');
      onFeedback(successMessage);
      await loadBrainWorkspace(true);
      await onWorkspaceSynced();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error guardando configuración.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleEnabled = async () => {
    if (!draft) return;
    const nextEnabled = !draft.enabled;
    await updateConfigPatch(
      { enabled: nextEnabled },
      nextEnabled
        ? `SIBERICA Brain activado en modo ${MODE_LABELS[draft.autonomyMode].label}.`
        : 'SIBERICA Brain pausado. Se restauraron los tiempos base de entrega.',
    );
  };

  const handleChangeMode = async (mode: BrainAutonomyMode) => {
    if (!draft || draft.autonomyMode === mode) return;
    await updateConfigPatch(
      { autonomyMode: mode },
      `Modo cambiado a ${MODE_LABELS[mode].label}.`,
    );
  };

  const handleRunSweepNow = async () => {
    setBusyAction('evaluate');
    try {
      const res = await fetch('/api/admin/brain/evaluate', {
        method: 'POST',
        headers,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo ejecutar el análisis.');
      if (data.workspace) {
        setWorkspace(data.workspace);
        setDraft(data.workspace.config);
      }
      const s = data.summary;
      onFeedback(
        `Análisis completado: ${s.decisionsCreated} ${
          s.decisionsCreated === 1 ? 'nueva decisión' : 'nuevas decisiones'
        } registradas (${s.changedTables} mesas, ${s.marginsAdjusted} precios, ${s.flashLaunched} Flash).`,
      );
      await onWorkspaceSynced();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error ejecutando análisis.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveConfigForm = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    await updateConfigPatch(draft, 'Reglas de SIBERICA Brain guardadas correctamente.');
  };

  const handleSaveDirectCost = async (productId: number) => {
    const raw = costInputs[productId] ?? '';
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      onError('Ingresá un costo válido en ARS (mayor o igual a $0).');
      return;
    }
    setBusyAction(`cost:${productId}`);
    try {
      const res = await fetch(`/api/admin/brain/products/${productId}/cost`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ costPesos: parsed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo actualizar el costo.');
      onFeedback(`Costo unitario guardado para "${data.product.name}".`);
      await loadBrainWorkspace(true);
      await onWorkspaceSynced();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error guardando costo unitario.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDecisionAction = async (
    decision: BrainDecisionRecord,
    action: 'revert' | 'approve' | 'dismiss',
  ) => {
    setBusyAction(`${action}:${decision.id}`);
    try {
      const res = await fetch(`/api/admin/brain/decisions/${decision.id}/${action}`, {
        method: 'POST',
        headers,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo procesar la acción en Bitácora.');
      onFeedback(
        action === 'revert'
          ? `Decisión revertida en 1 clic: ${decision.title}.`
          : action === 'approve'
            ? `Propuesta aprobada y ejecutada: ${decision.title}.`
            : `Propuesta descartada de la Bitácora.`,
      );
      await loadBrainWorkspace(true);
      await onWorkspaceSynced();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error procesando decisión.');
    } finally {
      setBusyAction(null);
    }
  };

  if (loading && !workspace) {
    return (
      <div className="rounded-2xl border border-[#DCE5F0] bg-white p-8 text-center text-sm text-slate-600">
        Cargando telemetría de SIBERICA Brain...
      </div>
    );
  }

  if (!workspace || !draft) {
    return (
      <div className="rounded-2xl border border-[#DCE5F0] bg-white p-8 text-center space-y-3">
        <p className="text-sm text-slate-600">No se pudieron cargar los datos de SIBERICA Brain.</p>
        <button
          type="button"
          onClick={() => void loadBrainWorkspace(false)}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#0066E6] px-4 text-xs font-bold text-white"
        >
          <RefreshCw className="h-4 w-4" />
          Reintentar
        </button>
      </div>
    );
  }

  const { salon, kds, margins, antiWaste } = workspace.liveSnapshot;
  const pendingCount = workspace.decisions.filter((d) => d.status === 'pending_approval').length;
  const executedCount = workspace.decisions.filter(
    (d) => d.status === 'executed' || d.status === 'approved',
  ).length;

  const filteredDecisions = workspace.decisions.filter((d) => {
    if (pillarFilter !== 'all' && d.pillar !== pillarFilter) return false;
    if (statusFilter !== 'all' && d.status !== statusFilter) return false;
    return true;
  });

  const formatTimestamp = (iso: string | null) => {
    if (!iso) return 'Sin ejecución aún';
    return new Date(iso).toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="space-y-6">
      {/* Master Command Header */}
      <section className="rounded-2xl border border-[#DCE5F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#061B36] text-sky-400">
              <Brain className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-extrabold tracking-tight text-[#061B36]">
                  SIBERICA Brain
                </h2>
                <span className="text-xs font-bold text-[#0066E6]">· Enterprise</span>
                <span
                  className={`text-xs font-bold ${
                    draft.enabled ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  · {draft.enabled ? 'Activo' : 'Pausado'}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-600">
                {MODE_LABELS[draft.autonomyMode].hint} Última evaluación:{' '}
                <span className="font-mono tabular-nums">
                  {formatTimestamp(workspace.config.lastEvaluatedAt)}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleRunSweepNow()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-white px-3.5 text-xs font-semibold text-[#061B36] hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${busyAction === 'evaluate' ? 'animate-spin' : ''}`}
              />
              Ejecutar análisis ahora
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleToggleEnabled()}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold transition-colors disabled:opacity-50 ${
                draft.enabled
                  ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                  : 'bg-[#0066E6] text-white hover:bg-[#0052BD]'
              }`}
            >
              {draft.enabled ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  Pausar Piloto Automático
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  Activar Piloto Automático
                </>
              )}
            </button>
          </div>
        </div>

        {/* Mode Switcher & Section Navigation */}
        <div className="flex flex-col gap-3 border-t border-[#DCE5F0] pt-4 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'log', label: `Bitácora del Cerebro (${workspace.decisions.length})` },
                { id: 'floor_kds', label: 'Salón QR & Escudo KDS' },
                { id: 'margins_flash', label: 'Márgenes & Flash Anti-Merma' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`min-h-[38px] rounded-xl px-3.5 text-xs font-bold transition-colors ${
                  subTab === t.id
                    ? 'bg-[#061B36] text-white'
                    : 'bg-[#F3F6FA] text-slate-700 hover:bg-slate-200/70'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
              Autonomía:
            </span>
            {(['copilot', 'balanced', 'autopilot'] as const).map((m) => (
              <button
                key={m}
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleChangeMode(m)}
                className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold transition-colors disabled:opacity-50 ${
                  draft.autonomyMode === m
                    ? 'border-[#0066E6] bg-[#0066E6]/10 text-[#0052BD]'
                    : 'border-[#DCE5F0] bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {MODE_LABELS[m].label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 4-Column Telemetry Strip */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#DCE5F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Salón + QR Inteligente</span>
            <QrCode className="h-4 w-4 text-[#0066E6]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-extrabold tabular-nums text-[#061B36]">
            {salon.occupancyPct}%
          </p>
          <p className="mt-1 text-xs text-slate-600 font-mono tabular-nums">
            {salon.availableTables} libres · {salon.browsingTables} mirando ·{' '}
            {salon.occupiedTables + salon.attentionTables} ocup.
          </p>
        </div>

        <div className="rounded-2xl border border-[#DCE5F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Escudo Anti-Colapso KDS</span>
            <ShieldAlert
              className={`h-4 w-4 ${
                kds.shieldLevel === 'critical'
                  ? 'text-rose-600'
                  : kds.shieldLevel === 'warning'
                    ? 'text-amber-600'
                    : 'text-[#0066E6]'
              }`}
            />
          </div>
          <p className="mt-2 font-mono text-2xl font-extrabold tabular-nums text-[#061B36]">
            {kds.activeQueueCount} comandas
          </p>
          <p className="mt-1 text-xs text-slate-600 font-mono tabular-nums">
            Demora {kds.effectiveEtaMinutes} min
            {kds.appliedExtraMinutes > 0 ? ` (+${kds.appliedExtraMinutes}m)` : ''}
            {kds.autoPausedDelivery ? ' · Delivery pausado' : ''}
          </p>
        </div>

        <div className="rounded-2xl border border-[#DCE5F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Escudo de Márgenes</span>
            <TrendingUp className="h-4 w-4 text-[#0066E6]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-extrabold tabular-nums text-[#061B36]">
            {margins.belowMarginCount} bajo piso
          </p>
          <p className="mt-1 text-xs text-slate-600 font-mono tabular-nums">
            {margins.trackedProductsCount} platos con costo · Meta {draft.minTargetMarginPct}%
          </p>
        </div>

        <div className="rounded-2xl border border-[#DCE5F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Flash Anti-Merma & Bitácora</span>
            <Flame className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-extrabold tabular-nums text-[#061B36]">
            {pendingCount} por aprobar
          </p>
          <p className="mt-1 text-xs text-slate-600 font-mono tabular-nums">
            {antiWaste.candidates.length} candidatos sobrestock · {executedCount} ejecutadas
          </p>
        </div>
      </section>

      {/* SUB-VIEW 1: BITÁCORA DEL CEREBRO */}
      {subTab === 'log' && (
        <section className="rounded-2xl border border-[#DCE5F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#DCE5F0] pb-4">
            <div>
              <h3 className="font-display text-base font-bold text-[#061B36]">
                Bitácora del Cerebro (Qué decidió, por qué y reversión en 1 clic)
              </h3>
              <p className="text-xs text-slate-500">
                Cada cambio ejecutado o sugerido queda registrado con posibilidad de aprobación o deshacer.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                value={pillarFilter}
                onChange={(e) => setPillarFilter(e.target.value as 'all' | BrainDecisionPillar)}
                className="min-h-[38px] rounded-xl border border-[#DCE5F0] bg-white px-3 text-xs font-semibold text-[#061B36]"
              >
                <option value="all">Todos los pilares</option>
                <option value="qr_floor">Salón QR</option>
                <option value="kds_shield">Escudo KDS</option>
                <option value="margin_shield">Márgenes</option>
                <option value="flash_anti_waste">Flash Anti-Merma</option>
                <option value="system">Sistema</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | BrainDecisionStatus)}
                className="min-h-[38px] rounded-xl border border-[#DCE5F0] bg-white px-3 text-xs font-semibold text-[#061B36]"
              >
                <option value="all">Todos los estados</option>
                <option value="pending_approval">Por aprobar</option>
                <option value="executed">Ejecutadas</option>
                <option value="approved">Aprobadas</option>
                <option value="reverted">Revertidas</option>
                <option value="dismissed">Descartadas</option>
              </select>
            </div>
          </div>

          {filteredDecisions.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-700">
                No hay decisiones registradas para este filtro todavía.
              </p>
              <p className="text-xs text-slate-500">
                Activá SIBERICA Brain o presioná &ldquo;Ejecutar análisis ahora&rdquo; para evaluar salón,
                cola de cocina, costos y excedentes.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#DCE5F0]">
              {filteredDecisions.map((d) => (
                <div
                  key={d.id}
                  className="py-4 first:pt-0 last:pb-0 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                      <span className="text-[#0066E6]">{PILLAR_LABELS[d.pillar]}</span>
                      <span>·</span>
                      <span
                        className={
                          d.status === 'pending_approval'
                            ? 'text-amber-700'
                            : d.status === 'reverted' || d.status === 'dismissed'
                              ? 'text-slate-500'
                              : 'text-emerald-700'
                        }
                      >
                        {STATUS_LABELS[d.status]}
                      </span>
                      {d.impactLabel && (
                        <>
                          <span>·</span>
                          <span className="font-mono text-[#061B36]">{d.impactLabel}</span>
                        </>
                      )}
                      <span>·</span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Clock className="h-3 w-3" />
                        {formatTimestamp(d.createdAt)}
                      </span>
                    </div>

                    <p className="text-sm font-bold text-[#061B36]">{d.title}</p>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      <span className="font-semibold text-slate-700">Por qué:</span> {d.reason}
                    </p>
                    {d.status === 'reverted' && d.revertedByEmail && (
                      <p className="text-[11px] text-slate-500">
                        Revertida por {d.revertedByEmail} · {formatTimestamp(d.revertedAt)}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {d.status === 'pending_approval' && (
                      <>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleDecisionAction(d, 'approve')}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#0066E6] px-3.5 text-xs font-bold text-white hover:bg-[#0052BD] disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Aprobar y ejecutar
                        </button>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleDecisionAction(d, 'dismiss')}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <X className="h-3.5 w-3.5" />
                          Descartar
                        </button>
                      </>
                    )}
                    {d.canUndo && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleDecisionAction(d, 'revert')}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-white px-3.5 text-xs font-bold text-[#061B36] hover:bg-slate-50 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
                        Deshacer en 1 clic
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* SUB-VIEW 2: SALÓN QR & ESCUDO KDS */}
      {subTab === 'floor_kds' && (
        <form onSubmit={(e) => void handleSaveConfigForm(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* PILLAR 1: SALÓN QR INTELIGENTE */}
            <div className="rounded-2xl border border-[#DCE5F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
              <div>
                <h3 className="font-display text-base font-bold text-[#061B36]">
                  1. Reglas de Salón + QR Inteligente
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Mapea en vivo quién está viendo la carta vs. mesa con pedido confirmado y limpia
                  sesiones inactivas.
                </p>
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-3 text-xs font-semibold text-[#061B36] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.qrAutoOccupancyEnabled}
                  onChange={(e) =>
                    setDraft({ ...draft, qrAutoOccupancyEnabled: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 accent-[#0066E6]"
                />
                <span>
                  Detectar escaneo QR en mesa Libre → marcar &ldquo;Mirando carta&rdquo; y pasar a
                  &ldquo;Ocupada&rdquo; al confirmar pedido o llamar mozo
                </span>
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Timeout &ldquo;Mirando carta&rdquo; sin pedido (min)
                  <input
                    type="number"
                    min={2}
                    max={120}
                    value={draft.qrBrowsingTimeoutMinutes}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        qrBrowsingTimeoutMinutes: Number(e.target.value) || 12,
                      })
                    }
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DCE5F0] px-3 font-mono text-sm tabular-nums"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  Auto-liberar mesa cobrada sin actividad (min)
                  <input
                    type="number"
                    min={2}
                    max={120}
                    value={draft.qrAutoReleasePaidMinutes}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        qrAutoReleasePaidMinutes: Number(e.target.value) || 15,
                      })
                    }
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DCE5F0] px-3 font-mono text-sm tabular-nums"
                  />
                </label>
              </div>

              <div className="border-t border-[#DCE5F0] pt-3 text-xs text-slate-600 font-mono tabular-nums">
                Estado actual del salón: {salon.availableTables} libres · {salon.browsingTables} mirando
                carta · {salon.occupiedTables} ocupadas · {salon.reservedTables} reservadas
              </div>
            </div>

            {/* PILLAR 2: ESCUDO ANTI-COLAPSO KDS */}
            <div className="rounded-2xl border border-[#DCE5F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
              <div>
                <h3 className="font-display text-base font-bold text-[#061B36]">
                  2. Escudo Anti-Colapso KDS
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Cuando la cola de cocina sube, ajusta automáticamente la demora informada en Tienda
                  Online y protege los tiempos de entrega.
                </p>
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-3 text-xs font-semibold text-[#061B36] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.kdsShieldEnabled}
                  onChange={(e) => setDraft({ ...draft, kdsShieldEnabled: e.target.checked })}
                  className="mt-0.5 h-4 w-4 accent-[#0066E6]"
                />
                <span>Monitorear cola KDS (Recibidos, Aceptados, En Preparación) automáticamente</span>
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block text-xs font-semibold text-slate-700">
                  Umbral Alerta (comandas)
                  <input
                    type="number"
                    min={2}
                    max={100}
                    value={draft.kdsWarningThresholdOrders}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        kdsWarningThresholdOrders: Number(e.target.value) || 8,
                      })
                    }
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DCE5F0] px-3 font-mono text-sm tabular-nums"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  Umbral Crítico (comandas)
                  <input
                    type="number"
                    min={4}
                    max={150}
                    value={draft.kdsCriticalThresholdOrders}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        kdsCriticalThresholdOrders: Number(e.target.value) || 14,
                      })
                    }
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DCE5F0] px-3 font-mono text-sm tabular-nums"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  Demora extra (min)
                  <input
                    type="number"
                    min={5}
                    max={90}
                    value={draft.kdsWarningExtraMinutes}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        kdsWarningExtraMinutes: Number(e.target.value) || 15,
                      })
                    }
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DCE5F0] px-3 font-mono text-sm tabular-nums"
                  />
                </label>
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-3 text-xs font-semibold text-[#061B36] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.kdsPauseDeliveryOnCritical}
                  onChange={(e) =>
                    setDraft({ ...draft, kdsPauseDeliveryOnCritical: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 accent-[#0066E6]"
                />
                <span>
                  Pausar temporalmente nuevos pedidos de Delivery al superar el umbral Crítico (se
                  reactiva automáticamente al bajar la cola)
                </span>
              </label>

              <div className="border-t border-[#DCE5F0] pt-3 text-xs text-slate-600 font-mono tabular-nums">
                Cola actual: {kds.activeQueueCount} · Demora base {kds.baseEtaMinutes}m → Efectiva{' '}
                {kds.effectiveEtaMinutes}m · Delivery{' '}
                {kds.deliveryEnabled ? 'Activo' : kds.autoPausedDelivery ? 'Pausado por Escudo' : 'Pausado'}
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busyAction !== null}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#0066E6] px-5 text-xs font-bold text-white hover:bg-[#0052BD] disabled:opacity-50"
            >
              <Check className="h-4 w-4" />
              Guardar Reglas de Salón & KDS
            </button>
          </div>
        </form>
      )}

      {/* SUB-VIEW 3: MÁRGENES & OFERTAS FLASH ANTI-MERMA */}
      {subTab === 'margins_flash' && (
        <div className="space-y-6">
          <form onSubmit={(e) => void handleSaveConfigForm(e)} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* PILLAR 3A: ESCUDO DE MÁRGENES */}
              <div className="rounded-2xl border border-[#DCE5F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
                <div>
                  <h3 className="font-display text-base font-bold text-[#061B36]">
                    3A. Escudo de Márgenes por Costo
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Calcula el margen real desde recetas o costo unitario y protege la rentabilidad
                    ante aumentos de insumos.
                  </p>
                </div>

                <label className="flex items-start gap-2.5 rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-3 text-xs font-semibold text-[#061B36] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.marginShieldEnabled}
                    onChange={(e) =>
                      setDraft({ ...draft, marginShieldEnabled: e.target.checked })
                    }
                    className="mt-0.5 h-4 w-4 accent-[#0066E6]"
                  />
                  <span>Monitorear margen bruto de platos con costo cargado</span>
                </label>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Margen mínimo objetivo (%)
                    <input
                      type="number"
                      min={10}
                      max={80}
                      value={draft.minTargetMarginPct}
                      onChange={(e) =>
                        setDraft({ ...draft, minTargetMarginPct: Number(e.target.value) || 45 })
                      }
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DCE5F0] px-3 font-mono text-sm tabular-nums"
                    />
                  </label>

                  <label className="block text-xs font-semibold text-slate-700">
                    Redondeo comercial ($ ARS)
                    <input
                      type="number"
                      min={10}
                      max={2000}
                      step={10}
                      value={draft.priceRoundingStepPesos}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          priceRoundingStepPesos: Number(e.target.value) || 100,
                        })
                      }
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DCE5F0] px-3 font-mono text-sm tabular-nums"
                    />
                  </label>
                </div>

                <label className="flex items-start gap-2.5 rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-3 text-xs font-semibold text-[#061B36] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.marginAutoAdjustPrices}
                    onChange={(e) =>
                      setDraft({ ...draft, marginAutoAdjustPrices: e.target.checked })
                    }
                    className="mt-0.5 h-4 w-4 accent-[#0066E6]"
                  />
                  <span>
                    Auto-ajustar precio de carta al detectar caída (solo en modo Piloto Automático;
                    en otros modos propone en Bitácora)
                  </span>
                </label>
              </div>

              {/* PILLAR 3B: OFERTAS FLASH ANTI-MERMA */}
              <div className="rounded-2xl border border-[#DCE5F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
                <div>
                  <h3 className="font-display text-base font-bold text-[#061B36]">
                    3B. Ofertas Flash Autónomas Anti-Merma
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Si el salón está tranquilo y hay excedente de stock unitario, liquida stock sin
                    romper tu margen mínimo protegido.
                  </p>
                </div>

                <label className="flex items-start gap-2.5 rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] p-3 text-xs font-semibold text-[#061B36] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.autoFlashAntiWasteEnabled}
                    onChange={(e) =>
                      setDraft({ ...draft, autoFlashAntiWasteEnabled: e.target.checked })
                    }
                    className="mt-0.5 h-4 w-4 accent-[#0066E6]"
                  />
                  <span>Activar detección automática de excedentes y Ofertas Flash protegidas</span>
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs font-semibold text-slate-700">
                    Ocupación máx. salón (%)
                    <input
                      type="number"
                      min={10}
                      max={85}
                      value={draft.autoFlashOccupancyMaxPct}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          autoFlashOccupancyMaxPct: Number(e.target.value) || 40,
                        })
                      }
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DCE5F0] px-3 font-mono text-sm tabular-nums"
                    />
                  </label>

                  <label className="block text-xs font-semibold text-slate-700">
                    Margen mínimo protegido (%)
                    <input
                      type="number"
                      min={5}
                      max={75}
                      value={draft.autoFlashMinProtectedMarginPct}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          autoFlashMinProtectedMarginPct: Number(e.target.value) || 22,
                        })
                      }
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DCE5F0] px-3 font-mono text-sm tabular-nums"
                    />
                  </label>

                  <label className="block text-xs font-semibold text-slate-700">
                    Descuento máximo (%)
                    <input
                      type="number"
                      min={5}
                      max={70}
                      value={draft.autoFlashMaxDiscountPct}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          autoFlashMaxDiscountPct: Number(e.target.value) || 35,
                        })
                      }
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DCE5F0] px-3 font-mono text-sm tabular-nums"
                    />
                  </label>

                  <label className="block text-xs font-semibold text-slate-700">
                    Duración Flash (min)
                    <input
                      type="number"
                      min={15}
                      max={240}
                      value={draft.autoFlashDurationMinutes}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          autoFlashDurationMinutes: Number(e.target.value) || 90,
                        })
                      }
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DCE5F0] px-3 font-mono text-sm tabular-nums"
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busyAction !== null}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#0066E6] px-5 text-xs font-bold text-white hover:bg-[#0052BD] disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                Guardar Reglas Económicas & Anti-Merma
              </button>
            </div>
          </form>

          {/* LIVE MARGINS TABLE WITH QUICK COST INPUT */}
          <section className="rounded-2xl border border-[#DCE5F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
            <div>
              <h3 className="font-display text-base font-bold text-[#061B36]">
                Salud de Márgenes por Plato (Objetivo: {draft.minTargetMarginPct}%)
              </h3>
              <p className="text-xs text-slate-500">
                Si un plato tiene receta, el costo se recalcula con el precio de tus insumos. También podés
                cargar un costo directo aquí para activarle el escudo de margen.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#DCE5F0] text-[11px] font-bold uppercase tracking-[0.06em] text-slate-500">
                    <th className="py-2.5 pr-3">Plato</th>
                    <th className="py-2.5 px-3">Precio Carta</th>
                    <th className="py-2.5 px-3">Costo Directo ($ ARS)</th>
                    <th className="py-2.5 px-3">Fuente</th>
                    <th className="py-2.5 px-3">Margen</th>
                    <th className="py-2.5 pl-3">Sugerido</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE5F0]">
                  {margins.items.map((item) => (
                    <tr key={item.productId}>
                      <td className="py-3 pr-3 font-semibold text-[#061B36]">
                        {item.productName}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-700">
                        {formatARS(item.priceCents)}
                      </td>
                      <td className="py-3 px-3">
                        {item.costSource === 'recipe' ? (
                          <span className="font-mono font-semibold tabular-nums text-slate-700">
                            {formatARS(item.costCents)}
                          </span>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              placeholder="0"
                              value={costInputs[item.productId] ?? ''}
                              onChange={(e) =>
                                setCostInputs((prev) => ({
                                  ...prev,
                                  [item.productId]: e.target.value,
                                }))
                              }
                              className="min-h-[34px] w-24 rounded-lg border border-[#DCE5F0] px-2 font-mono text-xs tabular-nums"
                            />
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => void handleSaveDirectCost(item.productId)}
                              className="min-h-[34px] rounded-lg border border-[#DCE5F0] bg-[#F3F6FA] px-2.5 text-[11px] font-bold text-[#061B36] hover:bg-slate-200/70 disabled:opacity-50"
                            >
                              Guardar
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-500">
                        {item.costSource === 'recipe'
                          ? 'Receta'
                          : item.costSource === 'direct'
                            ? 'Directo'
                            : 'Sin costo'}
                      </td>
                      <td
                        className={`py-3 px-3 font-mono font-bold tabular-nums ${
                          item.marginPct === null
                            ? 'text-slate-400'
                            : item.belowTarget
                              ? 'text-rose-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {item.marginPct === null ? '—' : `${item.marginPct}%`}
                      </td>
                      <td className="py-3 pl-3 font-mono tabular-nums text-slate-700">
                        {item.belowTarget && item.suggestedPriceCents
                          ? formatARS(item.suggestedPriceCents)
                          : 'OK'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* LIVE ANTI-WASTE CANDIDATES */}
          <section className="rounded-2xl border border-[#DCE5F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-[#061B36]">
                  Candidatos Flash Anti-Merma en Tiempo Real
                </h3>
                <p className="text-xs text-slate-500">
                  Ocupación actual: <strong className="font-mono">{antiWaste.currentOccupancyPct}%</strong>{' '}
                  (umbral configurado: ≤ {draft.autoFlashOccupancyMaxPct}%) ·{' '}
                  {antiWaste.eligibleByOccupancy
                    ? 'Salón tranquilo: elegible para liquidación inteligente'
                    : 'Salón activo: disparo automático en espera'}
                </p>
              </div>
            </div>

            {antiWaste.candidates.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">
                No hay platos con excedente de stock unitario (≥ 4 unidades) y margen positivo protegido en
                este momento.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#DCE5F0] text-[11px] font-bold uppercase tracking-[0.06em] text-slate-500">
                      <th className="py-2 pr-3">Plato</th>
                      <th className="py-2 px-3">Stock</th>
                      <th className="py-2 px-3">Precio Normal</th>
                      <th className="py-2 px-3">Costo</th>
                      <th className="py-2 px-3">Descuento Sugerido</th>
                      <th className="py-2 px-3">Precio Flash</th>
                      <th className="py-2 pl-3">Margen Protegido</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE5F0]">
                    {antiWaste.candidates.map((c) => (
                      <tr key={c.productId}>
                        <td className="py-2.5 pr-3 font-semibold text-[#061B36]">{c.productName}</td>
                        <td className="py-2.5 px-3 font-mono tabular-nums">{c.currentUnits} u.</td>
                        <td className="py-2.5 px-3 font-mono tabular-nums">{formatARS(c.priceCents)}</td>
                        <td className="py-2.5 px-3 font-mono tabular-nums">{formatARS(c.costCents)}</td>
                        <td className="py-2.5 px-3 font-mono font-bold text-amber-700 tabular-nums">
                          -{c.recommendedDiscountPct}%
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold text-[#0066E6] tabular-nums">
                          {formatARS(c.protectedFlashPriceCents)}
                        </td>
                        <td className="py-2.5 pl-3 font-mono font-bold text-emerald-700 tabular-nums">
                          {c.protectedMarginPct}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
