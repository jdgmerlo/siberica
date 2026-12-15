import { Save } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import {
  PLAN_FEATURE_LABELS,
  formatARS,
  type PlanFeatureCategory,
  type PlanFeatures,
  type SaasPlanRecord,
} from '../../types.ts';

export interface OwnerPlansTabProps {
  plans: SaasPlanRecord[];
  planDrafts: Record<number, SaasPlanRecord>;
  setPlanDrafts: Dispatch<SetStateAction<Record<number, SaasPlanRecord>>>;
  savingPlanId: number | null;
  savingAllPlans: boolean;
  isPlanDirty: (saved: SaasPlanRecord, draft?: SaasPlanRecord) => boolean;
  onResetPlanDraft: (planId: number) => void;
  onSavePlanDraft: (planId: number) => Promise<void>;
  onSaveAllDirtyPlans: () => Promise<void>;
}

export function OwnerPlansTab({
  plans,
  planDrafts,
  setPlanDrafts,
  savingPlanId,
  savingAllPlans,
  isPlanDirty,
  onResetPlanDraft,
  onSavePlanDraft,
  onSaveAllDirtyPlans,
}: OwnerPlansTabProps) {
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold tracking-tight text-slate-900">
            Configuración Editable de Planes, Precios y Funcionalidades
          </h2>
          <p className="text-xs text-slate-500">
            Modificá tarifas mensuales/anuales, días de prueba, cuotas y módulos de cada plan. Al
            guardar se actualizan en tiempo real la web comercial (/saas), el alta de locales y el
            panel de cada restaurante (/admin).
          </p>
        </div>
        {plans.some((pl) => isPlanDirty(pl, planDrafts[pl.id])) && (
          <button
            type="button"
            disabled={savingAllPlans || savingPlanId !== null}
            onClick={() => void onSaveAllDirtyPlans()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white shadow-xs hover:bg-blue-800 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {savingAllPlans ? 'Guardando cambios...' : 'Guardar todos los cambios'}
          </button>
        )}
      </div>

      {/* EDITOR RÁPIDO DE TARIFAS ARS */}
      <div className="rounded-2xl border border-sky-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-800">
              Tarifario Comercial (ARS)
            </p>
            <h3 className="font-display text-sm font-bold text-slate-900">
              Editor Rápido de Precios por Plan
            </h3>
          </div>
          <span className="text-[11px] text-slate-500">
            Ingresá montos en pesos argentinos (sin centavos).
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {plans.map((pl) => {
            const draft = planDrafts[pl.id] || pl;
            const dirty = isPlanDirty(pl, planDrafts[pl.id]);
            const monthlyPesos = Math.round(draft.monthlyPriceCents / 100);
            const annualPesos = Math.round(draft.annualPriceCents / 100);
            const annualMonthlyEqCents = Math.round(draft.annualPriceCents / 12);
            const fullYearMonthlyCents = draft.monthlyPriceCents * 12;
            const discountPct =
              fullYearMonthlyCents > 0 && draft.annualPriceCents < fullYearMonthlyCents
                ? Math.round(
                    ((fullYearMonthlyCents - draft.annualPriceCents) / fullYearMonthlyCents) * 100,
                  )
                : 0;
            const updateDraft = (updater: (prev: SaasPlanRecord) => SaasPlanRecord) => {
              setPlanDrafts((prev) => ({
                ...prev,
                [pl.id]: updater(prev[pl.id] || pl),
              }));
            };

            return (
              <div
                key={`quick-price-${pl.id}`}
                className={`rounded-xl border p-4 space-y-3 transition-colors ${
                  dirty
                    ? 'border-amber-300 bg-amber-50/40'
                    : 'border-slate-200 bg-slate-50/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-[10px] font-bold uppercase text-blue-800">
                      {pl.code}
                    </span>
                    <h4 className="font-display text-sm font-extrabold text-slate-900">
                      {draft.name}
                    </h4>
                  </div>
                  {dirty ? (
                    <span className="rounded-md border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                      Sin guardar
                    </span>
                  ) : (
                    <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                      Publicado
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Mensual (ARS)
                    <div className="relative mt-1">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-400">
                        $
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="0"
                        value={monthlyPesos === 0 ? '' : String(monthlyPesos)}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, '');
                          const pesos = digits === '' ? 0 : Math.min(5_000_000, Number(digits));
                          updateDraft((p) => ({
                            ...p,
                            monthlyPriceCents: pesos * 100,
                          }));
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white pl-6 pr-2.5 py-1.5 font-mono text-xs font-bold text-slate-900"
                      />
                    </div>
                    <span className="mt-1 block font-mono text-[10px] text-slate-500">
                      {formatARS(draft.monthlyPriceCents)} / mes
                    </span>
                  </label>

                  <label className="block text-[11px] font-semibold text-slate-700">
                    Anual (ARS)
                    <div className="relative mt-1">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-400">
                        $
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="0"
                        value={annualPesos === 0 ? '' : String(annualPesos)}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, '');
                          const pesos = digits === '' ? 0 : Math.min(50_000_000, Number(digits));
                          updateDraft((p) => ({
                            ...p,
                            annualPriceCents: pesos * 100,
                          }));
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white pl-6 pr-2.5 py-1.5 font-mono text-xs font-bold text-slate-900"
                      />
                    </div>
                    <span className="mt-1 block font-mono text-[10px] text-slate-500">
                      {formatARS(annualMonthlyEqCents)}/mes
                      {discountPct > 0 ? ` (${discountPct}% off)` : ''}
                    </span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      updateDraft((p) => ({
                        ...p,
                        annualPriceCents: p.monthlyPriceCents * 10,
                      }))
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Anual = 10 meses (2 gratis)
                  </button>
                  <div className="flex items-center gap-1.5">
                    {dirty && (
                      <button
                        type="button"
                        onClick={() => onResetPlanDraft(pl.id)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                      >
                        Descartar
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={savingPlanId === pl.id || savingAllPlans}
                      onClick={() => void onSavePlanDraft(pl.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1 text-[11px] font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Save className="h-3 w-3" />
                      {savingPlanId === pl.id ? 'Guardando...' : 'Guardar'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        {plans.map((pl) => {
          const draft = planDrafts[pl.id] || pl;
          const dirty = isPlanDirty(pl, planDrafts[pl.id]);
          const updateDraft = (updater: (prev: SaasPlanRecord) => SaasPlanRecord) => {
            setPlanDrafts((prev) => ({
              ...prev,
              [pl.id]: updater(prev[pl.id] || pl),
            }));
          };
          return (
            <div
              key={pl.id}
              className={`rounded-2xl border bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4 flex flex-col justify-between ${
                dirty ? 'border-amber-300 ring-1 ring-amber-200' : 'border-slate-200/90'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <span className="font-mono text-xs font-bold uppercase text-blue-800">
                      Código: {draft.code}
                    </span>
                    <h3 className="font-display text-base font-bold tracking-tight text-slate-900">
                      {draft.name}
                    </h3>
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <label className="inline-flex items-center gap-1 font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={draft.isActive}
                        onChange={(e) =>
                          updateDraft((p) => ({ ...p, isActive: e.target.checked }))
                        }
                      />
                      Activo
                    </label>
                    <label className="inline-flex items-center gap-1 font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={draft.isFeatured}
                        onChange={(e) =>
                          updateDraft((p) => ({ ...p, isFeatured: e.target.checked }))
                        }
                      />
                      Destacado
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Nombre visible
                    <input
                      type="text"
                      value={draft.name}
                      onChange={(e) => updateDraft((p) => ({ ...p, name: e.target.value }))}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700">
                    Días de prueba (Trial)
                    <input
                      type="number"
                      min={0}
                      max={90}
                      value={draft.trialDays}
                      onChange={(e) =>
                        updateDraft((p) => ({ ...p, trialDays: Number(e.target.value) || 0 }))
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-1.5 font-mono text-xs"
                    />
                  </label>
                </div>

                <label className="block text-xs font-semibold text-slate-700">
                  Subtítulo comercial
                  <input
                    type="text"
                    value={draft.tagline}
                    onChange={(e) => updateDraft((p) => ({ ...p, tagline: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  Público objetivo
                  <input
                    type="text"
                    value={draft.targetAudience}
                    onChange={(e) =>
                      updateDraft((p) => ({ ...p, targetAudience: e.target.value }))
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    Precio Mensual (ARS)
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="0"
                      value={
                        Math.round(draft.monthlyPriceCents / 100) === 0
                          ? ''
                          : String(Math.round(draft.monthlyPriceCents / 100))
                      }
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '');
                        const pesos = digits === '' ? 0 : Math.min(5_000_000, Number(digits));
                        updateDraft((p) => ({
                          ...p,
                          monthlyPriceCents: pesos * 100,
                        }));
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-1.5 font-mono text-xs font-bold"
                    />
                    <span className="mt-0.5 block font-mono text-[10px] text-slate-500">
                      {formatARS(draft.monthlyPriceCents)} / mes
                    </span>
                  </label>
                  <label className="block text-xs font-semibold text-slate-700">
                    Precio Anual (ARS)
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="0"
                      value={
                        Math.round(draft.annualPriceCents / 100) === 0
                          ? ''
                          : String(Math.round(draft.annualPriceCents / 100))
                      }
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '');
                        const pesos = digits === '' ? 0 : Math.min(50_000_000, Number(digits));
                        updateDraft((p) => ({
                          ...p,
                          annualPriceCents: pesos * 100,
                        }));
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-1.5 font-mono text-xs font-bold"
                    />
                    <span className="mt-0.5 block font-mono text-[10px] text-slate-500">
                      {formatARS(draft.annualPriceCents)} / año
                    </span>
                  </label>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                    Cuotas Operativas
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[11px] font-semibold text-slate-700">
                      Máx. Sucursales
                      <input
                        type="number"
                        min={1}
                        value={draft.limitsJson.maxBranches}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            limitsJson: {
                              ...p.limitsJson,
                              maxBranches: Math.max(1, Number(e.target.value) || 1),
                            },
                          }))
                        }
                        className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                      />
                    </label>
                    <label className="text-[11px] font-semibold text-slate-700">
                      Máx. Mesas QR
                      <input
                        type="number"
                        min={1}
                        value={draft.limitsJson.maxTables}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            limitsJson: {
                              ...p.limitsJson,
                              maxTables: Math.max(1, Number(e.target.value) || 1),
                            },
                          }))
                        }
                        className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                      />
                    </label>
                    <label className="text-[11px] font-semibold text-slate-700">
                      Máx. Platos
                      <input
                        type="number"
                        min={1}
                        value={draft.limitsJson.maxProducts}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            limitsJson: {
                              ...p.limitsJson,
                              maxProducts: Math.max(1, Number(e.target.value) || 1),
                            },
                          }))
                        }
                        className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                      />
                    </label>
                    <label className="text-[11px] font-semibold text-slate-700">
                      Máx. Usuarios Staff
                      <input
                        type="number"
                        min={1}
                        value={draft.limitsJson.maxStaffUsers}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            limitsJson: {
                              ...p.limitsJson,
                              maxStaffUsers: Math.max(1, Number(e.target.value) || 1),
                            },
                          }))
                        }
                        className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                      />
                    </label>
                    <label className="col-span-2 text-[11px] font-semibold text-slate-700">
                      Consultas IA Mensuales (0 = sin IA)
                      <input
                        type="number"
                        min={0}
                        value={draft.limitsJson.monthlyAiRequests}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            limitsJson: {
                              ...p.limitsJson,
                              monthlyAiRequests: Math.max(0, Number(e.target.value) || 0),
                            },
                          }))
                        }
                        className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                      />
                    </label>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                      Módulos Habilitados por Categoría
                    </p>
                    <span className="font-mono text-[11px] font-bold text-blue-800 tabular-nums">
                      {PLAN_FEATURE_LABELS.filter((f) => Boolean(draft.featuresJson[f.key])).length} /{' '}
                      {PLAN_FEATURE_LABELS.length}
                    </span>
                  </div>
                  {(
                    Array.from(
                      new Set(PLAN_FEATURE_LABELS.map((f) => f.category)),
                    ) as PlanFeatureCategory[]
                  ).map((category) => (
                    <div key={category} className="space-y-1.5">
                      <p className="text-[11px] font-extrabold text-blue-900 border-b border-slate-100 pb-1">
                        {category}
                      </p>
                      <div className="grid grid-cols-1 gap-1.5">
                        {PLAN_FEATURE_LABELS.filter((f) => f.category === category).map((feat) => (
                          <label
                            key={feat.key}
                            className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs hover:bg-slate-50"
                          >
                            <span className="flex items-start gap-2">
                              <input
                                type="checkbox"
                                checked={Boolean(draft.featuresJson[feat.key])}
                                onChange={(e) =>
                                  updateDraft((p) => ({
                                    ...p,
                                    featuresJson: {
                                      ...p.featuresJson,
                                      [feat.key as keyof PlanFeatures]: e.target.checked,
                                    },
                                  }))
                                }
                                className="mt-0.5"
                              />
                              <span className="font-medium text-slate-800">{feat.label}</span>
                            </span>
                            <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-500">
                              {feat.importance}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {((draft.featuresJson.tableRequestsQr && !draft.featuresJson.waiterApp) ||
                ((draft.featuresJson.aiAssistant || draft.featuresJson.aiMenuImporter) &&
                  draft.limitsJson.monthlyAiRequests <= 0)) && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-[11px] font-medium text-amber-900 space-y-1">
                  <p className="font-bold">Revisar coherencia de módulos:</p>
                  {draft.featuresJson.tableRequestsQr && !draft.featuresJson.waiterApp && (
                    <p>
                      • Activaste <strong>Llamar Mozo &amp; Pedir Cuenta desde QR</strong> sin{' '}
                      <strong>App Mozos &amp; Salón</strong>.
                    </p>
                  )}
                  {(draft.featuresJson.aiAssistant || draft.featuresJson.aiMenuImporter) &&
                    draft.limitsJson.monthlyAiRequests <= 0 && (
                      <p>
                        • Activaste módulos de <strong>IA</strong> pero{' '}
                        <strong>Consultas IA Mensuales</strong> está en 0 (se bloquearán en
                        runtime).
                      </p>
                    )}
                </div>
              )}

              <button
                type="button"
                disabled={savingPlanId === pl.id}
                onClick={() => void onSavePlanDraft(pl.id)}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {savingPlanId === pl.id ? 'Guardando...' : `Guardar Plan ${draft.name}`}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
