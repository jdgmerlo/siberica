import {
  ORDER_CHANNEL_LABELS,
  ORDER_STATUS_META,
  formatARS,
  type Order,
  type OrderStatus,
} from '../../types.ts';

interface AdminQrOrdersTabProps {
  orders: Order[];
  filter: 'active' | 'all';
  onFilterChange: (next: 'active' | 'all') => void;
  activeQrOrdersCount: number;
  busyBasicOrderId: number | null;
  isBlocked: boolean;
  onUpdateStatus: (orderId: number, status: OrderStatus) => void;
  onMarkPaid: (orderId: number, paymentStatus: 'paid' | 'unpaid') => void;
}

export function AdminQrOrdersTab({
  orders,
  filter,
  onFilterChange,
  activeQrOrdersCount,
  busyBasicOrderId,
  isBlocked,
  onUpdateStatus,
  onMarkPaid,
}: AdminQrOrdersTabProps) {
  const filtered = orders.filter((o) =>
    filter === 'active'
      ? ['Received', 'Accepted', 'InPreparation', 'Ready'].includes(o.status)
      : true,
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div>
          <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
            Recepción de Pedidos QR &amp; Cobro Rápido
          </h2>
          <p className="text-xs text-slate-500">
            Confirmá pedidos que llegan desde la carta QR de tus mesas y marcá manualmente si ya fueron cobrados.
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
          <button
            type="button"
            onClick={() => onFilterChange('active')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
              filter === 'active'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:bg-white'
            }`}
          >
            Activos ({activeQrOrdersCount})
          </button>
          <button
            type="button"
            onClick={() => onFilterChange('all')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
              filter === 'all'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:bg-white'
            }`}
          >
            Todos ({orders.length})
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          No hay pedidos QR en esta vista todavía.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((ord) => {
            const meta = ORDER_STATUS_META[ord.status] || ORDER_STATUS_META.Received;
            const busy = busyBasicOrderId === ord.id;
            const canPayToggle = ord.status !== 'Rejected' && ord.status !== 'Cancelled';
            return (
              <div
                key={ord.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                    <div>
                      <p className="font-mono text-sm font-extrabold text-slate-900">
                        {ord.tableCode === 'MOSTRADOR'
                          ? 'Mostrador'
                          : `Mesa ${ord.tableCode}`}{' '}
                        · #{ord.id}
                      </p>
                      <p className="text-[11px] font-semibold text-blue-800">
                        {ORDER_CHANNEL_LABELS[ord.orderChannel || 'dine_in']}
                        {ord.deliveryCustomerName ? ` · ${ord.deliveryCustomerName}` : ''}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {new Date(ord.createdAt).toLocaleString('es-AR')}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.bgClass} ${meta.textClass}`}
                      >
                        {meta.label}
                      </span>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                          ord.paymentStatus === 'paid'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-amber-200 bg-amber-50 text-amber-800'
                        }`}
                      >
                        {ord.paymentStatus === 'paid' ? 'Cobrado' : 'Pendiente cobro'}
                      </span>
                    </div>
                  </div>

                  <ul className="mt-2.5 space-y-1 text-xs text-slate-700">
                    {ord.itemsJson.map((it) => (
                      <li key={it.id} className="flex justify-between gap-2">
                        <span>
                          <strong className="font-mono">{it.quantity}×</strong>{' '}
                          {it.productName}
                          {it.variantName ? ` (${it.variantName})` : ''}
                        </span>
                        <span className="font-mono text-slate-600 tabular-nums">
                          {formatARS(it.lineTotalCents)}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {ord.deliveryAddress && (
                    <p className="mt-2 rounded-lg bg-slate-50 px-2.5 py-1 text-xs text-slate-700">
                      Envío: {ord.deliveryAddress}
                    </p>
                  )}
                  {ord.customerNotes && (
                    <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1 text-xs text-amber-900">
                      Nota: {ord.customerNotes}
                    </p>
                  )}
                </div>

                <div className="border-t border-slate-100 pt-2.5 space-y-2">
                  <div className="flex items-center justify-between text-xs font-extrabold text-slate-900">
                    <span>Total</span>
                    <span className="font-mono tabular-nums">{formatARS(ord.totalCents)}</span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {ord.status === 'Received' && (
                      <>
                        <button
                          type="button"
                          disabled={busy || isBlocked}
                          onClick={() => onUpdateStatus(ord.id, 'Accepted')}
                          className="flex-1 min-h-[34px] rounded-lg bg-blue-700 px-2.5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                        >
                          Aceptar
                        </button>
                        <button
                          type="button"
                          disabled={busy || isBlocked}
                          onClick={() => onUpdateStatus(ord.id, 'Rejected')}
                          className="min-h-[34px] rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                        >
                          Rechazar
                        </button>
                      </>
                    )}
                    {ord.status === 'Accepted' && (
                      <button
                        type="button"
                        disabled={busy || isBlocked}
                        onClick={() => onUpdateStatus(ord.id, 'InPreparation')}
                        className="flex-1 min-h-[34px] rounded-lg bg-indigo-700 px-2.5 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
                      >
                        En Preparación
                      </button>
                    )}
                    {ord.status === 'InPreparation' && (
                      <button
                        type="button"
                        disabled={busy || isBlocked}
                        onClick={() => onUpdateStatus(ord.id, 'Ready')}
                        className="flex-1 min-h-[34px] rounded-lg bg-emerald-700 px-2.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                      >
                        Listo
                      </button>
                    )}
                    {ord.status === 'Ready' && (
                      <button
                        type="button"
                        disabled={busy || isBlocked}
                        onClick={() => onUpdateStatus(ord.id, 'Delivered')}
                        className="flex-1 min-h-[34px] rounded-lg bg-slate-900 px-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        Entregado
                      </button>
                    )}
                    {canPayToggle && (
                      <button
                        type="button"
                        disabled={busy || isBlocked}
                        onClick={() =>
                          onMarkPaid(
                            ord.id,
                            ord.paymentStatus === 'paid' ? 'unpaid' : 'paid',
                          )
                        }
                        className={`min-h-[34px] rounded-lg border px-2.5 text-xs font-semibold disabled:opacity-50 ${
                          ord.paymentStatus === 'paid'
                            ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                            : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        }`}
                      >
                        {ord.paymentStatus === 'paid' ? 'Marcar Pendiente' : 'Marcar Cobrado'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
