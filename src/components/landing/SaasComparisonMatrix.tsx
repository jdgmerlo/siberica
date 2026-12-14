import { Fragment } from 'react';
import { Check, Minus } from 'lucide-react';
import { PLAN_FEATURE_LABELS, type SaasPlanRecord } from '../../types.ts';

interface SaasComparisonMatrixProps {
  plans: SaasPlanRecord[];
}

export function SaasComparisonMatrix({ plans }: SaasComparisonMatrixProps) {
  if (plans.length === 0) return null;

  return (
    <section id="comparativa" className="mx-auto max-w-[1280px] px-4 py-14 sm:px-6 space-y-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
          Detalle Técnico por Plan
        </p>
        <h2 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-[#061B36]">
          Comparativa detallada de módulos y cuotas
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Cada funcionalidad se habilita automáticamente según el plan contratado.
        </p>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-[#DCE5F0] bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#DCE5F0] bg-[#061B36] text-white">
            <tr>
              <th className="px-4 py-3.5 font-bold">Módulo / Capacidad</th>
              {plans.map((p) => (
                <th key={p.id} className="px-4 py-3.5 text-center font-bold">
                  {p.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="px-4 py-3 font-semibold text-slate-800">Sucursales máximas</td>
              {plans.map((p) => (
                <td key={p.id} className="px-4 py-3 text-center font-mono font-bold tabular-nums">
                  {p.limitsJson.maxBranches}
                </td>
              ))}
            </tr>
            <tr>
              <td className="px-4 py-3 font-semibold text-slate-800">Mesas QR máximas</td>
              {plans.map((p) => (
                <td key={p.id} className="px-4 py-3 text-center font-mono font-bold tabular-nums">
                  {p.limitsJson.maxTables}
                </td>
              ))}
            </tr>
            <tr>
              <td className="px-4 py-3 font-semibold text-slate-800">Platos en carta</td>
              {plans.map((p) => (
                <td key={p.id} className="px-4 py-3 text-center font-mono font-bold tabular-nums">
                  {p.limitsJson.maxProducts}
                </td>
              ))}
            </tr>
            <tr>
              <td className="px-4 py-3 font-semibold text-slate-800">Usuarios de equipo</td>
              {plans.map((p) => (
                <td key={p.id} className="px-4 py-3 text-center font-mono font-bold tabular-nums">
                  {p.limitsJson.maxStaffUsers}
                </td>
              ))}
            </tr>
            <tr>
              <td className="px-4 py-3 font-semibold text-slate-800">Consultas IA mensuales</td>
              {plans.map((p) => (
                <td key={p.id} className="px-4 py-3 text-center font-mono font-bold tabular-nums">
                  {p.limitsJson.monthlyAiRequests}
                </td>
              ))}
            </tr>
            {PLAN_FEATURE_LABELS.map((feat, idx) => {
              const prevCat = idx > 0 ? PLAN_FEATURE_LABELS[idx - 1].category : null;
              const showCatHeader = feat.category !== prevCat;
              return (
                <Fragment key={feat.key}>
                  {showCatHeader && (
                    <tr className="bg-[#F3F6FA]">
                      <td
                        colSpan={plans.length + 1}
                        className="px-4 py-2 text-[11px] font-extrabold uppercase tracking-wider text-blue-800"
                      >
                        {feat.category}
                      </td>
                    </tr>
                  )}
                  <tr className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#061B36]">
                        {feat.label}{' '}
                        <span className="font-mono text-[11px] font-medium text-slate-400">
                          · {feat.importance}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500">{feat.description}</p>
                    </td>
                    {plans.map((p) => {
                      const enabled = Boolean(p.featuresJson[feat.key]);
                      return (
                        <td key={p.id} className="px-4 py-3 text-center">
                          {enabled ? (
                            <Check className="mx-auto h-4 w-4 text-blue-700" />
                          ) : (
                            <Minus className="mx-auto h-4 w-4 text-slate-300" />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
