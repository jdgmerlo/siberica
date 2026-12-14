import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AuditEntry } from '../../types.ts';

interface AdminAuditLogsTabProps {
  tenantLabel: string;
  auditLogs: AuditEntry[];
}

function isAntifraudAction(entry: AuditEntry): boolean {
  const action = String(entry.action || '').toUpperCase();
  const details = String(entry.details || '').toUpperCase();
  return (
    action.includes('CANCEL') ||
    action.includes('VOID') ||
    action.includes('REJECT') ||
    action.includes('CREDIT_NOTE') ||
    action.includes('DISCOUNT') ||
    action.includes('EDIT') ||
    action.includes('PIN') ||
    action.includes('REFUND') ||
    action.includes('DIFFERENCE') ||
    action.includes('ANTIFRAUD') ||
    details.includes('ANUL') ||
    details.includes('DESCUENTO') ||
    details.includes('NOTA DE CRÉDITO') ||
    details.includes('DIFERENCIA')
  );
}

export function AdminAuditLogsTab({ tenantLabel, auditLogs }: AdminAuditLogsTabProps) {
  const [filterMode, setFilterMode] = useState<'antifraud' | 'all'>('antifraud');

  const antifraudLogs = useMemo(() => auditLogs.filter(isAntifraudAction), [auditLogs]);
  const visibleLogs = filterMode === 'antifraud' ? antifraudLogs : auditLogs;

  const cancellationsCount = useMemo(
    () =>
      antifraudLogs.filter((l) => {
        const act = l.action.toUpperCase();
        return act.includes('CANCEL') || act.includes('VOID') || act.includes('CREDIT_NOTE');
      }).length,
    [antifraudLogs],
  );

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-700">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-extrabold tracking-tight text-slate-900">
                Alertas Antifraude &amp; Control Interno · {tenantLabel}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Supervisá anulaciones de pedidos, notas de crédito, descuentos aplicados, cambios de
                operador por PIN y diferencias de arqueo de caja.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs">
            <button
              type="button"
              onClick={() => setFilterMode('antifraud')}
              className={`rounded-lg px-3 py-1.5 font-bold transition-colors ${
                filterMode === 'antifraud'
                  ? 'bg-[#061B36] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Alertas Antifraude ({antifraudLogs.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`rounded-lg px-3 py-1.5 font-bold transition-colors ${
                filterMode === 'all'
                  ? 'bg-[#061B36] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Todos los Eventos ({auditLogs.length})
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
              Alertas Antifraude Detectadas
            </p>
            <p className="mt-1 font-mono text-xl font-extrabold text-amber-950 tabular-nums">
              {antifraudLogs.length}
            </p>
          </div>
          <div className="rounded-xl border border-red-200 bg-red-50/60 px-4 py-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-red-700">
              Anulaciones &amp; Notas Crédito
            </p>
            <p className="mt-1 font-mono text-xl font-extrabold text-red-900 tabular-nums">
              {cancellationsCount}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Total Registros Auditados
            </p>
            <p className="mt-1 font-mono text-xl font-extrabold text-slate-900 tabular-nums">
              {auditLogs.length}
            </p>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <h3 className="font-display text-sm font-bold tracking-tight text-slate-900">
            {filterMode === 'antifraud'
              ? 'Historial de Alertas Antifraude'
              : 'Registro Completo de Auditoría del Restaurante'}
          </h3>
          <span className="font-mono text-[11px] text-slate-500">
            {visibleLogs.length} registros
          </span>
        </div>

        {visibleLogs.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-5 py-10 text-center text-xs text-slate-500">
            <ShieldCheck className="h-6 w-6 text-emerald-600" />
            <p>
              {filterMode === 'antifraud'
                ? 'Sin alertas antifraude registradas. Todas las operaciones de caja y salón están limpias.'
                : 'No hay eventos de auditoría registrados todavía.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-bold">Fecha</th>
                  <th className="px-4 py-2.5 font-bold">Operador</th>
                  <th className="px-4 py-2.5 font-bold">Evento</th>
                  <th className="px-4 py-2.5 font-bold">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleLogs.map((log) => {
                  const sensitive = isAntifraudAction(log);
                  return (
                    <tr key={log.id} className={sensitive ? 'bg-amber-50/35' : ''}>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-500">
                        {new Date(log.timestamp).toLocaleString('es-AR')}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-700">{log.actorEmail}</td>
                      <td
                        className={`px-4 py-2.5 font-mono font-semibold ${
                          sensitive ? 'text-amber-800' : 'text-blue-800'
                        }`}
                      >
                        {log.action}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{log.details}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
