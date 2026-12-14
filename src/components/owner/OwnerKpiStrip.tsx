import { formatARS } from '../../types.ts';

export interface OwnerKpiStripProps {
  mrrCents: number;
  arrCents: number;
  activeTenants: number;
  tenantsCount: number;
  trialingCount: number;
  pastDueCount: number;
  totalTables: number;
  totalRevenueCents: number;
  totalOrders: number;
  openErrorCount: number;
}

export function OwnerKpiStrip({
  mrrCents,
  arrCents,
  activeTenants,
  tenantsCount,
  trialingCount,
  pastDueCount,
  totalTables,
  totalRevenueCents,
  totalOrders,
  openErrorCount,
}: OwnerKpiStripProps) {
  return (
    <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Ingreso Mensual</p>
        <p className="mt-1 font-mono text-xl font-extrabold text-blue-800 tabular-nums">
          {formatARS(mrrCents)}
        </p>
      </div>
      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Proyección Anual</p>
        <p className="mt-1 font-mono text-xl font-extrabold text-slate-900 tabular-nums">
          {formatARS(arrCents)}
        </p>
      </div>
      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Locales Activos</p>
        <p className="mt-1 font-mono text-xl font-extrabold text-slate-900 tabular-nums">
          {activeTenants} / {tenantsCount}
        </p>
      </div>
      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Trials / Mora</p>
        <p className="mt-1 font-mono text-xl font-extrabold text-amber-700 tabular-nums">
          {trialingCount} ·{' '}
          <span className={pastDueCount > 0 ? 'text-red-700' : 'text-slate-600'}>
            {pastDueCount}
          </span>
        </p>
      </div>
      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Mesas QR Totales</p>
        <p className="mt-1 font-mono text-xl font-extrabold text-slate-900 tabular-nums">
          {totalTables}
        </p>
      </div>
      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">GMV Procesado</p>
        <p className="mt-1 font-mono text-xl font-extrabold text-slate-900 tabular-nums">
          {formatARS(totalRevenueCents)}
        </p>
        <p className="text-[11px] font-mono text-slate-400 tabular-nums">{totalOrders} pedidos</p>
      </div>
      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] col-span-2 sm:col-span-1">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Fallos Reportados</p>
        <p
          className={`mt-1 font-mono text-xl font-extrabold tabular-nums ${
            openErrorCount > 0 ? 'text-red-700' : 'text-emerald-700'
          }`}
        >
          {openErrorCount} abiertos
        </p>
      </div>
    </section>
  );
}
