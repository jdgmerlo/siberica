import { Layers, Minus, Plus, ShoppingBag, Tag, X } from 'lucide-react';
import type { FormEvent } from 'react';
import {
  formatARS,
  type Category,
  type Product,
  type PromotionRecord,
  type RestaurantTable,
} from '../../types.ts';
import { TABLE_STATUS_BADGE, type DraftOrderLine } from './waiterTypes.ts';

interface WaiterManualOrderModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
  manualTarget: 'counter' | number;
  onChangeManualTarget: (target: 'counter' | number) => void;
  salonTables: RestaurantTable[];
  manualSearch: string;
  onChangeManualSearch: (val: string) => void;
  activeAutoDineInPromos: PromotionRecord[];
  categories: Category[];
  manualCategoryFilter: number | 'all';
  onChangeManualCategoryFilter: (catId: number | 'all') => void;
  availableManualProducts: Product[];
  onAddProduct: (product: Product) => void;
  manualLines: DraftOrderLine[];
  onUpdateLineQty: (key: string, delta: number) => void;
  manualPromoCode: string;
  onChangeManualPromoCode: (val: string) => void;
  manualNotes: string;
  onChangeManualNotes: (val: string) => void;
  manualAutoAccept: boolean;
  onChangeManualAutoAccept: (checked: boolean) => void;
  manualPromoPreview: {
    discountCents: number;
    matchedPromo?: { name: string } | null;
  };
  manualTotalCents: number;
  manualSubmitting: boolean;
  configuringProduct: Product | null;
  onCloseConfiguringProduct: () => void;
  configVariantId: string | undefined;
  onChangeConfigVariantId: (id: string) => void;
  configModIds: string[];
  onChangeConfigModIds: (updater: (prev: string[]) => string[]) => void;
  configComboByGroup: Record<string, string[]>;
  onChangeConfigComboByGroup: (
    updater: (prev: Record<string, string[]>) => Record<string, string[]>,
  ) => void;
  configItemNotes: string;
  onChangeConfigItemNotes: (val: string) => void;
  configItemQty: number;
  onChangeConfigItemQty: (updater: (q: number) => number) => void;
  onConfirmConfiguredProduct: () => void;
}

