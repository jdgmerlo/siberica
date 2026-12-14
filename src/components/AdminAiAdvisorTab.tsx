import {
  AlertTriangle,
  Bot,
  Clock,
  Crown,
  Flame,
  Lightbulb,
  Lock,
  RefreshCw,
  Send,
  Sparkles,
  TrendingUp,
  Utensils,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  formatARS,
  type AdminAiInsights,
  type AdminAnalyticsSnapshot,
  type RagRetrievalMeta,
} from '../types.ts';

interface AdminAiAdvisorTabProps {
  tenantId: number;
  authToken: string;
  aiAssistantEnabled?: boolean;
  onUpgradePlan?: () => void;
  onError: (msg: string) => void;
}

interface CopilotMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

const QUICK_PROMPTS = [
  '¿Qué platos me conviene promocionar hoy según las ventas?',
  '¿Cómo puedo aumentar el ticket promedio de las mesas?',
  '¿En qué horarios pico debería reforzar cocina y mozos?',
  'Armame 2 ideas de combos con los platos de menor rotación.',
];

export function AdminAiAdvisorTab({
  tenantId,
  authToken,
  aiAssistantEnabled = true,
  onUpgradePlan,
  onError,
}: AdminAiAdvisorTabProps) {
  const [stats, setStats] = useState<AdminAnalyticsSnapshot | null>(null);
  const [loadingStats, setLoadingStats] = useState(true);

  const [insights, setInsights] = useState<AdminAiInsights | null>(null);
  const [insightsRagMeta, setInsightsRagMeta] = useState<RagRetrievalMeta | null>(null);
  const [insightsGeneratedAt, setInsightsGeneratedAt] = useState<string | null>(null);
  const [loadingInsights, setLoadingInsights] = useState(false);

  const [chatHistory, setChatHistory] = useState<CopilotMessage[]>([]);
  const [chatRagMeta, setChatRagMeta] = useState<RagRetrievalMeta | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);

  const loadAnalytics = useCallback(async () => {
    setLoadingStats(true);
    try {
      const res = await fetch(`/api/admin/ai/analytics?tenantId=${tenantId}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudieron cargar las métricas en tiempo real.');
      }
      setStats(data.stats as AdminAnalyticsSnapshot);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error cargando analítica.');
    } finally {
      setLoadingStats(false);
    }
  }, [tenantId, authToken, onError]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const handleGenerateInsights = async () => {
    if (!aiAssistantEnabled) return;
    setLoadingInsights(true);
    onError('');
    try {
      const res = await fetch('/api/admin/ai/insights', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ tenantId }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo generar el diagnóstico IA.');
      }
      if (data.stats) setStats(data.stats as AdminAnalyticsSnapshot);
      setInsights(data.insights as AdminAiInsights);
      setInsightsRagMeta((data.ragMeta as RagRetrievalMeta) || null);
      setInsightsGeneratedAt(data.generatedAt || new Date().toISOString());
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error consultando el asesor IA.');
    } finally {
      setLoadingInsights(false);
    }
  };

  const sendCopilotMessage = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || sendingChat || !aiAssistantEnabled) return;

    const userMsg: CopilotMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
    };
    const nextHistory = [...chatHistory, userMsg];
    setChatHistory(nextHistory);
    setChatInput('');
    setSendingChat(true);
    onError('');

    try {
      const res = await fetch('/api/admin/ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          tenantId,
          message: clean,
          history: chatHistory.slice(-8).map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo consultar al copiloto IA.');
      }
      if (data.ragMeta) setChatRagMeta(data.ragMeta as RagRetrievalMeta);
      setChatHistory((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: String(data.reply || ''),
        },
      ]);
    } catch (err) {
      const errText =
        err instanceof Error ? err.message : 'Ocurrió un error al consultar al copiloto IA.';
      setChatHistory((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'assistant', text: errText },
      ]);
    } finally {
      setSendingChat(false);
    }
  };

  const handleChatSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendCopilotMessage(chatInput);
  };

  const maxDishUnits = Math.max(1, ...(stats?.topDishes.map((d) => d.unitsSold) || [1]));
  const maxCatRevenue = Math.max(1, ...(stats?.categoryDemand.map((c) => c.revenueCents) || [1]));

  return (
    <div className="space-y-6">
      {/* HEADER BAR + AI TRIGGER */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-200/70 bg-sky-50 text-blue-700">
            <TrendingUp className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-extrabold tracking-tight text-slate-900">
              Inicio &amp; Resumen en Tiempo Real
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
              Métricas vivas del restaurante — ventas del día, ocupación del salón, platos estrella,
              cocina y caja — con consultor inteligente IA.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAnalytics()}
            disabled={loadingStats}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingStats ? 'animate-spin' : ''}`} />
            Actualizar Datos
          </button>
          {aiAssistantEnabled ? (
            <button
              type="button"
              onClick={() => void handleGenerateInsights()}
              disabled={loadingInsights}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-800 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {loadingInsights ? 'Analizando restaurante...' : 'Analizar Restaurante con IA'}
            </button>
          ) : (
            onUpgradePlan && (
              <button
                type="button"
                onClick={onUpgradePlan}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-amber-600 px-4 text-xs font-bold text-white shadow-xs transition-colors hover:bg-amber-700"
              >
                <Crown className="h-3.5 w-3.5" />
                Desbloquear Asesor IA (Pro)
              </button>
            )
          )}
        </div>
      </section>

      {/* REAL-TIME KPI GRID (DISPONIBLE EN TODOS LOS PLANES) */}
      {stats && (
        <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Ventas de Hoy
            </p>
            <p className="mt-1.5 font-mono text-2xl font-extrabold text-blue-800 tabular-nums">
              {formatARS(stats.todayRevenueCents)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {stats.todayOrders} pedidos hoy · {stats.totalOrders} históricos
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Ticket Promedio
            </p>
            <p className="mt-1.5 font-mono text-2xl font-extrabold text-slate-900 tabular-nums">
              {formatARS(stats.averageTicketCents)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Acumulado: {formatARS(stats.totalRevenueCents)}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Ocupación del Salón
            </p>
            <p className="mt-1.5 font-mono text-2xl font-extrabold text-slate-900 tabular-nums">
              {stats.occupancyRatePct}%
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {stats.occupiedTables} ocupadas · {stats.reservedTables} reservadas ·{' '}
              {stats.availableTables} libres
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Pulso Cocina &amp; Caja
            </p>
            <p className="mt-1.5 font-mono text-2xl font-extrabold text-amber-700 tabular-nums">
              {stats.activeKitchenOrders} activas
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {stats.unpaidOrdersCount} sin cobrar · Caja{' '}
              <strong>{stats.openRegisterStatus === 'open' ? 'Abierta' : 'Cerrada'}</strong>
            </p>
          </div>
        </section>
      )}

      {/* STRUCTURED AI INSIGHTS PANEL */}
      {aiAssistantEnabled && insights && (
        <section className="rounded-2xl border border-sky-200/90 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-blue-700" />
              <h3 className="font-display text-sm font-extrabold tracking-tight text-slate-900">
                Diagnóstico Ejecutivo &amp; Recomendaciones IA
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {insightsRagMeta && (
                <span className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-blue-800">
                  Análisis inteligente · {insightsRagMeta.retrievedChunks}/
                  {insightsRagMeta.totalIndexedChunks} bloques
                </span>
              )}
              {insightsGeneratedAt && (
                <span className="font-mono text-[11px] text-slate-400">
                  Generado {new Date(insightsGeneratedAt).toLocaleTimeString('es-AR')}
                </span>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-sky-100 bg-sky-50/60 p-4 text-sm leading-relaxed text-slate-800">
            {insights.executiveSummary}
          </div>

          {insights.alerts.length > 0 && (
            <div className="space-y-2">
              <h4 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-600">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                Alertas Operativas
              </h4>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {insights.alerts.map((al, i) => {
                  const sevStyle =
                    al.severity === 'high'
                      ? 'border-red-200 bg-red-50 text-red-900'
                      : al.severity === 'medium'
                        ? 'border-amber-200 bg-amber-50 text-amber-900'
                        : 'border-sky-200 bg-sky-50 text-sky-900';
                  return (
                    <div key={i} className={`rounded-xl border p-3.5 text-xs ${sevStyle}`}>
                      <p className="font-extrabold">{al.title}</p>
                      <p className="mt-1 leading-relaxed opacity-90">{al.detail}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="space-y-2.5">
              <h4 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-600">
                <Utensils className="h-3.5 w-3.5 text-blue-700" />
                Recomendaciones de Platos &amp; Carta
              </h4>
              {insights.dishRecommendations.map((rec, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{rec.dishName}</span>
                    <span className="rounded-md bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                      {rec.category}
                    </span>
                  </div>
                  <p className="text-slate-600">{rec.reason}</p>
                  <p className="font-semibold text-blue-800">
                    Acción sugerida: {rec.suggestedAction}
                  </p>
                </div>
              ))}
            </div>

            <div className="space-y-2.5">
              <h4 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-600">
                <Lightbulb className="h-3.5 w-3.5 text-amber-600" />
                Tips de Gestión &amp; Rentabilidad
              </h4>
              {insights.managementTips.map((tip, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{tip.title}</span>
                    <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                      {tip.area} · {tip.impact}
                    </span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">{tip.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* LIVE ANALYTICS BREAKDOWNS + COPILOT CHAT */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 space-y-5">
          {/* TOP DISHES */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <Flame className="h-4 w-4 text-amber-600" />
                Platos Estrella (Más Vendidos)
              </h3>
              <span className="text-[11px] text-slate-400">Datos en vivo</span>
            </div>

            {!stats || stats.topDishes.length === 0 ? (
              <p className="py-4 text-xs text-slate-500">
                Todavía no hay pedidos suficientes para rankear los platos más vendidos.
              </p>
            ) : (
              <div className="space-y-2.5">
                {stats.topDishes.map((dish) => {
                  const pct = Math.max(8, Math.round((dish.unitsSold / maxDishUnits) * 100));
                  return (
                    <div key={dish.productId} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-800">
                          {dish.name}{' '}
                          <span className="font-normal text-slate-400">({dish.categoryName})</span>
                        </span>
                        <span className="font-mono font-semibold text-slate-700 tabular-nums">
                          {dish.unitsSold} uds · {formatARS(dish.revenueCents)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-blue-700"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* LOW ROTATION & CATEGORY DEMAND */}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <TrendingUp className="h-4 w-4 text-blue-700" />
                Demanda por Categoría
              </h3>
              {!stats || stats.categoryDemand.length === 0 ? (
                <p className="text-xs text-slate-500">Sin ventas registradas aún.</p>
              ) : (
                <div className="space-y-2.5">
                  {stats.categoryDemand.map((cat) => {
                    const pct = Math.max(8, Math.round((cat.revenueCents / maxCatRevenue) * 100));
                    return (
                      <div key={cat.name} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-semibold text-slate-800">{cat.name}</span>
                          <span className="font-mono text-slate-600 tabular-nums">
                            {formatARS(cat.revenueCents)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-slate-800"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <Clock className="h-4 w-4 text-slate-700" />
                Horarios Pico &amp; Baja Rotación
              </h3>

              {stats && stats.peakHours.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {stats.peakHours.map((h) => (
                    <span
                      key={h.hourLabel}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-700"
                    >
                      {h.hourLabel} ({h.ordersCount})
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">Sin franjas horarias con pedidos aún.</p>
              )}

              {stats && stats.lowRotationDishes.length > 0 && (
                <div className="border-t border-slate-100 pt-2.5 space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Menor Rotación (Oportunidad de Promo)
                  </p>
                  {stats.lowRotationDishes.slice(0, 4).map((d) => (
                    <div
                      key={d.productId}
                      className="flex items-center justify-between text-xs text-slate-600"
                    >
                      <span className="truncate">{d.name}</span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {d.unitsSold} uds
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* INTERACTIVE COPILOT CHAT */}
        <aside className="lg:col-span-5 flex flex-col rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/50 px-4 py-3.5">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-blue-700" />
              <h3 className="font-display text-sm font-extrabold tracking-tight text-slate-900">
                Consultor IA del Dueño
              </h3>
            </div>
            <span className="font-mono text-[10px] font-medium text-slate-500">
              {!aiAssistantEnabled
                ? 'Disponible desde Plan Pro'
                : chatRagMeta
                  ? `Análisis inteligente · ${chatRagMeta.retrievedChunks}/${chatRagMeta.totalIndexedChunks} bloques`
                  : 'Análisis inteligente'}
            </span>
          </div>

          {!aiAssistantEnabled ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-700">
                <Lock className="h-5 w-5" />
              </div>
              <div className="space-y-1 max-w-xs">
                <p className="text-sm font-extrabold text-slate-900">
                  Consultor IA y Diagnóstico Ejecutivo
                </p>
                <p className="text-xs leading-relaxed text-slate-500">
                  Los indicadores en vivo de tu local siempre son gratuitos. Activá el Consultor IA
                  para recibir recomendaciones personalizadas de carta, precios y horarios pico.
                </p>
              </div>
              {onUpgradePlan && (
                <button
                  type="button"
                  onClick={onUpgradePlan}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-amber-600 px-4 text-xs font-bold text-white hover:bg-amber-700"
                >
                  <Crown className="h-3.5 w-3.5" />
                  Activar en Plan Pro
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="border-b border-slate-100 bg-slate-50/60 p-3 flex flex-wrap gap-1.5">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={sendingChat}
                    onClick={() => void sendCopilotMessage(q)}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-left text-[11px] font-medium text-slate-700 transition-colors hover:border-blue-600 hover:text-blue-800 disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <div className="min-h-[260px] max-h-[380px] flex-1 space-y-3 overflow-y-auto p-4">
                {chatHistory.length === 0 && (
                  <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-3.5 text-xs leading-relaxed text-slate-600">
                    Preguntame lo que necesites para optimizar tu restaurante: sugerencias de platos
                    del día, precios, promociones para horarios flojos o control de caja y personal.
                  </div>
                )}

                {chatHistory.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[90%] whitespace-pre-line rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'border border-slate-200/70 bg-slate-50 text-slate-800'
                      }`}
                    >
                      {m.text}
                    </div>
                  </div>
                ))}

                {sendingChat && (
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <Bot className="h-3.5 w-3.5 text-blue-700" />
                    Analizando métricas del restaurante...
                  </div>
                )}
              </div>

              <form
                onSubmit={handleChatSubmit}
                className="flex items-center gap-2 border-t border-slate-100 bg-slate-50/40 p-3"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Ej: ¿Qué promo puedo lanzar hoy a la noche?"
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 transition-colors focus:border-blue-700 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sendingChat || !chatInput.trim()}
                  className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl bg-blue-700 px-3 text-white shadow-xs transition-colors hover:bg-blue-800 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
