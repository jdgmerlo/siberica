import { Plus, Trash2, X } from 'lucide-react';
import type { ModifierGroup, ProductVariant } from '../../types.ts';

export interface VariantDraft {
  id: string;
  name: string;
  priceDeltaPesos: string;
}

export interface ModifierGroupDraft {
  id: string;
  name: string;
  required: boolean;
  options: Array<{ id: string; name: string; priceDeltaPesos: string }>;
}

export function toVariantDrafts(variants: ProductVariant[]): VariantDraft[] {
  return (variants || []).map((v) => ({
    id: v.id,
    name: v.name,
    priceDeltaPesos: String(Math.round(v.priceDeltaCents / 100)),
  }));
}

export function fromVariantDrafts(drafts: VariantDraft[]): ProductVariant[] {
  return drafts
    .map((v, idx) => ({
      id: v.id || `var-${idx + 1}-${Date.now()}`,
      name: v.name.trim(),
      priceDeltaCents: Math.round((Number(v.priceDeltaPesos) || 0) * 100),
    }))
    .filter((v) => v.name.length > 0);
}

export function toModifierDrafts(groups: ModifierGroup[]): ModifierGroupDraft[] {
  return (groups || []).map((g) => ({
    id: g.id,
    name: g.name,
    required: Boolean(g.required),
    options: (g.options || []).map((o) => ({
      id: o.id,
      name: o.name,
      priceDeltaPesos: String(Math.round(o.priceDeltaCents / 100)),
    })),
  }));
}

export function fromModifierDrafts(drafts: ModifierGroupDraft[]): ModifierGroup[] {
  return drafts
    .map((g, gi) => ({
      id: g.id || `grp-${gi + 1}-${Date.now()}`,
      name: g.name.trim(),
      required: Boolean(g.required),
      options: g.options
        .map((o, oi) => ({
          id: o.id || `opt-${gi + 1}-${oi + 1}-${Date.now()}`,
          name: o.name.trim(),
          priceDeltaCents: Math.round((Number(o.priceDeltaPesos) || 0) * 100),
        }))
        .filter((o) => o.name.length > 0),
    }))
    .filter((g) => g.name.length > 0 && g.options.length > 0);
}

export function DishVariantsModifiersEditor({
  variants,
  onChangeVariants,
  modifiers,
  onChangeModifiers,
}: {
  variants: VariantDraft[];
  onChangeVariants: (next: VariantDraft[]) => void;
  modifiers: ModifierGroupDraft[];
  onChangeModifiers: (next: ModifierGroupDraft[]) => void;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
            Variantes / Tamaños ({variants.length})
          </span>
          <button
            type="button"
            onClick={() =>
              onChangeVariants([
                ...variants,
                { id: `var-${Date.now()}-${variants.length}`, name: '', priceDeltaPesos: '0' },
              ])
            }
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            <Plus className="h-3 w-3" />
            Variante
          </button>
        </div>
        {variants.map((v, idx) => (
          <div key={v.id} className="grid grid-cols-12 gap-1.5">
            <input
              type="text"
              value={v.name}
              onChange={(e) =>
                onChangeVariants(
                  variants.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)),
                )
              }
              placeholder="Ej: Grande / Doble"
              className="col-span-7 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <input
              type="number"
              value={v.priceDeltaPesos}
              onChange={(e) =>
                onChangeVariants(
                  variants.map((x, i) =>
                    i === idx ? { ...x, priceDeltaPesos: e.target.value } : x,
                  ),
                )
              }
              placeholder="+ARS"
              title="Diferencia de precio en pesos (ej: 0 o 2500)"
              className="col-span-4 rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
            />
            <button
              type="button"
              onClick={() => onChangeVariants(variants.filter((_, i) => i !== idx))}
              className="col-span-1 flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600"
              title="Quitar variante"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>

      <div className="border-t border-slate-200 pt-2.5 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
            Grupos de Extras / Guarniciones ({modifiers.length})
          </span>
          <button
            type="button"
            onClick={() =>
              onChangeModifiers([
                ...modifiers,
                {
                  id: `grp-${Date.now()}-${modifiers.length}`,
                  name: '',
                  required: false,
                  options: [
                    {
                      id: `opt-${Date.now()}-0`,
                      name: '',
                      priceDeltaPesos: '0',
                    },
                  ],
                },
              ])
            }
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            <Plus className="h-3 w-3" />
            Grupo extras
          </button>
        </div>

        {modifiers.map((grp, gi) => (
          <div key={grp.id} className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={grp.name}
                onChange={(e) =>
                  onChangeModifiers(
                    modifiers.map((g, i) => (i === gi ? { ...g, name: e.target.value } : g)),
                  )
                }
                placeholder="Ej: Punto de cocción / Guarnición"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold"
              />
              <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={grp.required}
                  onChange={(e) =>
                    onChangeModifiers(
                      modifiers.map((g, i) =>
                        i === gi ? { ...g, required: e.target.checked } : g,
                      ),
                    )
                  }
                />
                Oblig.
              </label>
              <button
                type="button"
                onClick={() => onChangeModifiers(modifiers.filter((_, i) => i !== gi))}
                className="text-slate-400 hover:text-red-600"
                title="Quitar grupo"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-1 pl-2">
              {grp.options.map((opt, oi) => (
                <div key={opt.id} className="grid grid-cols-12 gap-1.5">
                  <input
                    type="text"
                    value={opt.name}
                    onChange={(e) =>
                      onChangeModifiers(
                        modifiers.map((g, i) =>
                          i === gi
                            ? {
                                ...g,
                                options: g.options.map((o, j) =>
                                  j === oi ? { ...o, name: e.target.value } : o,
                                ),
                              }
                            : g,
                        ),
                      )
                    }
                    placeholder="Opción (ej: Papas fritas)"
                    className="col-span-7 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                  />
                  <input
                    type="number"
                    value={opt.priceDeltaPesos}
                    onChange={(e) =>
                      onChangeModifiers(
                        modifiers.map((g, i) =>
                          i === gi
                            ? {
                                ...g,
                                options: g.options.map((o, j) =>
                                  j === oi ? { ...o, priceDeltaPesos: e.target.value } : o,
                                ),
                              }
                            : g,
                        ),
                      )
                    }
                    placeholder="+ARS"
                    className="col-span-4 rounded-lg border border-slate-200 px-2 py-1 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onChangeModifiers(
                        modifiers.map((g, i) =>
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
                  onChangeModifiers(
                    modifiers.map((g, i) =>
                      i === gi
                        ? {
                            ...g,
                            options: [
                              ...g.options,
                              { id: `opt-${Date.now()}-${g.options.length}`, name: '', priceDeltaPesos: '0' },
                            ],
                          }
                        : g,
                    ),
                  )
                }
                className="text-[11px] font-semibold text-blue-700 hover:underline"
              >
                + Agregar opción
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