export function WaiterManualOrderModal({
  open,
  onClose,
  onSubmit,
  manualTarget,
  onChangeManualTarget,
  salonTables,
  manualSearch,
  onChangeManualSearch,
  activeAutoDineInPromos,
  categories,
  manualCategoryFilter,
  onChangeManualCategoryFilter,
  availableManualProducts,
  onAddProduct,
  manualLines,
  onUpdateLineQty,
  manualPromoCode,
  onChangeManualPromoCode,
  manualNotes,
  onChangeManualNotes,
  manualAutoAccept,
  onChangeManualAutoAccept,
  manualPromoPreview,
  manualTotalCents,
  manualSubmitting,
  configuringProduct,
  onCloseConfiguringProduct,
  configVariantId,
  onChangeConfigVariantId,
  configModIds,
  onChangeConfigModIds,
  configComboByGroup,
  onChangeConfigComboByGroup,
  configItemNotes,
  onChangeConfigItemNotes,
  configItemQty,
  onChangeConfigItemQty,
  onConfirmConfiguredProduct,
}: WaiterManualOrderModalProps) {
  return (
    <>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-200/90 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <ShoppingBag className="h-5 w-5 text-blue-700" />
                <div>
                  <h3 className="font-display text-base font-bold tracking-tight text-slate-900">
                    Nuevo Pedido Manual (Mozo / Mostrador)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Cargá pedidos directamente en mesa o para retiro por mostrador / take-away.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={onSubmit}
              className="grid flex-1 grid-cols-1 overflow-hidden md:grid-cols-12"
            >
              {/* Left: Menu Picker */}
              <div className="flex flex-col overflow-y-auto border-b border-slate-100 p-4 md:col-span-7 md:border-b-0 md:border-r">
                <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="text-xs font-semibold text-slate-700">
                    Destino del Pedido
                    <select
                      value={manualTarget === 'counter' ? 'counter' : String(manualTarget)}
                      onChange={(e) =>
                        onChangeManualTarget(
                          e.target.value === 'counter' ? 'counter' : Number(e.target.value),
                        )
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900"
                    >
                      <option value="counter">Mostrador / Take-Away</option>
                      {salonTables
                        .filter((t) => !t.mergedIntoTableId && t.status !== 'reserved')
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            Mesa {t.code} ({TABLE_STATUS_BADGE[t.status].label})
                          </option>
                        ))}
                    </select>
                  </label>

                  <label className="text-xs font-semibold text-slate-700">
                    Buscar plato
                    <input
                      type="search"
                      value={manualSearch}
                      onChange={(e) => onChangeManualSearch(e.target.value)}
                      placeholder="Ej: Milanesa, café..."
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </label>
                </div>

                {activeAutoDineInPromos.length > 0 && (
                  <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                    <Tag className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                    <span>
                      Happy Hour activo: {activeAutoDineInPromos.map((p) => p.name).join(' · ')}
                    </span>
                  </div>
                )}

                <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => onChangeManualCategoryFilter('all')}
                    className={`whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-semibold ${
                      manualCategoryFilter === 'all'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    Todos
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => onChangeManualCategoryFilter(cat.id)}
                      className={`whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-semibold ${
                        manualCategoryFilter === cat.id
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {cat.name}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {availableManualProducts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onAddProduct(p)}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-2.5 text-left hover:border-blue-600 hover:bg-sky-50/40"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-900">{p.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {p.station === 'bar' ? 'Barra' : 'Cocina'}
                          {p.isCombo ? ' · Combo' : ''}
                          {!p.isCombo && (p.variantsJson.length > 0 || p.modifierGroupsJson.length > 0)
                            ? ' · Opciones'
                            : ''}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-xs font-bold text-blue-800 tabular-nums">
                        {formatARS(p.priceCents)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Right: Draft Summary */}
              <div className="flex flex-col justify-between overflow-y-auto p-4 md:col-span-5">
                <div className="space-y-3">
                  <h4 className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                    Detalle a enviar ({manualLines.reduce((acc, l) => acc + l.quantity, 0)} ítems)
                  </h4>

                  {manualLines.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
                      Tocá platos de la carta para agregarlos al pedido.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {manualLines.map((ln) => (
                        <div
                          key={ln.key}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-bold text-slate-900">
                              {ln.productName}
                            </p>
                            {ln.variantName && (
                              <p className="text-[11px] text-slate-500">{ln.variantName}</p>
                            )}
                            {ln.modifiersSummary.length > 0 && (
                              <p className="text-[11px] text-blue-800">
                                + {ln.modifiersSummary.join(', ')}
                              </p>
                            )}
                            {Array.isArray(ln.comboSummary) && ln.comboSummary.length > 0 && (
                              <p className="text-[11px] text-amber-800">
                                Combo: {ln.comboSummary.join(' · ')}
                              </p>
                            )}
                            {ln.notes && (
                              <p className="text-[11px] italic text-slate-500">“{ln.notes}”</p>
                            )}
                            <p className="font-mono text-[11px] font-bold text-slate-700 tabular-nums">
                              {formatARS(ln.unitPriceCents * ln.quantity)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onUpdateLineQty(ln.key, -1)}
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-300 bg-white"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="w-5 text-center font-mono text-xs font-bold tabular-nums">
                              {ln.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => onUpdateLineQty(ln.key, 1)}
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-300 bg-white"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <label className="block text-xs font-semibold text-slate-700">
                    Código promocional (opcional)
                    <input
                      type="text"
                      value={manualPromoCode}
                      onChange={(e) => onChangeManualPromoCode(e.target.value.toUpperCase())}
                      placeholder="Ej: HAPPY2X1"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs uppercase"
                    />
                  </label>

                  <label className="block text-xs font-semibold text-slate-700">
                    Observaciones / Nombre cliente
                    <input
                      type="text"
                      value={manualNotes}
                      onChange={(e) => onChangeManualNotes(e.target.value)}
                      placeholder="Ej: Para llevar - Juan / Sin cubiertos..."
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </label>

                  <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={manualAutoAccept}
                      onChange={(e) => onChangeManualAutoAccept(e.target.checked)}
                    />
                    Enviar aceptado directo a Cocina
                  </label>
                </div>

                <div className="mt-4 border-t border-slate-200 pt-3 space-y-2.5">
                  {manualPromoPreview.discountCents > 0 && (
                    <div className="flex items-center justify-between text-xs font-bold text-emerald-700">
                      <span>
                        Promo ({manualPromoPreview.matchedPromo?.name || 'Descuento'})
                      </span>
                      <span className="font-mono tabular-nums">
                        -{formatARS(manualPromoPreview.discountCents)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-sm font-extrabold text-slate-900">
                    <span>Total Pedido</span>
                    <span className="font-mono tabular-nums">{formatARS(manualTotalCents)}</span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="flex-1 rounded-xl border border-slate-300 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={manualLines.length === 0 || manualSubmitting}
                      className="flex-1 rounded-xl bg-blue-700 py-2.5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                    >
                      {manualSubmitting ? 'Enviando...' : 'Confirmar Pedido'}
                    </button>
                  </div>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SUB-MODAL: CONFIGURE VARIANTS / MODIFIERS / COMBO FOR MANUAL ORDER */}
      {configuringProduct && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h4 className="font-display text-base font-bold tracking-tight text-slate-900 flex items-center gap-1.5">
                  {configuringProduct.isCombo && <Layers className="h-4 w-4 text-amber-600" />}
                  {configuringProduct.name}
                </h4>
                <p className="font-mono text-xs font-bold text-blue-800 tabular-nums">
                  Base {formatARS(configuringProduct.priceCents)}
                </p>
              </div>
              <button
                type="button"
                onClick={onCloseConfiguringProduct}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {configuringProduct.variantsJson.length > 0 && (
              <div>
                <p className="text-xs font-bold text-slate-600">Variante / Tamaño</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {configuringProduct.variantsJson.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => onChangeConfigVariantId(v.id)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                        configVariantId === v.id
                          ? 'border-blue-700 bg-sky-50 text-blue-800'
                          : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      {v.name}
                      {v.priceDeltaCents !== 0
                        ? ` (${v.priceDeltaCents > 0 ? '+' : ''}${formatARS(v.priceDeltaCents)})`
                        : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {configuringProduct.modifierGroupsJson.map((grp) => (
              <div key={grp.id}>
                <p className="text-xs font-bold text-slate-600">
                  {grp.name} {grp.required ? '(Obligatorio)' : '(Opcional)'}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {grp.options.map((opt) => {
                    const active = configModIds.includes(opt.id);
                    const toggle = () => {
                      if (grp.required) {
                        const groupIds = new Set(grp.options.map((o) => o.id));
                        onChangeConfigModIds((prev) => [
                          ...prev.filter((id) => !groupIds.has(id)),
                          opt.id,
                        ]);
                      } else {
                        onChangeConfigModIds((prev) =>
                          prev.includes(opt.id)
                            ? prev.filter((id) => id !== opt.id)
                            : [...prev, opt.id],
                        );
                      }
                    };
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={toggle}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                          active
                            ? 'border-blue-700 bg-sky-50 text-blue-800'
                            : 'border-slate-200 text-slate-700'
                        }`}
                      >
                        {opt.name}
                        {opt.priceDeltaCents > 0 ? ` (+${formatARS(opt.priceDeltaCents)})` : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {configuringProduct.isCombo &&
              (configuringProduct.comboGroupsJson || []).map((grp) => {
                const picked = configComboByGroup[grp.id] || [];
                const maxSel = Math.max(1, grp.maxSelect || 1);
                return (
                  <div key={grp.id} className="rounded-xl border border-amber-200 bg-amber-50/40 p-3">
                    <p className="text-xs font-bold text-slate-800">
                      {grp.name} ({grp.required ? 'Obligatorio' : 'Opcional'} · Máx. {maxSel})
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {grp.options.map((opt) => {
                        const active = picked.includes(opt.id);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              onChangeConfigComboByGroup((prev) => {
                                const cur = prev[grp.id] || [];
                                if (maxSel <= 1) {
                                  return { ...prev, [grp.id]: active ? [] : [opt.id] };
                                }
                                if (active) {
                                  return { ...prev, [grp.id]: cur.filter((id) => id !== opt.id) };
                                }
                                if (cur.length >= maxSel) {
                                  return { ...prev, [grp.id]: [...cur.slice(1), opt.id] };
                                }
                                return { ...prev, [grp.id]: [...cur, opt.id] };
                              });
                            }}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                              active
                                ? 'border-blue-700 bg-sky-50 text-blue-800'
                                : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            {opt.productName}
                            {opt.extraPriceCents > 0 ? ` (+${formatARS(opt.extraPriceCents)})` : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

            <input
              type="text"
              value={configItemNotes}
              onChange={(e) => onChangeConfigItemNotes(e.target.value)}
              placeholder="Nota del plato..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 p-1">
                <button
                  type="button"
                  onClick={() => onChangeConfigItemQty((q) => Math.max(1, q - 1))}
                  className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-slate-100"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="w-6 text-center font-mono text-xs font-bold">{configItemQty}</span>
                <button
                  type="button"
                  onClick={() => onChangeConfigItemQty((q) => Math.min(20, q + 1))}
                  className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-slate-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              <button
                type="button"
                onClick={onConfirmConfiguredProduct}
                className="flex-1 rounded-xl bg-blue-700 py-2.5 text-xs font-bold text-white hover:bg-blue-800"
              >
                Agregar al pedido
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
