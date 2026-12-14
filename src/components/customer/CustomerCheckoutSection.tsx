import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Landmark,
  Smartphone,
} from 'lucide-react';
import {
  formatARS,
  type QrPaymentIntentRecord,
  type TableRequestType,
  type Tenant,
} from '../../types.ts';

interface CustomerCheckoutSectionProps {
  tenant: Tenant;
  activeTableOrdersTotalCents: number;
  isSessionFullyPaid: boolean;
  remainingUnpaidCents: number;
  allowQrSelfCheckout: boolean;
  hasMercadoPago: boolean;
  hasTransferAlias: boolean;
  mercadoPagoSafeUrl: string | null;
  splitTipPercent: number;
  qrCheckoutBusy: boolean;
  activePaymentIntent: QrPaymentIntentRecord | null;
  qrPayments: QrPaymentIntentRecord[];
  copiedPaymentKey: 'alias' | 'cbu' | 'mp' | null;
  allowTableRequests: boolean;
  billRequestedPending: boolean;
  requestBusy: TableRequestType | null;
  safeExternalUrl: (raw?: string | null) => string | null;
  onCreateQrCheckout: (mode: 'full') => void;
  onCopyPaymentField: (key: 'alias' | 'cbu' | 'mp', value: string) => void;
  onTableRequest: (type: TableRequestType, note?: string) => void;
}

