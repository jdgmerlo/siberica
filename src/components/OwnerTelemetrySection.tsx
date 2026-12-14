import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bug,
  CalendarClock,
  CheckCircle2,
  Clock,
  Cpu,
  ExternalLink,
  Search,
  ShieldAlert,
  Sparkles,
  Store,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  formatARS,
  type AiUsageFeature,
  type OwnerTenantTelemetryItem,
  type OwnerTenantsTelemetryReport,
} from '../types.ts';

interface OwnerTelemetrySectionProps {
  report: OwnerTenantsTelemetryReport | null;
  loading: boolean;
  onRefresh: () => void;
  onInspectTenantErrors: (tenantId: number) => void;
}

const AI_FEATURE_META: Array<{ key: AiUsageFeature; label: string; colorClass: string; hex: string }> = [
  { key: 'diner_assistant', label: 'Mozo IA de Mesa', colorClass: 'bg-blue-600', hex: '#0066E6' },
  { key: 'admin_copilot', label: 'Copiloto Admin', colorClass: 'bg-sky-600', hex: '#0284c7' },
  { key: 'admin_insights', label: 'Diagnóstico Gerencial', colorClass: 'bg-indigo-600', hex: '#4f46e5' },
  { key: 'menu_engineering', label: 'Ingeniería de Menú', colorClass: 'bg-amber-600', hex: '#d97706' },
  { key: 'menu_importer', label: 'Importador de Carta', colorClass: 'bg-emerald-600', hex: '#059669' },
  { key: 'rag_embedding', label: 'Indexado de Carta', colorClass: 'bg-slate-600', hex: '#475569' },
];

const ACTIVITY_STATUS_META: Record<
  OwnerTenantTelemetryItem['activityStatus'],
  { label: string; badgeClass: string }
