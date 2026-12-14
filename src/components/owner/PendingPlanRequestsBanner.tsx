import { ArrowRight, BellRing, CheckCircle2, XCircle } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import type { PlanChangeRequestRecord } from '../../types.ts';

export interface PendingPlanRequestsBannerProps {
  requests: PlanChangeRequestRecord[];
  busyPlanReqId: number | null;
  reviewNotesById: Record<number, string>;
  setReviewNotesById: Dispatch<SetStateAction<Record<number, string>>>;
  onApprove: (requestId: number) => Promise<void>;
  onReject: (requestId: number) => Promise<void>;
}

export function PendingPlanRequestsBanner({
  requests,
  busyPlanReqId,
  reviewNotesById,
  setReviewNotesById,
  onApprove,
  onReject,
}: PendingPlanRequestsBannerProps) {
  if (requests.length === 0) return null;

  return (
    <section className="rounded-2xl border border-amber-300 bg-amber-50/70 p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BellRing className="h-4 w-4 text-amber-700" />
          <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
            Solicitudes de Cambio de Plan Pendientes ({requests.length})
          </h2>
        </div>
        <span className="text-xs font-medium text-amber-900">
          Requieren confirmación del Owner para activar el nuevo plan en la cuenta del restaurante
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {requests.map((reqItem) => {
          const busy = busyPlanReqId === reqItem.id;
          return (
            <div
              key={reqItem.id}
              className="rounded-xl border border-amber-200 bg-white p-4 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-slate-900">{reqItem.tenantName}</p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Solicitado por <span className="font-mono">{reqItem.requestedByEmail}</span> ·{' '}
                    {new Date(reqItem.createdAt).toLocaleString('es-AR')}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-mono text-xs font-bold text-amber-900">
                  {reqItem.currentPlanCode}
                  <ArrowRight className="h-3 w-3" />
                  {reqItem.requestedPlanCode}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                <span>
                  Ciclo:{' '}
                  <strong className="text-slate-900">
                    {reqItem.billingCycle === 'annual' ? 'Anual' : 'Mensual'}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Medio:{' '}
                  <strong className="text-slate-900">
                    {reqItem.paymentGateway === 'mercadopago_saas'
                      ? 'Mercado Pago'
                      : reqItem.paymentGateway === 'transfer'
                        ? 'Transferencia'
                        : `Tarjeta ****${reqItem.cardLast4 || '4242'}`}
                  </strong>
                </span>
                <span>·</span>
                <span className="font-mono">{reqItem.billingEmail}</span>
              </div>

              {reqItem.notes && (
                <p className="rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-700">
                  Nota del local: “{reqItem.notes}”
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  value={reviewNotesById[reqItem.id] || ''}
                  onChange={(e) =>
                    setReviewNotesById((prev) => ({ ...prev, [reqItem.id]: e.target.value }))
                  }
                  placeholder="Nota interna / motivo (opcional)..."
                  className="min-w-[180px] flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onReject(reqItem.id)}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Rechazar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onApprove(reqItem.id)}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-blue-700 px-3.5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {busy ? 'Procesando...' : 'Confirmar y Activar'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