export function CustomerCheckoutSection({
  tenant,
  activeTableOrdersTotalCents,
  isSessionFullyPaid,
  remainingUnpaidCents,
  allowQrSelfCheckout,
  hasMercadoPago,
  hasTransferAlias,
  mercadoPagoSafeUrl,
  splitTipPercent,
  qrCheckoutBusy,
  activePaymentIntent,
  qrPayments,
  copiedPaymentKey,
  allowTableRequests,
  billRequestedPending,
  requestBusy,
  safeExternalUrl,
  onCreateQrCheckout,
  onCopyPaymentField,
  onTableRequest,
}: CustomerCheckoutSectionProps) {
  return (
    <div
      id="qr-payment-methods-card"
      className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CreditCard className="h-4 w-4 text-slate-800" />
          <h3 className="text-xs font-extrabold text-slate-900">Medios de Pago en Mesa</h3>
        </div>
        {activeTableOrdersTotalCents > 0 && (
          <span className="font-mono text-xs font-bold text-blue-800 tabular-nums">
            {isSessionFullyPaid ? 'Cuenta Pagada ✓' : `Pendiente: ${formatARS(remainingUnpaidCents)}`}
          </span>
        )}
      </div>

      {isSessionFullyPaid && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
          <span>¡Tu mesa ya figura 100% paga! No necesitás esperar la cuenta.</span>
        </div>
      )}

      {allowQrSelfCheckout && hasMercadoPago && remainingUnpaidCents > 0 && (
        <div className="rounded-xl border border-sky-300 bg-white p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-900">
              Checkout Automático Mercado Pago
            </span>
            <span className="font-mono text-xs font-bold text-sky-800 tabular-nums">
              {formatARS(remainingUnpaidCents)}
            </span>
          </div>
          <p className="text-[11px] text-slate-600">
            Pagá sin esperar al mozo: apenas se acredita tu pago, la mesa se marca como paga al instante.
          </p>
          <button
            type="button"
            disabled={qrCheckoutBusy}
            onClick={() => onCreateQrCheckout('full')}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-3 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
          >
            <Smartphone className="h-4 w-4" />
            {qrCheckoutBusy
              ? 'Iniciando pago...'
              : `Pagar Total Online (${formatARS(remainingUnpaidCents + Math.round((remainingUnpaidCents * splitTipPercent) / 100))})`}
          </button>

          {activePaymentIntent && (
            <div className="rounded-xl border border-sky-200 bg-sky-50/80 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-sky-950">
                  Intención #{activePaymentIntent.id} ·{' '}
                  {activePaymentIntent.status === 'approved' ? 'Acreditado ✓' : 'Esperando pago'}
                </span>
                <span className="font-mono font-bold tabular-nums">
                  {formatARS(activePaymentIntent.totalCents)}
                </span>
              </div>
              {activePaymentIntent.provider === 'mercadopago_simulated' && (
                <p className="text-[11px] text-amber-800">
                  Modo demostración (el local aún no cargó su Access Token de Mercado Pago). El encargado puede confirmarlo al instante desde Caja/Mozos.
                </p>
              )}
              {activePaymentIntent.status !== 'approved' &&
                safeExternalUrl(activePaymentIntent.checkoutUrl) && (
                  <a
                    href={safeExternalUrl(activePaymentIntent.checkoutUrl)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    Ir a Pagar en Mercado Pago
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
            </div>
          )}
        </div>
      )}

      {qrPayments.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5">
          <p className="text-[11px] font-bold text-slate-700">Pagos digitales de esta mesa</p>
          {qrPayments.slice(0, 5).map((p) => (
            <div
              key={p.id}
              className="flex items-center justify-between gap-2 border-t border-slate-100 pt-1.5 text-[11px]"
            >
              <span className="text-slate-600">
                {p.mode === 'split_equal'
                  ? `Cuota 1/${p.splitPeopleCount}`
                  : p.mode === 'selected_items'
                    ? 'Por ítems'
                    : 'Cuenta completa'}{' '}
                · {p.status === 'approved' ? 'Acreditado' : 'Pendiente'}
              </span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  p.status === 'approved' ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {formatARS(p.totalCents)}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-3">
        <p className="text-xs font-bold text-slate-900">Efectivo o Tarjeta en Mesa</p>
        <p className="mt-0.5 text-[11px] text-slate-500">
          {allowTableRequests
            ? 'Pedí la cuenta y aboná directamente al mozo cuando se acerque.'
            : 'Aboná en caja o directamente al mozo al finalizar.'}
        </p>
      </div>

      {hasTransferAlias && (
        <div className="rounded-xl border border-sky-200 bg-white p-3 space-y-2">
          <div className="flex items-center gap-1.5">
            <Landmark className="h-3.5 w-3.5 text-blue-700" />
            <p className="text-xs font-bold text-slate-900">Transferencia Bancaria</p>
          </div>

          {tenant.transferAlias.trim() && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-sky-50/70 px-2.5 py-2">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-blue-800">
                  Alias del Restaurante
                </p>
                <p className="truncate font-mono text-xs font-extrabold text-slate-900">
                  {tenant.transferAlias}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onCopyPaymentField('alias', tenant.transferAlias)}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-sky-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-blue-800 hover:bg-sky-50"
              >
                {copiedPaymentKey === 'alias' ? (
                  <>
                    <Check className="h-3 w-3" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copiar
                  </>
                )}
              </button>
            </div>
          )}

          {tenant.transferCbu.trim() && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold text-slate-500">CBU / CVU</p>
                <p className="truncate font-mono text-[11px] font-semibold text-slate-800">
                  {tenant.transferCbu}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onCopyPaymentField('cbu', tenant.transferCbu)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                {copiedPaymentKey === 'cbu' ? 'Copiado' : 'Copiar'}
              </button>
            </div>
          )}

          {tenant.transferBankName.trim() && (
            <p className="text-[11px] text-slate-500">{tenant.transferBankName}</p>
          )}

          {allowTableRequests && (
            <button
              type="button"
              disabled={billRequestedPending || requestBusy === 'request_bill'}
              onClick={() =>
                onTableRequest(
                  'request_bill',
                  `Paga con Transferencia al alias ${tenant.transferAlias || tenant.transferCbu}`,
                )
              }
              className="min-h-[34px] w-full rounded-lg border border-blue-700 bg-sky-50 px-3 text-[11px] font-bold text-blue-900 hover:bg-sky-100 disabled:opacity-50"
            >
              Avisar al mozo que pago por Transferencia
            </button>
          )}
        </div>
      )}

      {hasMercadoPago && (
        <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Smartphone className="h-4 w-4 text-sky-700" />
              <p className="text-xs font-extrabold text-sky-950">Pagar con Mercado Pago</p>
            </div>
            <span className="rounded-md bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800">
              Habilitado
            </span>
          </div>

          {tenant.mercadoPagoAccount.trim() && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-sky-200 bg-white px-2.5 py-2">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-sky-700">
                  Cuenta / Alias Mercado Pago
                </p>
                <p className="truncate font-mono text-xs font-extrabold text-slate-900">
                  {tenant.mercadoPagoAccount}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onCopyPaymentField('mp', tenant.mercadoPagoAccount)}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-sky-900 hover:bg-sky-100"
              >
                {copiedPaymentKey === 'mp' ? (
                  <>
                    <Check className="h-3 w-3" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copiar
                  </>
                )}
              </button>
            </div>
          )}

          <div className="flex flex-col gap-2 sm:flex-row">
            {mercadoPagoSafeUrl && (
              <a
                href={mercadoPagoSafeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3 py-2 text-xs font-bold text-white hover:bg-sky-700"
              >
                <span>Pagar con Mercado Pago</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}

            {allowTableRequests && (
              <button
                type="button"
                disabled={billRequestedPending || requestBusy === 'request_bill'}
                onClick={() => onTableRequest('request_bill', 'Paga con Mercado Pago')}
                className="inline-flex min-h-[38px] flex-1 items-center justify-center rounded-xl border border-sky-700 bg-white px-3 py-2 text-xs font-bold text-sky-900 hover:bg-sky-50 disabled:opacity-50"
              >
                {billRequestedPending ? 'Mozo notificado' : 'Confirmar pago Mercado Pago'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
