import { Layers, Plus, Trash2, X } from 'lucide-react';
import { formatARS, type ComboGroup, type Product } from '../../types.ts';

export interface ComboGroupDraft {
  id: string;
  name: string;
  required: boolean;
  maxSelect: number;
  options: Array<{ id: string; productId: number; extraPricePesos: string }>;
}

export function toComboDrafts(groups: ComboGroup[]): ComboGroupDraft[] {
  return (groups || []).map((g) => ({
    id: g.id,
    name: g.name,
    required: Boolean(g.required),
    maxSelect: Math.max(1, g.maxSelect || 1),
    options: (g.options || []).map((o) => ({
      id: o.id,
      productId: o.productId,
      extraPricePesos: String(Math.round((o.extraPriceCents || 0) / 100)),
    })),
  }));
}

export function fromComboDrafts(drafts: ComboGroupDraft[], catalog: Product[]): ComboGroup[] {
  const byId = new Map(catalog.map((p) => [p.id, p]));
  return drafts
    .map((g, gi) => {
      const validOpts = g.options
        .map((o, oi) => {
          const prod = byId.get(Number(o.productId));
          if (!prod) return null;
          return {
            id: o.id || `copt-${gi + 1}-${oi + 1}-${Date.now()}`,
            productId: prod.id,
            productName: prod.name,
            extraPriceCents: Math.max(0, Math.round((Number(o.extraPricePesos) || 0) * 100)),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      return {
        id: g.id || `cgrp-${gi + 1}-${Date.now()}`,
        name: g.name.trim(),
        required: Boolean(g.required),
        minSelect: g.required ? 1 : 0,
        maxSelect: Math.max(1, Math.min(10, Number(g.maxSelect) || 1)),
        options: validOpts,
      };
    })
    .filter((g) => g.name.length > 0 && g.options.length > 0);
}

export function ComboGroupsEditor({
  groups,
  onChange,
  products,
  excludeProductId,
}: {
  groups: ComboGroupDraft[];
  onChange: (next: ComboGroupDraft[]) => void;
  products: Product[];
  excludeProductId?: number;
}) {
  const selectable = products.filter((p) => !p.isCombo && p.id !== excludeProductId);

  return (
    <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-900">
          <Layers className="h-3.5 w-3.5" />
          Grupos de Elección del Combo ({groups.length})
        </span>
        <button
          type="button"
          onClick={() =>
            onChange([
              ...groups,
              {
                id: `cgrp-${Date.now()}-${groups.length}`,
                name: '',
                required: true,
                maxSelect: 1,
                options: selectable[0]
                  ? [{ id: `copt-${Date.now()}-0`, productId: selectable[0].id, extraPricePesos: '0' }]
                  : [],
              },
            ])
          }
          disabled={selectable.length === 0}
          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-50 disabled:opacity-50"
        >
          <Plus className="h-3 w-3" />
          Grupo combo
        </button>
      </div>

      {selectable.length === 0 ? (
        <p className="text-[11px] text-amber-800">
          Creá al menos un plato o bebida simple primero para poder incluirlo en un combo.
        </p>
      ) : (
        groups.map((grp, gi) => (
          <div key={grp.id} className="rounded-xl border border-amber-200 bg-white p-2.5 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={grp.name}
                onChange={(e) =>
                  onChange(groups.map((g, i) => (i === gi ? { ...g, name: e.target.value } : g)))
                }
                placeholder="Ej: Elegí tu bebida / Acompañamiento"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold"
              />
              <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                Máx:
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={grp.maxSelect}
                  onChange={(e) =>
                    onChange(
                      groups.map((g, i) =>
                        i === gi ? { ...g, maxSelect: Math.max(1, Number(e.target.value) || 1) } : g,
                      ),
                    )
                  }
                  className="w-12 rounded-lg border border-slate-300 px-1.5 py-0.5 font-mono text-xs text-center"
                />
              </label>
              <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={grp.required}
                  onChange={(e) =>
                    onChange(
                      groups.map((g, i) => (i === gi ? { ...g, required: e.target.checked } : g)),
                    )
                  }
                />
                Oblig.
              </label>
              <button
                type="button"
                onClick={() => onChange(groups.filter((_, i) => i !== gi))}
                className="text-slate-400 hover:text-red-600"
                title="Quitar grupo"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-1.5 pl-2">
              {grp.options.map((opt, oi) => (
                <div key={opt.id} className="grid grid-cols-12 gap-1.5">
                  <select
                    value={opt.productId}
                    onChange={(e) =>
                      onChange(
                        groups.map((g, i) =>
                          i === gi
                            ? {
                                ...g,
                                options: g.options.map((o, j) =>
                                  j === oi ? { ...o, productId: Number(e.target.value) } : o,
                                ),
                              }
                            : g,
                        ),
                      )
                    }
                    className="col-span-7 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                  >
                    {selectable.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({formatARS(p.priceCents)})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min="0"
                    value={opt.extraPricePesos}
                    onChange={(e) =>
                      onChange(
                        groups.map((g, i) =>
                          i === gi
                            ? {
                                ...g,
                                options: g.options.map((o, j) =>
                                  j === oi ? { ...o, extraPricePesos: e.target.value } : o,
                                ),
                              }
                            : g,
                        ),
                      )
                    }
                    placeholder="+ARS"
                    title="Recargo adicional en pesos (0 si está incluido)"
                    className="col-span-4 rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onChange(
                        groups.map((g, i) =>
                          i === gi
                            ? { ...g, options: g.options.filter((_, j) => j !== oi) }
                            : g,
                        ),
                      )
                    }
                    className="col-span-1 flex items-center justify-center text-slate-400 hover:text-red-600"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  onChange(
                    groups.map((g, i) =>
                      i === gi
                        ? {
                            ...g,
                            options: [
                              ...g.options,
                              {
                                id: `copt-${Date.now()}-${g.options.length}`,
                                productId: selectable[0]?.id || 0,
                                extraPricePesos: '0',
                              },
                            ],
                          }
                        : g,
                    ),
                  )
                }
                className="text-[11px] font-semibold text-blue-700 hover:underline"
              >
                + Agregar producto al grupo
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
