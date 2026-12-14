import {
  AlertTriangle,
  CheckCircle2,
  Package,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  formatARS,
  type SimpleProductStockItem,
  type StockMovementRecord,
} from '../types.ts';

interface AdminStockMenuEngTabProps {
  tenantId: number;
  authToken: string;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
}

const MOVEMENT_TYPE_LABELS: Record<StockMovementRecord['type'], string> = {
  purchase: 'Reposición',
  order_deduction: 'Venta (descuento auto)',
  order_restore: 'Devolución por cancelación',
  waste: 'Merma / Rotura',
  adjustment: 'Ajuste manual',
};

export function AdminStockMenuEngTab({
  tenantId,
  authToken,
  onRefresh,
  onFeedback,
  onError,
}: AdminStockMenuEngTabProps) {
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<SimpleProductStockItem[]>([]);
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);
  const [search, setSearch] = useState('');
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [busyProductId, setBusyProductId] = useState<number | null>(null);
  const [minDraftById, setMinDraftById] = useState<Record<number, string>>({});
  const [setDraftById, setSetDraftById] = useState<Record<number, string>>({});

  const authHeaders = useMemo(
    () => ({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    }),
    [authToken],
  );

  const loadData = useCallback(async () => {
    if (!authToken || !tenantId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/stock?tenantId=${tenantId}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo cargar el stock.');
      const nextItems: SimpleProductStockItem[] = data.items || [];
      setItems(nextItems);
      setMovements(data.movements || []);
      const nextMins: Record<number, string> = {};
      const nextSets: Record<number, string> = {};
      for (const it of nextItems) {
        nextMins[it.productId] = String(it.minUnits);
        nextSets[it.productId] = String(it.currentUnits);
      }
      setMinDraftById(nextMins);
      setSetDraftById(nextSets);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error cargando control de stock.');
    } finally {
      setLoading(false);
    }
  }, [authToken, tenantId, onError]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleToggleTracked = async (item: SimpleProductStockItem) => {
    setBusyProductId(item.productId);
    onError('');
    try {
      const nextTracked = !item.tracked;
      const res = await fetch('/api/admin/stock/simple', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId,
          productId: item.productId,
          tracked: nextTracked,
          currentUnits: item.currentUnits,
          minUnits: Number(minDraftById[item.productId] ?? item.minUnits) || 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo actualizar el control de stock.');
      await Promise.all([loadData(), onRefresh()]);
      onFeedback(
        nextTracked
          ? `Stock por unidad activado para "${item.productName}".`
          : `Control de stock desactivado para "${item.productName}".`,
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error actualizando stock.');
    } finally {
      setBusyProductId(null);
    }
  };

  const handleSaveMinUnits = async (item: SimpleProductStockItem) => {
    setBusyProductId(item.productId);
    onError('');
    try {
      const minUnits = Math.max(0, Math.floor(Number(minDraftById[item.productId] ?? item.minUnits) || 0));
      const res = await fetch('/api/admin/stock/simple', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId,
          productId: item.productId,
          tracked: true,
          minUnits,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar el stock mínimo.');
      await loadData();
      onFeedback(`Mínimo actualizado a ${minUnits} un. para "${item.productName}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error guardando mínimo.');
    } finally {
      setBusyProductId(null);
    }
  };

  const handleAdjustUnits = async (
    item: SimpleProductStockItem,
    mode: 'restock' | 'waste' | 'set',
    units: number,
    notes: string,
  ) => {
    setBusyProductId(item.productId);
    onError('');
    try {
      const res = await fetch('/api/admin/stock/simple/adjust', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId,
          productId: item.productId,
          mode,
          units,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo ajustar el stock.');
      await Promise.all([loadData(), onRefresh()]);
      const nextCount = data.item?.currentUnits ?? '';
      onFeedback(`Stock de "${item.productName}" actualizado (${nextCount} un.).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error ajustando stock.');
    } finally {
      setBusyProductId(null);
    }
  };

  const trackedItems = useMemo(() => items.filter((i) => i.tracked), [items]);
  const lowStockCount = useMemo(
    () => trackedItems.filter((i) => i.isLowStock && !i.isOutOfStock).length,
    [trackedItems],
  );
  const outOfStockCount = useMemo(
    () => trackedItems.filter((i) => i.isOutOfStock).length,
    [trackedItems],
  );

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (onlyAlerts && (!it.tracked || (!it.isLowStock && !it.isOutOfStock))) return false;
      if (!q) return true;
      return (
        it.productName.toLowerCase().includes(q) ||
        it.categoryName.toLowerCase().includes(q)
      );
    });
  }, [items, search, onlyAlerts]);

  return (
    <div className="space-y-6">
      {/* KPI HEADER */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-blue-700">
              <Package className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-extrabold tracking-tight text-slate-900">
                Control de Stock por Unidad &amp; Agotado Automático
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Activá el conteo en bebidas, botellas, postres o platos puntuales. Se descuenta al aceptar
                comandas, se devuelve si se cancelan y se pausa en la carta al llegar a 0 unidades.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Productos en Carta
            </p>
            <p className="mt-1 font-mono text-xl font-extrabold text-slate-900 tabular-nums">
              {items.length}
            </p>
          </div>
          <div className="rounded-xl border border-sky-200 bg-sky-50/60 px-4 py-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-800">
              Con Stock Activo
            </p>
            <p className="mt-1 font-mono text-xl font-extrabold text-blue-950 tabular-nums">
              {trackedItems.length}
            </p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
              Stock Bajo Mínimo
            </p>
            <p className="mt-1 font-mono text-xl font-extrabold text-amber-950 tabular-nums">
              {lowStockCount}
            </p>
          </div>
          <div className="rounded-xl border border-red-200 bg-red-50/60 px-4 py-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-red-800">
              Agotados (Pausados)
            </p>
            <p className="mt-1 font-mono text-xl font-extrabold text-red-900 tabular-nums">
              {outOfStockCount}
            </p>
          </div>
        </div>
      </section>

      {/* FILTER BAR & PRODUCT TABLE */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar producto o categoría..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
            />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={onlyAlerts}
              onChange={(e) => setOnlyAlerts(e.target.checked)}
              className="h-4 w-4 accent-amber-600"
            />
            Mostrar solo alertas de mínimo o agotados ({lowStockCount + outOfStockCount})
          </label>
        </div>

        {visibleItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500">
            {items.length === 0
              ? 'Cargá platos o bebidas en "Carta & Precios" para gestionar su stock por unidad.'
              : 'Ningún producto coincide con el filtro actual.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 font-bold">Producto</th>
                  <th className="px-3 py-2.5 font-bold">Control</th>
                  <th className="px-3 py-2.5 font-bold">Stock Actual</th>
                  <th className="px-3 py-2.5 font-bold">Alerta Mínimo</th>
                  <th className="px-3 py-2.5 font-bold">Ajuste Rápido / Reposición</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleItems.map((it) => {
                  const busy = busyProductId === it.productId;
                  return (
                    <tr key={it.productId} className="align-middle hover:bg-slate-50/60">
                      <td className="px-3 py-3">
                        <p className="font-bold text-slate-900">{it.productName}</p>
                        <p className="text-[11px] text-slate-500">
                          {it.categoryName} · {formatARS(it.priceCents)}
                          {!it.isAvailable && (
                            <span className="ml-1.5 font-bold text-red-700">· Pausado en Carta</span>
                          )}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-700">
                          <input
                            type="checkbox"
                            disabled={busy}
                            checked={it.tracked}
                            onChange={() => void handleToggleTracked(it)}
                            className="h-4 w-4 accent-blue-700"
                          />
                          <span>{it.tracked ? 'Activo' : 'Ilimitado'}</span>
                        </label>
                      </td>
                      <td className="px-3 py-3">
                        {!it.tracked ? (
                          <span className="text-slate-400">—</span>
                        ) : it.isOutOfStock ? (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 font-mono font-extrabold text-red-700">
                            <AlertTriangle className="h-3.5 w-3.5" />0 un (Agotado)
                          </span>
                        ) : it.isLowStock ? (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-mono font-extrabold text-amber-800">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            {it.currentUnits} un (Bajo)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono font-extrabold text-emerald-800">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {it.currentUnits} un
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {it.tracked ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              value={minDraftById[it.productId] ?? String(it.minUnits)}
                              onChange={(e) =>
                                setMinDraftById((prev) => ({
                                  ...prev,
                                  [it.productId]: e.target.value,
                                }))
                              }
                              className="w-16 rounded-lg border border-slate-300 px-2 py-1 font-mono text-xs"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleSaveMinUnits(it)}
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                            >
                              Guardar
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">Sin control</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {it.tracked ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {[1, 6, 12].map((qty) => (
                              <button
                                key={qty}
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleAdjustUnits(
                                    it,
                                    'restock',
                                    qty,
                                    `Reposición rápida +${qty}`,
                                  )
                                }
                                className="inline-flex items-center gap-0.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 font-mono text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                              >
                                <Plus className="h-3 w-3" />
                                {qty}
                              </button>
                            ))}
                            <button
                              type="button"
                              disabled={busy || it.currentUnits <= 0}
                              onClick={() =>
                                void handleAdjustUnits(it, 'waste', 1, 'Merma / rotura (-1)')
                              }
                              className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
                            >
                              -1 Merma
                            </button>
                            <div className="flex items-center gap-1 pl-1">
                              <input
                                type="number"
                                min={0}
                                value={setDraftById[it.productId] ?? String(it.currentUnits)}
                                onChange={(e) =>
                                  setSetDraftById((prev) => ({
                                    ...prev,
                                    [it.productId]: e.target.value,
                                  }))
                                }
                                className="w-16 rounded-lg border border-slate-300 px-2 py-1 font-mono text-xs"
                                aria-label={`Fijar unidades para ${it.productName}`}
                              />
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleAdjustUnits(
                                    it,
                                    'set',
                                    Math.max(
                                      0,
                                      Math.floor(
                                        Number(setDraftById[it.productId] ?? it.currentUnits) || 0,
                                      ),
                                    ),
                                    'Conteo manual en mostrador/depósito',
                                  )
                                }
                                className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                              >
                                Fijar
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleTracked(it)}
                            className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-blue-800 hover:bg-sky-100 disabled:opacity-50"
                          >
                            Activar control por unidad
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* MOVEMENTS HISTORY */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
        <h3 className="font-display text-sm font-extrabold tracking-tight text-slate-900">
          Últimos Movimientos de Unidades ({movements.length})
        </h3>
        {movements.length === 0 ? (
          <p className="text-xs text-slate-500">
            Todavía no se registraron movimientos de stock por unidad.
          </p>
        ) : (
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
            {movements.slice(0, 40).map((mv) => {
              const deltaUnits = Math.round(mv.deltaMilli / 1000);
              return (
                <div
                  key={mv.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900">
                      {mv.ingredientName || `Producto #${mv.ingredientId}`} ·{' '}
                      <span className="font-normal text-slate-600">
                        {MOVEMENT_TYPE_LABELS[mv.type] || mv.type}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {mv.notes || '—'} · {mv.actorEmail} ·{' '}
                      {new Date(mv.createdAt).toLocaleString('es-AR')}
                    </p>
                  </div>
                  <span
                    className={`font-mono font-extrabold tabular-nums ${
                      deltaUnits >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {deltaUnits >= 0 ? `+${deltaUnits}` : deltaUnits} un
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
