import { Check, X } from 'lucide-react';
import type { FormEvent } from 'react';
import {
  DISH_IMAGE_GALLERY,
  type Category,
  type PlanFeatures,
  type Product,
  type ProductStation,
} from '../../types.ts';
import { ComboGroupsEditor, type ComboGroupDraft } from './ComboGroupsEditor.tsx';
import {
  DishVariantsModifiersEditor,
  type ModifierGroupDraft,
  type VariantDraft,
} from './DishVariantsModifiersEditor.tsx';

interface AdminDishEditModalProps {
  editingProduct: Product | null;
  categories: Category[];
  products: Product[];
  features: PlanFeatures | null;
  editProdCategoryId: number;
  editProdStation: ProductStation;
  editProdName: string;
  editProdPricePesos: string;
  editProdCostPesos: string;
  editProdDesc: string;
  editProdIngredients: string;
  editProdAllergens: string;
  editProdImageUrl: string;
  editProdPrepMinutes: string;
  editProdIsCombo: boolean;
  editProdComboDraft: ComboGroupDraft[];
  editProdVariantsDraft: VariantDraft[];
  editProdModifiersDraft: ModifierGroupDraft[];
  onSetCategoryId: (val: number) => void;
  onSetStation: (val: ProductStation) => void;
  onSetName: (val: string) => void;
  onSetPricePesos: (val: string) => void;
  onSetCostPesos: (val: string) => void;
  onSetDesc: (val: string) => void;
  onSetIngredients: (val: string) => void;
  onSetAllergens: (val: string) => void;
  onSetImageUrl: (val: string) => void;
  onSetPrepMinutes: (val: string) => void;
  onSetIsCombo: (val: boolean) => void;
  onSetComboDraft: (val: ComboGroupDraft[]) => void;
  onSetVariantsDraft: (val: VariantDraft[]) => void;
  onSetModifiersDraft: (val: ModifierGroupDraft[]) => void;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
}

export function AdminDishEditModal({
  editingProduct,
  categories,
  products,
  features,
  editProdCategoryId,
  editProdStation,
  editProdName,
  editProdPricePesos,
  editProdCostPesos,
  editProdDesc,
  editProdIngredients,
  editProdAllergens,
  editProdImageUrl,
  editProdPrepMinutes,
  editProdIsCombo,
  editProdComboDraft,
  editProdVariantsDraft,
  editProdModifiersDraft,
  onSetCategoryId,
  onSetStation,
  onSetName,
  onSetPricePesos,
  onSetCostPesos,
  onSetDesc,
  onSetIngredients,
  onSetAllergens,
  onSetImageUrl,
  onSetPrepMinutes,
  onSetIsCombo,
  onSetComboDraft,
  onSetVariantsDraft,
  onSetModifiersDraft,
  onClose,
  onSubmit,
}: AdminDishEditModalProps) {
  if (!editingProduct) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200/90 bg-white p-6 shadow-2xl space-y-3"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="font-display text-base font-bold tracking-tight text-slate-900">
            Editar Plato · {editingProduct.name}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs font-semibold text-slate-700">
            Categoría
            <select
              value={editProdCategoryId}
              onChange={(e) => onSetCategoryId(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-semibold text-slate-700">
            Sector Comanda
            <select
              value={editProdStation}
              onChange={(e) => onSetStation(e.target.value as ProductStation)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="kitchen">Cocina</option>
              <option value="bar">Barra / Cafetería</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="block text-xs font-semibold text-slate-700">
            Nombre
            <input
              type="text"
              required
              value={editProdName}
              onChange={(e) => onSetName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            Precio Base (ARS)
            <input
              type="number"
              min="1"
              required
              value={editProdPricePesos}
              onChange={(e) => onSetPricePesos(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            Costo Directo (ARS)
            <input
              type="number"
              min="0"
              placeholder="Opcional"
              value={editProdCostPesos}
              onChange={(e) => onSetCostPesos(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </label>
        </div>

        <label className="block text-xs font-semibold text-slate-700">
          Descripción
          <textarea
            rows={2}
            value={editProdDesc}
            onChange={(e) => onSetDesc(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs font-semibold text-slate-700">
            Ingredientes (coma)
            <input
              type="text"
              value={editProdIngredients}
              onChange={(e) => onSetIngredients(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            Alérgenos (coma)
            <input
              type="text"
              value={editProdAllergens}
              onChange={(e) => onSetAllergens(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs font-semibold text-slate-700">
            Foto
            <select
              value={editProdImageUrl}
              onChange={(e) => onSetImageUrl(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {DISH_IMAGE_GALLERY.map((g) => (
                <option key={g.url} value={g.url}>
                  {g.label}
                </option>
              ))}
              <option value="">Sin foto (iniciales)</option>
            </select>
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            Minutos preparación
            <input
              type="number"
              min="2"
              max="120"
              value={editProdPrepMinutes}
              onChange={(e) => onSetPrepMinutes(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </label>
        </div>

        {features && !features.combosBuilder ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            Combos Armables habilitados desde Plan Pro.
          </div>
        ) : (
          <>
            <label className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50/50 px-3 py-2 text-xs font-semibold text-slate-800 cursor-pointer min-h-[38px]">
              <input
                type="checkbox"
                checked={editProdIsCombo}
                onChange={(e) => onSetIsCombo(e.target.checked)}
                className="h-4 w-4 accent-amber-700"
              />
              <span>Es Combo Armable</span>
            </label>

            {editProdIsCombo && (
              <ComboGroupsEditor
                groups={editProdComboDraft}
                onChange={onSetComboDraft}
                products={products}
                excludeProductId={editingProduct.id}
              />
            )}
          </>
        )}

        {features && !features.variantsAndModifiers ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            Variantes y Modificadores habilitados desde Plan Pro.
          </div>
        ) : (
          <DishVariantsModifiersEditor
            variants={editProdVariantsDraft}
            onChangeVariants={onSetVariantsDraft}
            modifiers={editProdModifiersDraft}
            onChangeModifiers={onSetModifiersDraft}
          />
        )}

        <div className="flex gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[40px] rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="flex-1 inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-blue-700 text-xs font-bold text-white hover:bg-blue-800"
          >
            <Check className="h-4 w-4" />
            Guardar Cambios
          </button>
        </div>
      </form>
    </div>
  );
}
