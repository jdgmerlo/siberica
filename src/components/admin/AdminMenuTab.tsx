import {
  Download,
  Layers,
  Lock,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { FormEvent } from 'react';
import {
  DISH_IMAGE_GALLERY,
  formatARS,
  type Category,
  type PlanFeatures,
  type Product,
  type ProductStation,
  type TenantEntitlements,
} from '../../types.ts';
import { ComboGroupsEditor, type ComboGroupDraft } from './ComboGroupsEditor.tsx';
import {
  DishVariantsModifiersEditor,
  type ModifierGroupDraft,
  type VariantDraft,
} from './DishVariantsModifiersEditor.tsx';

export interface AdminMenuTabProps {
  categories: Category[];
  products: Product[];
  features: PlanFeatures | null;
  limits: TenantEntitlements['plan']['limitsJson'] | null;
  planName: string;
  isBlocked: boolean;
  isProductsAtLimit: boolean;
  exportingData: boolean;
  catName: string;
  editingCatId: number | null;
  editingCatName: string;
  confirmDeleteCatId: number | null;
  prodCategoryId: number;
  prodStation: ProductStation;
  prodName: string;
  prodPricePesos: string;
  prodDesc: string;
  prodIngredients: string;
  prodAllergens: string;
  prodImageUrl: string;
  prodPrepMinutes: string;
  prodIsCombo: boolean;
  prodComboDraft: ComboGroupDraft[];
  prodVariantsDraft: VariantDraft[];
  prodModifiersDraft: ModifierGroupDraft[];
  confirmDeleteProdId: number | null;
  onUpgradeToPro: () => void;
  onGoToSubscription: () => void;
  onOpenImportModal: () => void;
  onExportPortableData: () => void;
  onSetCatName: (val: string) => void;
  onCreateCategory: (e: FormEvent) => void;
  onSetEditingCatId: (id: number | null) => void;
  onSetEditingCatName: (val: string) => void;
  onUpdateCategory: (id: number) => void;
  onSetConfirmDeleteCatId: (id: number | null) => void;
  onDeleteCategory: (id: number) => void;
  onSetProdCategoryId: (id: number) => void;
  onSetProdStation: (station: ProductStation) => void;
  onSetProdName: (val: string) => void;
  onSetProdPricePesos: (val: string) => void;
  onSetProdDesc: (val: string) => void;
  onSetProdIngredients: (val: string) => void;
  onSetProdAllergens: (val: string) => void;
  onSetProdImageUrl: (val: string) => void;
  onSetProdPrepMinutes: (val: string) => void;
  onSetProdIsCombo: (val: boolean) => void;
  onSetProdComboDraft: (val: ComboGroupDraft[]) => void;
  onSetProdVariantsDraft: (val: VariantDraft[]) => void;
  onSetProdModifiersDraft: (val: ModifierGroupDraft[]) => void;
  onCreateProduct: (e: FormEvent) => void;
  onOpenEditProductModal: (prod: Product) => void;
  onToggleProductAiPromote: (productId: number, nextPromote: boolean) => void;
  onToggleProduct: (productId: number, nextAvailable: boolean) => void;
  onSetConfirmDeleteProdId: (id: number | null) => void;
  onDeleteProduct: (id: number) => void;
}

export function AdminMenuTab({
  categories,
  products,
  features,
  limits,
  planName,
  isBlocked,
  isProductsAtLimit,
  exportingData,
  catName,
  editingCatId,
  editingCatName,
  confirmDeleteCatId,
  prodCategoryId,
  prodStation,
  prodName,
  prodPricePesos,
  prodDesc,
  prodIngredients,
  prodAllergens,
  prodImageUrl,
  prodPrepMinutes,
  prodIsCombo,
  prodComboDraft,
  prodVariantsDraft,
  prodModifiersDraft,
  confirmDeleteProdId,
  onUpgradeToPro,
  onGoToSubscription,
  onOpenImportModal,
  onExportPortableData,
  onSetCatName,
  onCreateCategory,
  onSetEditingCatId,
  onSetEditingCatName,
  onUpdateCategory,
  onSetConfirmDeleteCatId,
  onDeleteCategory,
  onSetProdCategoryId,
  onSetProdStation,
  onSetProdName,
  onSetProdPricePesos,
  onSetProdDesc,
  onSetProdIngredients,
  onSetProdAllergens,
  onSetProdImageUrl,
  onSetProdPrepMinutes,
  onSetProdIsCombo,
  onSetProdComboDraft,
  onSetProdVariantsDraft,
  onSetProdModifiersDraft,
  onCreateProduct,
  onOpenEditProductModal,
  onToggleProductAiPromote,
  onToggleProduct,
  onSetConfirmDeleteProdId,
  onDeleteProduct,
}: AdminMenuTabProps) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div>
          <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
            {features && !features.aiMenuImporter
              ? 'Portabilidad Sin Fricción & Respaldo de Carta'
              : 'Importador Rápido con IA & Portabilidad Sin Fricción'}
          </h2>
          <p className="text-xs text-slate-500">
            {features && !features.aiMenuImporter
              ? 'Descargá tu carta y registros en JSON cuando quieras. El Importador de Carta por Foto/PDF con IA está disponible desde el Plan Pro.'
              : 'Subí una foto, PDF o planilla de tu carta actual para crear categorías, platos y alérgenos en 30 segundos, o descargá toda tu información cuando quieras.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {features && !features.aiMenuImporter ? (
            <button
              type="button"
              onClick={onUpgradeToPro}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 text-xs font-bold text-amber-900"
            >
              <Lock className="h-3.5 w-3.5" />
              Importador IA (Plan Pro)
            </button>
          ) : (
            <button
              type="button"
              disabled={isBlocked}
              onClick={onOpenImportModal}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              Importar Carta con IA (Foto / PDF / Planilla)
            </button>
          )}

          <button
            type="button"
            disabled={exportingData}
            onClick={onExportPortableData}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-slate-700" />
            {exportingData ? 'Exportando...' : 'Exportar Datos'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
            <form onSubmit={onCreateCategory} className="space-y-3">
              <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
                1. Categorías
              </h2>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={catName}
                  onChange={(e) => onSetCatName(e.target.value)}
                  placeholder="Ej: Parrilla, Pastas, Bebidas..."
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Crear
                </button>
              </div>
            </form>

            {categories.length > 0 && (
              <div className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
                {categories.map((cat) => (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between gap-2 py-2 text-xs"
                  >
                    {editingCatId === cat.id ? (
                      <div className="flex flex-1 items-center gap-1.5">
                        <input
                          type="text"
                          value={editingCatName}
                          onChange={(e) => onSetEditingCatName(e.target.value)}
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => onUpdateCategory(cat.id)}
                          className="rounded-lg bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          Guardar
                        </button>
                        <button
                          type="button"
                          onClick={() => onSetEditingCatId(null)}
                          className="rounded-lg border border-slate-300 px-2 py-1 text-[11px] text-slate-600"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <>
                        <span className="font-semibold text-slate-800">{cat.name}</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onSetEditingCatId(cat.id);
                              onSetEditingCatName(cat.name);
                            }}
                            className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                          >
                            Editar
                          </button>
                          {confirmDeleteCatId === cat.id ? (
                            <>
                              <button
                                type="button"
                                onClick={() => onDeleteCategory(cat.id)}
                                className="rounded-md bg-red-700 px-2 py-1 text-[11px] font-bold text-white"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => onSetConfirmDeleteCatId(null)}
                                className="rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600"
                              >
                                No
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onSetConfirmDeleteCatId(cat.id)}
                              className="rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                            >
                              Eliminar
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <form
            onSubmit={onCreateProduct}
            className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3"
          >
            <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
              2. Nuevo Plato o Bebida
            </h2>

            {categories.length === 0 ? (
              <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
                Creá primero al menos una categoría arriba antes de agregar platos.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Categoría
                    <select
                      value={prodCategoryId || categories[0]?.id}
                      onChange={(e) => onSetProdCategoryId(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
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
                      value={prodStation}
                      onChange={(e) => onSetProdStation(e.target.value as ProductStation)}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                    >
                      <option value="kitchen">Cocina</option>
                      <option value="bar">Barra / Cafetería</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Nombre
                    <input
                      type="text"
                      required
                      value={prodName}
                      onChange={(e) => onSetProdName(e.target.value)}
                      placeholder="Ej: Bife de Chorizo"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700">
                    Precio Base (ARS)
                    <input
                      type="number"
                      min="1"
                      required
                      value={prodPricePesos}
                      onChange={(e) => onSetProdPricePesos(e.target.value)}
                      placeholder="18500"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </label>
                </div>

                <label className="block text-xs font-semibold text-slate-700">
                  Descripción
                  <textarea
                    rows={2}
                    value={prodDesc}
                    onChange={(e) => onSetProdDesc(e.target.value)}
                    placeholder="Corte madurado 400g con papas rotas..."
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Ingredientes (separados por coma)
                    <input
                      type="text"
                      value={prodIngredients}
                      onChange={(e) => onSetProdIngredients(e.target.value)}
                      placeholder="Carne vacuna, papas, romero"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700">
                    Alérgenos (opcional)
                    <input
                      type="text"
                      value={prodAllergens}
                      onChange={(e) => onSetProdAllergens(e.target.value)}
                      placeholder="Gluten, Lácteos"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Foto sugerida
                    <select
                      value={prodImageUrl}
                      onChange={(e) => onSetProdImageUrl(e.target.value)}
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
                    Minutos de preparación
                    <input
                      type="number"
                      min="2"
                      max="120"
                      value={prodPrepMinutes}
                      onChange={(e) => onSetProdPrepMinutes(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </label>
                </div>

                {features && !features.combosBuilder ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-center justify-between gap-2">
                    <span>
                      <strong>Combos Armables</strong> incluidos desde Plan Pro.
                    </span>
                    <button
                      type="button"
                      onClick={onUpgradeToPro}
                      className="shrink-0 rounded-lg bg-amber-700 px-2.5 py-1 text-[11px] font-bold text-white"
                    >
                      Mejorar
                    </button>
                  </div>
                ) : (
                  <>
                    <label className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50/50 px-3 py-2 text-xs font-semibold text-slate-800 cursor-pointer min-h-[38px]">
                      <input
                        type="checkbox"
                        checked={prodIsCombo}
                        onChange={(e) => onSetProdIsCombo(e.target.checked)}
                        className="h-4 w-4 accent-amber-700"
                      />
                      <span>Es Combo Armable (descuenta stock de componentes)</span>
                    </label>

                    {prodIsCombo && (
                      <ComboGroupsEditor
                        groups={prodComboDraft}
                        onChange={onSetProdComboDraft}
                        products={products}
                      />
                    )}
                  </>
                )}

                {features && !features.variantsAndModifiers ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-center justify-between gap-2">
                    <span>
                      <strong>Variantes y Modificadores</strong> con recargo incluidos desde Plan
                      Pro.
                    </span>
                    <button
                      type="button"
                      onClick={onUpgradeToPro}
                      className="shrink-0 rounded-lg bg-amber-700 px-2.5 py-1 text-[11px] font-bold text-white"
                    >
                      Mejorar
                    </button>
                  </div>
                ) : (
                  <DishVariantsModifiersEditor
                    variants={prodVariantsDraft}
                    onChangeVariants={onSetProdVariantsDraft}
                    modifiers={prodModifiersDraft}
                    onChangeModifiers={onSetProdModifiersDraft}
                  />
                )}

                {isProductsAtLimit && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
                    Alcanzaste el límite de {limits?.maxProducts} platos de tu plan{' '}
                    <strong>{planName}</strong>.{' '}
                    <button
                      type="button"
                      onClick={onGoToSubscription}
                      className="font-bold underline"
                    >
                      Ampliar cupo
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isProductsAtLimit || isBlocked}
                  className="min-h-[42px] w-full rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  Guardar Plato en la Carta
                </button>
              </>
            )}
          </form>
        </div>

        <div className="lg:col-span-7 space-y-3">
          <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
            Carta Actual ({products.length})
          </h2>

          {products.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              No hay platos cargados todavía. Usá el formulario de la izquierda para armar tu carta
              digital.
            </div>
          ) : (
            <div className="space-y-2.5">
              {products.map((prod) => {
                const cat = categories.find((c) => c.id === prod.categoryId);
                return (
                  <div
                    key={prod.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">{prod.name}</span>
                        {prod.isCombo && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                            <Layers className="h-3 w-3" />
                            Combo Armable
                          </span>
                        )}
                        <span className="text-xs text-slate-400">
                          · {cat?.name || 'Carta'} · {prod.station === 'bar' ? 'Barra' : 'Cocina'}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-xs font-semibold text-blue-800 tabular-nums">
                        {formatARS(prod.priceCents)} · {prod.prepMinutes} min
                        {prod.variantsJson.length > 0 ? ` · ${prod.variantsJson.length} var.` : ''}
                        {prod.modifierGroupsJson.length > 0
                          ? ` · ${prod.modifierGroupsJson.length} opc.`
                          : ''}
                      </p>
                      {prod.allergensJson.length > 0 && (
                        <p className="mt-0.5 text-[11px] text-amber-700">
                          Alérgenos: {prod.allergensJson.join(', ')}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {features?.aiAssistant && (
                        <button
                          type="button"
                          onClick={() => onToggleProductAiPromote(prod.id, !prod.isAiPromoted)}
                          className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                            prod.isAiPromoted
                              ? 'border-blue-600 bg-blue-700 text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                          title="Priorizar este plato en las recomendaciones del Mozo IA"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          {prod.isAiPromoted ? 'En Mozo IA' : 'Impulsar IA'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onOpenEditProductModal(prod)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Editar
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleProduct(prod.id, !prod.isAvailable)}
                        className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold transition-colors ${
                          prod.isAvailable
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'border-slate-300 bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {prod.isAvailable ? 'Disponible' : 'Pausado'}
                      </button>

                      {confirmDeleteProdId === prod.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onDeleteProduct(prod.id)}
                            className="min-h-[36px] rounded-lg bg-red-700 px-2.5 text-xs font-bold text-white"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => onSetConfirmDeleteProdId(null)}
                            className="min-h-[36px] rounded-lg border border-slate-300 px-2 text-xs text-slate-600"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSetConfirmDeleteProdId(prod.id)}
                          className="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                          title="Eliminar plato"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
