import { Clock, Inbox, RefreshCw } from 'lucide-react';
import {
  formatARS,
  type PlanChangeRequestRecord,
  type SaasLeadRecord,
  type SubscriptionInvoiceRecord,
} from '../../types.ts';

export interface OwnerBillingTabProps {
  runningBillingCycle: boolean;
  onRunBillingCycle: () => Promise<void>;
  planChangeRequests: PlanChangeRequestRecord[];
  subscriptionInvoices: SubscriptionInvoiceRecord[];
  leads: SaasLeadRecord[];
  onLeadStatusChange: (
    leadId: number,
    status: 'new' | 'contacted' | 'converted',
  ) => Promise<void>;
}

export function OwnerBillingTab({
  runningBillingCycle,
  onRunBillingCycle,
  planChangeRequests,
  subscriptionInvoices,
  leads,
  onLeadStatusChange,
}: OwnerBillingTabProps) {
  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div>
          <h2 className="font-display text-base font-bold tracking-tight text-slate-900">
            Ciclo de Cobros Automáticos &amp; Comprobantes SaaS
          </h2>
          <p className="text-xs text-slate-500">
            El sistema ejecuta renovaciones y vencimientos de trials cada 6 horas. También podés
            ejecutarlo manualmente para cobrar o auditar suscripciones vencidas.
          </p>
        </div>
        <button
          type="button"
          disabled={runningBillingCycle}
          onClick={() => void onRunBillingCycle()}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${runningBillingCycle ? 'animate-spin' : ''}`} />
          {runningBillingCycle ? 'Procesando...' : 'Ejecutar ciclo de renovaciones'}
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-3.5">
          <Clock className="h-4 w-4 text-blue-700" />
          <h3 className="font-display text-sm font-bold tracking-tight text-slate-900">
            Historial de Solicitudes de Cambio de Plan ({planChangeRequests.length})
          </h3>
        </div>
        {planChangeRequests.length === 0 ? (
          <p className="px-5 py-6 text-center text-xs text-slate-500">
            Ningún restaurante solicitó cambios de plan todavía.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-bold">Fecha</th>
                  <th className="px-4 py-2.5 font-bold">Restaurante</th>
                  <th className="px-4 py-2.5 font-bold">Cambio Solicitado</th>
                  <th className="px-4 py-2.5 font-bold">Solicitante</th>
                  <th className="px-4 py-2.5 font-bold">Estado</th>
                  <th className="px-4 py-2.5 font-bold">Resolución</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {planChangeRequests.map((reqItem) => (
                  <tr key={reqItem.id}>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-500">
                      {new Date(reqItem.createdAt).toLocaleString('es-AR')}
                    </td>
                    <td className="px-4 py-2.5 font-bold text-slate-900">{reqItem.tenantName}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-800">
                      {reqItem.currentPlanCode} → {reqItem.requestedPlanCode} (
                      {reqItem.billingCycle === 'annual' ? 'Anual' : 'Mensual'})
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{reqItem.requestedByEmail}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                          reqItem.status === 'approved'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : reqItem.status === 'pending'
                              ? 'border-amber-200 bg-amber-50 text-amber-800'
                              : reqItem.status === 'rejected'
                                ? 'border-red-200 bg-red-50 text-red-700'
                                : 'border-slate-200 bg-slate-100 text-slate-600'
                        }`}
                      >
                        {reqItem.status === 'approved'
                          ? 'Confirmado'
                          : reqItem.status === 'pending'
                            ? 'Pendiente'
                            : reqItem.status === 'rejected'
                              ? 'Rechazado'
                              : 'Cancelado'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {reqItem.reviewNotes ||
                        (reqItem.reviewedByEmail ? `Por ${reqItem.reviewedByEmail}` : '—')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-3.5">
          <h3 className="font-display text-sm font-bold tracking-tight text-slate-900">
            Últimos Cobros de Suscripciones ({subscriptionInvoices.length})
          </h3>
        </div>
        {subscriptionInvoices.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-slate-500">
            Todavía no se emitieron comprobantes de suscripción.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-bold">Fecha</th>
                  <th className="px-4 py-2.5 font-bold">Restaurante</th>
                  <th className="px-4 py-2.5 font-bold">Plan / Ciclo</th>
                  <th className="px-4 py-2.5 font-bold">Pasarela</th>
                  <th className="px-4 py-2.5 font-bold">Estado</th>
                  <th className="px-4 py-2.5 text-right font-bold">Importe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {subscriptionInvoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-500">
                      {new Date(inv.createdAt).toLocaleDateString('es-AR')}
                    </td>
                    <td className="px-4 py-2.5 font-bold text-slate-900">
                      {inv.tenantName || `Restaurante #${inv.tenantId}`}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-700">
                      {inv.planCode} · {inv.billingCycle === 'annual' ? 'Anual' : 'Mensual'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{inv.paymentGateway}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                          inv.status === 'paid'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-amber-200 bg-amber-50 text-amber-800'
                        }`}
                      >
                        {inv.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                      {formatARS(inv.amountCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-3.5">
          <Inbox className="h-4 w-4 text-blue-700" />
          <h3 className="font-display text-sm font-bold tracking-tight text-slate-900">
            Solicitudes de Demo &amp; Leads Comerciales ({leads.length})
          </h3>
        </div>
        {leads.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-slate-500">
            Aún no hay consultas recibidas desde /saas.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {leads.map((ld) => (
              <div key={ld.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
                <div className="space-y-0.5">
                  <p className="font-bold text-slate-900">
                    {ld.restaurantName} ·{' '}
                    <span className="font-normal text-slate-600">{ld.city}</span>
                  </p>
                  <p className="text-slate-600">
                    {ld.contactName} · <span className="font-mono">{ld.email}</span>
                    {ld.phone ? ` · ${ld.phone}` : ''} · Interés:{' '}
                    <strong className="font-mono">{ld.planInterest}</strong> (
                    {ld.tablesCountEstimate} mesas)
                  </p>
                  {ld.notes && <p className="italic text-slate-500">“{ld.notes}”</p>}
                </div>
                <select
                  value={ld.status}
                  onChange={(e) =>
                    void onLeadStatusChange(
                      ld.id,
                      e.target.value as 'new' | 'contacted' | 'converted',
                    )
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                >
                  <option value="new">Nuevo</option>
                  <option value="contacted">Contactado</option>
                  <option value="converted">Convertido</option>
                </select>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