> = {
  active: { label: 'Activo', badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  low: { label: 'Uso bajo', badgeClass: 'border-amber-200 bg-amber-50 text-amber-800' },
  dormant: { label: 'Sin acceso reciente', badgeClass: 'border-red-200 bg-red-50 text-red-700' },
  never_logged_in: { label: 'Nunca ingresó', badgeClass: 'border-slate-200 bg-slate-100 text-slate-600' },
};

function formatCompactNumber(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(value);
}

function formatDateTimeShort(iso: string | null): string {
  if (!iso) return 'Sin registro';
  try {
    return new Date(iso).toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Sin registro';
  }
}

function healthColor(score: number): { bar: string; text: string; badge: string } {
  if (score >= 80) {
    return {
      bar: 'bg-emerald-600',
      text: 'text-emerald-700',
      badge: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    };
  }
  if (score >= 55) {
    return {
      bar: 'bg-amber-500',
      text: 'text-amber-700',
      badge: 'border-amber-200 bg-amber-50 text-amber-800',
    };
  }
  return {
    bar: 'bg-red-600',
    text: 'text-red-700',
    badge: 'border-red-200 bg-red-50 text-red-700',
  };
}

export function OwnerTelemetrySection({
  report,
  loading,
  onRefresh,
  onInspectTenantErrors,
}: OwnerTelemetrySectionProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [planFilter, setPlanFilter] = useState<string>('all');
  const [focusFilter, setFocusFilter] = useState<
    'all' | 'at_risk' | 'dormant' | 'with_errors' | 'high_tokens' | 'outdated_version'
  >('all');
  const [sortBy, setSortBy] = useState<
    'health_asc' | 'tokens_desc' | 'errors_desc' | 'orders_desc' | 'login_desc'
  >('tokens_desc');
  const [chartMetric, setChartMetric] = useState<'tokens_orders' | 'orders_errors'>('tokens_orders');
  const [hoveredDayIndex, setHoveredDayIndex] = useState<number | null>(null);
  const [selectedTenantId, setSelectedTenantId] = useState<number | null>(null);

  const filteredTenants = useMemo(() => {
    if (!report) return [];
    const q = searchTerm.trim().toLowerCase();
    const list = report.tenants.filter((t) => {
      if (planFilter !== 'all' && t.plan !== planFilter) return false;
      if (focusFilter === 'at_risk' && t.healthScore >= 70 && t.riskFlags.length === 0) {
        return false;
      }
      if (
        focusFilter === 'dormant' &&
        t.activityStatus !== 'dormant' &&
        t.activityStatus !== 'never_logged_in'
      ) {
        return false;
      }
      if (focusFilter === 'with_errors' && t.errorsOpen === 0) return false;
      if (focusFilter === 'high_tokens' && t.aiTotalTokens === 0 && t.aiUsageCount === 0) {
        return false;
      }
      if (focusFilter === 'outdated_version' && !t.isVersionOutdated) return false;

      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.slug.toLowerCase().includes(q) ||
        t.city.toLowerCase().includes(q) ||
        (t.adminEmail || '').toLowerCase().includes(q) ||
        t.lastLoginEmail.toLowerCase().includes(q)
      );
    });

    return list.sort((a, b) => {
      if (sortBy === 'health_asc') return a.healthScore - b.healthScore;
      if (sortBy === 'errors_desc') {
        return b.errorsOpen - a.errorsOpen || b.errorsTotal - a.errorsTotal;
      }
      if (sortBy === 'orders_desc') {
        return b.orders30d - a.orders30d || b.revenue30dCents - a.revenue30dCents;
      }
      if (sortBy === 'login_desc') {
        const ta = a.lastLoginAt ? new Date(a.lastLoginAt).getTime() : 0;
        const tb = b.lastLoginAt ? new Date(b.lastLoginAt).getTime() : 0;
        return tb - ta;
      }
      return b.aiTotalTokens - a.aiTotalTokens || b.orders30d - a.orders30d;
    });
  }, [report, searchTerm, planFilter, focusFilter, sortBy]);

  const selectedTenant = useMemo(() => {
    if (!report || selectedTenantId === null) return null;
    return report.tenants.find((t) => t.tenantId === selectedTenantId) || null;
  }, [report, selectedTenantId]);

  const topTokenTenants = useMemo(() => {
    if (!report) return [];
    return [...report.tenants]
      .sort((a, b) => b.aiTotalTokens - a.aiTotalTokens || b.aiUsageCount - a.aiUsageCount)
      .slice(0, 6);
  }, [report]);

  if (!report) {
    return (
      <section className="rounded-2xl border border-slate-200/90 bg-white p-8 text-center shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <Activity className="mx-auto h-7 w-7 text-blue-700" />
        <h2 className="mt-2 font-display text-base font-bold text-slate-900">
          {loading ? 'Cargando telemetría en tiempo real...' : 'Tablero de Control & Telemetría'}
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Reúne tokens consumidos por restaurante, errores reportados, inicios de sesión y uso operativo del SaaS.
        </p>
        <button
          type="button"
          onClick={onRefresh}
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#061B36] px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
        >
          Actualizar telemetría
        </button>
      </section>
    );
  }

  const { summary, dailySeries, tokensByFeatureGlobal, errorsByAppGlobal } = report;
  const maxDayTokens = Math.max(1, ...dailySeries.map((d) => d.tokensTotal));
  const maxDayOrders = Math.max(1, ...dailySeries.map((d) => d.ordersCount));
  const maxDayErrors = Math.max(1, ...dailySeries.map((d) => d.errorsCount));
  const maxTenantTokens = Math.max(1, ...topTokenTenants.map((t) => t.aiTotalTokens));
  const totalFeatureTokens = Math.max(
    1,
    tokensByFeatureGlobal.reduce((acc, f) => acc + f.tokens, 0),
  );
  const hoveredDay = hoveredDayIndex !== null ? dailySeries[hoveredDayIndex] : null;

  // SVG chart coordinate system (responsive viewBox)
  const svgW = 680;
  const svgH = 220;
  const padL = 36;
  const padR = 20;
  const padT = 18;
  const padB = 28;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const barStep = dailySeries.length > 0 ? plotW / dailySeries.length : plotW;
  const barW = Math.max(10, Math.min(24, barStep * 0.56));

  const ordersPolylinePoints = dailySeries
    .map((pt, i) => {
      const cx = padL + i * barStep + barStep / 2;
      const cy = padT + plotH - (pt.ordersCount / maxDayOrders) * plotH;
      return `${cx.toFixed(1)},${cy.toFixed(1)}`;
    })
    .join(' ');

  const errorsPolylinePoints = dailySeries
    .map((pt, i) => {
      const cx = padL + i * barStep + barStep / 2;
      const cy = padT + plotH - (pt.errorsCount / maxDayErrors) * plotH;
      return `${cx.toFixed(1)},${cy.toFixed(1)}`;
    })
    .join(' ');

  return (
    <section className="space-y-6">
      {/* HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold tracking-tight text-slate-900">
            Control Integral por Restaurante · Tokens, Errores, Uso y Accesos
          </h2>
          <p className="text-xs text-slate-500">
            Métricas reales desde la base operativa · Actualizado{' '}
            {formatDateTimeShort(report.generatedAt)} · Versión objetivo v{report.systemVersion}
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Activity className={`h-3.5 w-3.5 text-blue-700 ${loading ? 'animate-pulse' : ''}`} />
          Recalcular métricas
        </button>
      </div>

      {/* 5 SUMMARY KPI CARDS */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Tokens IA Consumidos
            </p>
            <Cpu className="h-4 w-4 text-blue-700" />
          </div>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-slate-900 tabular-nums">
            {formatCompactNumber(summary.totalTokensAllTime)}
          </p>
          <p className="mt-1 text-[11px] font-mono text-slate-500 tabular-nums">
            In {formatCompactNumber(summary.totalInputTokens)} · Out{' '}
            {formatCompactNumber(summary.totalOutputTokens)} · 30d:{' '}
            {formatCompactNumber(summary.tokensLast30d)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Errores Reportados
            </p>
            <Bug
              className={`h-4 w-4 ${summary.errorsOpen > 0 ? 'text-red-600' : 'text-emerald-600'}`}
            />
          </div>
          <p
            className={`mt-1.5 font-mono text-2xl font-extrabold tabular-nums ${
              summary.errorsOpen > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {summary.errorsOpen}{' '}
            <span className="text-sm font-semibold text-slate-500">
              abiertos / {summary.errorsTotal}
            </span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Críticos activos:{' '}
            <strong className={summary.errorsCriticalOpen > 0 ? 'text-red-700' : 'text-slate-700'}>
              {summary.errorsCriticalOpen}
            </strong>{' '}
            · Llamadas IA 30d: <span className="font-mono">{summary.aiCallsLast30d}</span>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Uso del Sistema (30 días)
            </p>
            <TrendingUp className="h-4 w-4 text-blue-700" />
          </div>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-slate-900 tabular-nums">
            {summary.orders30d} <span className="text-sm font-semibold text-slate-500">pedidos</span>
          </p>
          <p className="mt-1 text-[11px] font-mono text-slate-500 tabular-nums">
            GMV {formatARS(summary.revenue30dCents)} · {summary.invoices30d} fact. ·{' '}
            {summary.messagesSent30d} msgs
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Sesiones &amp; Retención
            </p>
            <Clock className="h-4 w-4 text-sky-700" />
          </div>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-slate-900 tabular-nums">
            {summary.activeLast7dCount}{' '}
            <span className="text-sm font-semibold text-slate-500">/ {summary.totalTenants} en 7d</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Últimas 24h: <strong className="text-emerald-700">{summary.activeLast24hCount}</strong> ·
            Dormidos/Sin login:{' '}
            <strong
              className={summary.dormantOrNeverCount > 0 ? 'text-amber-700' : 'text-slate-700'}
            >
              {summary.dormantOrNeverCount}
            </strong>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Salud Media SaaS
            </p>
            <ShieldAlert className="h-4 w-4 text-blue-700" />
          </div>
          <p
            className={`mt-1.5 font-mono text-2xl font-extrabold tabular-nums ${
              healthColor(summary.avgHealthScore).text
            }`}
          >
            {summary.avgHealthScore}{' '}
            <span className="text-sm font-semibold text-slate-400">/ 100</span>
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full ${healthColor(summary.avgHealthScore).bar}`}
              style={{ width: `${Math.max(4, Math.min(100, summary.avgHealthScore))}%` }}
            />
          </div>
        </div>
      </div>

      {/* CHARTS ROW */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 14-DAY INTERACTIVE DUAL CHART */}
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                <BarChart3 className="h-4 w-4 text-blue-700" />
                Actividad Diaria del SaaS (Últimos 14 días)
              </h3>
              <p className="text-[11px] text-slate-500">
                Pasá el cursor por cada día para inspeccionar tokens, pedidos, ingresos y fallos.
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setChartMetric('tokens_orders')}
                className={`rounded-lg px-2.5 py-1 transition-colors ${
                  chartMetric === 'tokens_orders'
                    ? 'bg-white text-blue-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tokens vs Pedidos
              </button>
              <button
                type="button"
                onClick={() => setChartMetric('orders_errors')}
                className={`rounded-lg px-2.5 py-1 transition-colors ${
                  chartMetric === 'orders_errors'
                    ? 'bg-white text-red-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Pedidos vs Errores
              </button>
            </div>
          </div>

          {/* LEGEND & LIVE TOOLTIP */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-3">
              {chartMetric === 'tokens_orders' ? (
                <>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-blue-800">
                    <span className="h-2.5 w-2.5 rounded-xs bg-blue-600" />
                    Tokens IA ({formatCompactNumber(maxDayTokens)} pico)
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                    <span className="h-0.5 w-3 bg-[#061B36]" />
                    Pedidos ({maxDayOrders} pico)
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-sky-800">
                    <span className="h-2.5 w-2.5 rounded-xs bg-sky-600" />
                    Pedidos ({maxDayOrders} pico)
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-red-700">
                    <span className="h-0.5 w-3 bg-red-600" />
                    Errores ({maxDayErrors} pico)
                  </span>
                </>
              )}
            </div>

            {hoveredDay ? (
              <div className="font-mono text-[11px] font-semibold text-slate-900 tabular-nums">
                {hoveredDay.label}: {formatCompactNumber(hoveredDay.tokensTotal)} tok ·{' '}
                {hoveredDay.ordersCount} ped · {formatARS(hoveredDay.revenueCents)} ·{' '}
                <span className={hoveredDay.errorsCount > 0 ? 'text-red-700' : 'text-emerald-700'}>
                  {hoveredDay.errorsCount} err
                </span>
              </div>
            ) : (
              <span className="text-slate-400">Hover sobre una barra para detalle diario</span>
            )}
          </div>

          <div className="mt-3 w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="h-56 w-full min-w-[500px]"
              role="img"
              aria-label="Gráfico diario de actividad SIBERICA"
            >
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const y = padT + plotH * (1 - frac);
                return (
                  <g key={frac}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={svgW - padR}
                      y2={y}
                      stroke="#E2E8F0"
                      strokeDasharray={frac === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={padL - 6}
                      y={y + 3}
                      textAnchor="end"
                      fontSize="9"
                      fill="#64748B"
                      fontFamily="monospace"
                    >
                      {chartMetric === 'tokens_orders'
                        ? formatCompactNumber(Math.round(maxDayTokens * frac))
                        : Math.round(maxDayOrders * frac)}
                    </text>
                  </g>
                );
              })}

              {dailySeries.map((pt, idx) => {
                const cx = padL + idx * barStep + barStep / 2;
                const val = chartMetric === 'tokens_orders' ? pt.tokensTotal : pt.ordersCount;
                const maxVal = chartMetric === 'tokens_orders' ? maxDayTokens : maxDayOrders;
                const h = Math.max(pt.tokensTotal > 0 || pt.ordersCount > 0 ? 3 : 0, (val / maxVal) * plotH);
                const x = cx - barW / 2;
                const y = padT + plotH - h;
                const isHovered = hoveredDayIndex === idx;
                return (
                  <g
                    key={pt.date}
                    onMouseEnter={() => setHoveredDayIndex(idx)}
                    onMouseLeave={() => setHoveredDayIndex(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={padL + idx * barStep}
                      y={padT}
                      width={barStep}
                      height={plotH + padB}
                      fill={isHovered ? 'rgba(13, 148, 136, 0.06)' : 'transparent'}
                    />
                    <rect
                      x={x}
                      y={y}
                      width={barW}
                      height={h}
                      rx={4}
                      fill={
                        chartMetric === 'tokens_orders'
                          ? isHovered
                            ? '#0066E6'
                            : '#16A3F7'
                          : isHovered
                            ? '#0369A1'
                            : '#0EA5E9'
                      }
                    />
                    {idx % 2 === 0 || isHovered ? (
                      <text
                        x={cx}
                        y={svgH - 8}
                        textAnchor="middle"
                        fontSize="9"
                        fill={isHovered ? '#061B36' : '#64748B'}
                        fontWeight={isHovered ? '700' : '500'}
                        fontFamily="monospace"
                      >
                        {pt.label}
                      </text>
                    ) : null}
                  </g>
                );
              })}

              {dailySeries.length > 1 && (
                <polyline
                  fill="none"
                  stroke={chartMetric === 'tokens_orders' ? '#061B36' : '#DC2626'}
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={
                    chartMetric === 'tokens_orders' ? ordersPolylinePoints : errorsPolylinePoints
                  }
                />
              )}

              {dailySeries.map((pt, idx) => {
                const cx = padL + idx * barStep + barStep / 2;
                const cy =
                  chartMetric === 'tokens_orders'
                    ? padT + plotH - (pt.ordersCount / maxDayOrders) * plotH
                    : padT + plotH - (pt.errorsCount / maxDayErrors) * plotH;
                const hasErrorDot = chartMetric === 'tokens_orders' && pt.errorsCount > 0;
                return (
                  <g key={`dot-${pt.date}`}>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={hoveredDayIndex === idx ? 4.5 : 3}
                      fill={chartMetric === 'tokens_orders' ? '#061B36' : '#DC2626'}
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                    />
                    {hasErrorDot && (
                      <circle
                        cx={cx}
                        cy={padT + 5}
                        r={3.5}
                        fill="#DC2626"
                        stroke="#FFFFFF"
                        strokeWidth="1"
                      />
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* TOP CONSUMPTION + FEATURE BREAKDOWN */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
              <Sparkles className="h-4 w-4 text-blue-700" />
              Top Restaurantes por Consumo de Tokens IA
            </h3>
            <div className="mt-3 space-y-2.5">
              {topTokenTenants.map((t) => {
                const barWidth = Math.max(
                  t.aiTotalTokens > 0 ? 4 : 0,
                  Math.round((t.aiTotalTokens / maxTenantTokens) * 100),
                );
                return (
                  <button
                    key={t.tenantId}
                    type="button"
                    onClick={() => setSelectedTenantId(t.tenantId)}
                    className="block w-full rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 text-left transition-colors hover:border-sky-300 hover:bg-sky-50/40"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-bold text-slate-900">
                        {t.name}{' '}
                        <span className="font-normal text-slate-500">({t.plan})</span>
                      </span>
                      <span className="font-mono font-bold text-blue-800 tabular-nums shrink-0">
                        {formatCompactNumber(t.aiTotalTokens)} tok
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                      <div
                        className="h-full rounded-full bg-blue-600"
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-slate-500">
                      <span>
                        In {formatCompactNumber(t.aiInputTokens)} · Out{' '}
                        {formatCompactNumber(t.aiOutputTokens)} · {t.aiCallsTotal} llamadas
                      </span>
                      <span>
                        Cupo mes: {t.aiUsageCount}/{t.monthlyAiLimit || '—'} ({t.aiQuotaPct}%)
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Tokens por Módulo IA
              </h4>
              <div className="mt-2.5 space-y-2">
                {AI_FEATURE_META.map((feat) => {
                  const row = tokensByFeatureGlobal.find((x) => x.feature === feat.key);
                  const tokens = row?.tokens || 0;
                  const pct = Math.round((tokens / totalFeatureTokens) * 100);
                  return (
                    <div key={feat.key} className="space-y-1 text-[11px]">
                      <div className="flex items-center justify-between">
                        <span className="truncate text-slate-700">{feat.label}</span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatCompactNumber(tokens)} ({pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full ${feat.colorClass}`}
                          style={{ width: `${Math.max(tokens > 0 ? 4 : 0, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Errores por App Fuente
              </h4>
              {errorsByAppGlobal.length === 0 ? (
                <p className="mt-4 text-xs text-emerald-700 font-medium">
                  Sin errores registrados en ninguna app.
                </p>
              ) : (
                <div className="mt-2.5 space-y-2">
                  {errorsByAppGlobal.slice(0, 6).map((item) => (
                    <div
                      key={item.sourceApp}
                      className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-xs"
                    >
                      <span className="font-mono font-semibold text-slate-800">
                        /{item.sourceApp}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums">
                        <strong className={item.open > 0 ? 'text-red-700' : 'text-emerald-700'}>
                          {item.open} ab.
                        </strong>{' '}
                        <span className="text-slate-400">/ {item.total}</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* CLICKED TENANT DETAIL INSPECTOR */}
      {selectedTenant && (
        <div className="rounded-2xl border-2 border-blue-600/40 bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Store className="h-4 w-4 text-blue-700" />
                <h3 className="font-display text-base font-extrabold text-slate-900">
                  {selectedTenant.name}
                </h3>
                <span className="rounded-md bg-[#061B36] px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                  {selectedTenant.plan}
                </span>
                <span
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                    healthColor(selectedTenant.healthScore).badge
                  }`}
                >
                  Salud {selectedTenant.healthScore}/100
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                /{selectedTenant.slug} · {selectedTenant.city} · Admin:{' '}
                <span className="font-mono text-slate-700">
                  {selectedTenant.adminEmail || 'Sin admin asignado'}
                </span>{' '}
                · Último login:{' '}
                <strong className="text-slate-800">
                  {formatDateTimeShort(selectedTenant.lastLoginAt)}
                </strong>
                {selectedTenant.lastLoginEmail ? ` (${selectedTenant.lastLoginEmail})` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {selectedTenant.errorsOpen > 0 && (
                <button
                  type="button"
                  onClick={() => onInspectTenantErrors(selectedTenant.tenantId)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100"
                >
                  <Bug className="h-3.5 w-3.5" />
                  Ver {selectedTenant.errorsOpen} fallos
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedTenantId(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Cerrar detalle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2 text-xs">
              <p className="font-bold uppercase tracking-wider text-slate-600 text-[11px]">
                Consumo IA por Módulo
              </p>
              <div className="flex items-center justify-between font-mono text-[11px] text-slate-600">
                <span>Total histórico:</span>
                <strong className="text-slate-900">
                  {selectedTenant.aiTotalTokens.toLocaleString('es-AR')} tokens
                </strong>
              </div>
              <div className="flex items-center justify-between font-mono text-[11px] text-slate-600">
                <span>Últimos 30 días:</span>
                <strong className="text-blue-800">
                  {selectedTenant.aiTokensLast30d.toLocaleString('es-AR')} ({selectedTenant.aiCallsLast30d} llam.)
                </strong>
              </div>
              <div className="pt-1 border-t border-slate-200 space-y-1">
                {AI_FEATURE_META.map((feat) => (
                  <div key={feat.key} className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-600">{feat.label}</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {(selectedTenant.tokensByFeature[feat.key] || 0).toLocaleString('es-AR')}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2 text-xs">
              <p className="font-bold uppercase tracking-wider text-slate-600 text-[11px]">
                Operación &amp; Capacidad del Plan
              </p>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-lg bg-white p-2 border border-slate-100">
                  <p className="text-slate-500">Pedidos 30d / Total</p>
                  <p className="font-mono font-bold text-slate-900">
                    {selectedTenant.orders30d} / {selectedTenant.ordersTotal}
                  </p>
                </div>
                <div className="rounded-lg bg-white p-2 border border-slate-100">
                  <p className="text-slate-500">Facturas 30d</p>
                  <p className="font-mono font-bold text-slate-900">
                    {selectedTenant.invoices30dCount} ({selectedTenant.openRegistersCount} caja ab.)
                  </p>
                </div>
                <div className="rounded-lg bg-white p-2 border border-slate-100">
                  <p className="text-slate-500">Mesas / Sucursales</p>
                  <p className="font-mono font-bold text-slate-900">
                    {selectedTenant.tablesCount}/{selectedTenant.maxTables} · {selectedTenant.branchesCount}/
                    {selectedTenant.maxBranches}
                  </p>
                </div>
                <div className="rounded-lg bg-white p-2 border border-slate-100">
                  <p className="text-slate-500">Platos / Staff</p>
                  <p className="font-mono font-bold text-slate-900">
                    {selectedTenant.productsCount}/{selectedTenant.maxProducts} · {selectedTenant.staffCount}/
                    {selectedTenant.maxStaffUsers}
                  </p>
                </div>
                <div className="rounded-lg bg-white p-2 border border-slate-100">
                  <p className="text-slate-500">Reservas / Feedback</p>
                  <p className="font-mono font-bold text-slate-900">
                    {selectedTenant.reservationsTotal} ({selectedTenant.reservationsUpcoming} próx) ·{' '}
                    {selectedTenant.avgRating !== null ? `★ ${selectedTenant.avgRating}` : 's/d'}
                  </p>
                </div>
                <div className="rounded-lg bg-white p-2 border border-slate-100">
                  <p className="text-slate-500">Auditoría &amp; Mensajes 30d</p>
                  <p className="font-mono font-bold text-slate-900">
                    {selectedTenant.auditActions30d} · {selectedTenant.messagesSent30d} msgs
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2 text-xs">
              <p className="font-bold uppercase tracking-wider text-slate-600 text-[11px]">
                Estabilidad, Errores y Alertas
              </p>
              <div className="flex flex-wrap gap-1.5">
                <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px]">
                  Nuevos: <strong>{selectedTenant.errorsNew}</strong>
                </span>
                <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[11px] text-amber-800">
                  En revisión: <strong>{selectedTenant.errorsInvestigating}</strong>
                </span>
                <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] text-emerald-700">
                  Resueltos: <strong>{selectedTenant.errorsResolved}</strong>
                </span>
              </div>
              {Object.keys(selectedTenant.errorsByApp).length > 0 && (
                <div className="pt-1 space-y-1 text-[11px]">
                  <p className="font-semibold text-slate-600">Distribución de fallos por módulo:</p>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(selectedTenant.errorsByApp).map(([appName, cnt]) => (
                      <span
                        key={appName}
                        className="rounded-md border border-red-200 bg-red-50 px-2 py-0.5 font-mono text-red-800"
                      >
                        /{appName}: {cnt}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              <div className="pt-1 border-t border-slate-200">
                <p className="font-semibold text-slate-600 text-[11px] mb-1">Alertas activas:</p>
                {selectedTenant.riskFlags.length === 0 ? (
                  <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Operación saludable sin alertas de riesgo.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {selectedTenant.riskFlags.map((flag) => (
                      <span
                        key={flag}
                        className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900"
                      >
                        <AlertTriangle className="h-3 w-3 text-amber-700" />
                        {flag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FILTER BAR + FULL RESTAURANT TELEMETRY MATRIX */}
      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-blue-700" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Matriz de Control por Restaurante ({filteredTenants.length})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar local, ciudad o email..."
                className="w-48 rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pl-8 pr-2.5 text-xs text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </div>

            <select
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-700 focus:bg-white focus:outline-none"
            >
              <option value="all">Todos los planes</option>
              <option value="Starter">Starter Free</option>
              <option value="Pro">Pro</option>
              <option value="Enterprise">Enterprise</option>
            </select>

            <select
              value={focusFilter}
              onChange={(e) =>
                setFocusFilter(
                  e.target.value as
                    | 'all'
                    | 'at_risk'
                    | 'dormant'
                    | 'with_errors'
                    | 'high_tokens'
                    | 'outdated_version',
                )
              }
              className="rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-700 focus:bg-white focus:outline-none"
            >
              <option value="all">Todos los estados</option>
              <option value="at_risk">Con alertas / Riesgo</option>
              <option value="with_errors">Con errores abiertos</option>
              <option value="dormant">Sin acceso reciente / Nunca</option>
              <option value="high_tokens">Con consumo IA</option>
              <option value="outdated_version">Versión desactualizada</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(
                  e.target.value as
                    | 'health_asc'
                    | 'tokens_desc'
                    | 'errors_desc'
                    | 'orders_desc'
                    | 'login_desc',
                )
              }
              className="rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-blue-700 focus:bg-white focus:outline-none"
            >
              <option value="tokens_desc">Orden: Más tokens IA</option>
              <option value="errors_desc">Orden: Más errores abiertos</option>
              <option value="orders_desc">Orden: Más uso (pedidos 30d)</option>
              <option value="login_desc">Orden: Login más reciente</option>
              <option value="health_asc">Orden: Menor salud primero</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/80 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">Restaurante / Plan</th>
                <th className="px-3 py-3">Salud &amp; Alertas</th>
                <th className="px-3 py-3">Último Inicio Sesión</th>
                <th className="px-3 py-3">Tokens IA (In / Out / Cupo)</th>
                <th className="px-3 py-3">Uso Sistema (30d)</th>
                <th className="px-3 py-3">Errores</th>
                <th className="px-4 py-3 text-right">Detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTenants.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-500">
                    No hay restaurantes que coincidan con el filtro seleccionado.
                  </td>
                </tr>
              ) : (
                filteredTenants.map((t) => {
                  const actMeta = ACTIVITY_STATUS_META[t.activityStatus];
                  const hc = healthColor(t.healthScore);
                  const isSelected = selectedTenantId === t.tenantId;
                  return (
                    <tr
                      key={t.tenantId}
                      className={`transition-colors ${
                        isSelected ? 'bg-sky-50/50' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-slate-900">{t.name}</span>
                          <span className="rounded-md bg-[#061B36] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                            {t.plan}
                          </span>
                          {t.status !== 'active' && (
                            <span className="rounded-md border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                              Suspendido
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                          /{t.slug} · v{t.appVersion}
                          {t.isVersionOutdated && (
                            <span className="ml-1 text-amber-700 font-semibold">(desact.)</span>
                          )}
                        </p>
                      </td>

                      <td className="px-3 py-3 align-top">
                        <div className="flex items-center gap-2">
                          <span className={`font-mono font-extrabold tabular-nums ${hc.text}`}>
                            {t.healthScore}%
                          </span>
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full ${hc.bar}`}
                              style={{ width: `${Math.max(4, t.healthScore)}%` }}
                            />
                          </div>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {t.riskFlags.slice(0, 2).map((flag) => (
                            <span
                              key={flag}
                              className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800"
                            >
                              {flag}
                            </span>
                          ))}
                        </div>
                      </td>

                      <td className="px-3 py-3 align-top">
                        <div className="flex items-center gap-1.5">
                          <CalendarClock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span className="font-mono text-[11px] font-semibold text-slate-800">
                            {formatDateTimeShort(t.lastLoginAt)}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${actMeta.badgeClass}`}
                          >
                            {actMeta.label}
                          </span>
                          {t.daysSinceLastLogin !== null && (
                            <span className="font-mono text-[10px] text-slate-500">
                              hace {t.daysSinceLastLogin}d
                            </span>
                          )}
                        </div>
                        {t.lastLoginEmail && (
                          <p className="mt-0.5 truncate max-w-[180px] font-mono text-[10px] text-slate-400">
                            {t.lastLoginEmail}
                          </p>
                        )}
                      </td>

                      <td className="px-3 py-3 align-top">
                        <p className="font-mono font-bold text-slate-900 tabular-nums">
                          {t.aiTotalTokens.toLocaleString('es-AR')} tok
                        </p>
                        <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                          In {formatCompactNumber(t.aiInputTokens)} · Out{' '}
                          {formatCompactNumber(t.aiOutputTokens)} · {t.aiCallsLast30d} llam. 30d
                        </p>
                        <p className="font-mono text-[10px] text-blue-800 tabular-nums">
                          Cupo mes: {t.aiUsageCount}/{t.monthlyAiLimit || '—'} ({t.aiQuotaPct}%)
                        </p>
                      </td>

                      <td className="px-3 py-3 align-top">
                        <p className="font-mono font-bold text-slate-900 tabular-nums">
                          {t.orders30d} ped · {formatARS(t.revenue30dCents)}
                        </p>
                        <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                          {t.invoices30dCount} fact · {t.reservationsTotal} res · {t.messagesSent30d}{' '}
                          msgs
                        </p>
                        <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                          Capacidad plan: {t.capacitySaturationPct}% ({t.tablesCount} mesas)
                        </p>
                      </td>

                      <td className="px-3 py-3 align-top">
                        <p
                          className={`font-mono font-bold tabular-nums ${
                            t.errorsOpen > 0 ? 'text-red-700' : 'text-emerald-700'
                          }`}
                        >
                          {t.errorsOpen} abiertos{' '}
                          <span className="font-normal text-slate-400">/ {t.errorsTotal}</span>
                        </p>
                        {t.errorsCriticalOpen > 0 && (
                          <p className="font-mono text-[10px] font-bold text-red-700">
                            {t.errorsCriticalOpen} críticos
                          </p>
                        )}
                        <p className="font-mono text-[10px] text-slate-500">
                          Últ. 7d: {t.errorsLast7d}
                        </p>
                      </td>

                      <td className="px-4 py-3 align-top text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedTenantId(isSelected ? null : t.tenantId)
                          }
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                            isSelected
                              ? 'bg-blue-700 text-white'
                              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {isSelected ? 'Ocultar' : 'Inspeccionar'}
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
