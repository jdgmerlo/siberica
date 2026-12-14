import { Minus, Plus, Users } from 'lucide-react';
import { formatARS, type TableRequestType } from '../../types.ts';

export interface SplitAggregatedItem {
  key: string;
  name: string;
  unitPriceCents: number;
  maxQty: number;
  itemKeys: string[];
}

interface CustomerSplitBillSectionProps {
  splitMode: 'equal' | 'items';
  onChangeSplitMode: (mode: 'equal' | 'items') => void;
  splitBaseCents: number;
  activeTableOrdersTotalCents: number;
  cartTotalCents: number;
  includeCartInSplit: boolean;
  onChangeIncludeCartInSplit: (checked: boolean) => void;
  splitPeopleCount: number;
  onChangeSplitPeopleCount: (count: number) => void;
  splitTipPercent: number;
  onChangeSplitTipPercent: (pct: number) => void;
  splitPerPersonCents: number;
  splitTotalCents: number;
  splitTipCents: number;
  allowQrSelfCheckout: boolean;
  hasMercadoPago: boolean;
  remainingUnpaidCents: number;
  qrCheckoutBusy: boolean;
  onCreateQrCheckout: (mode: 'split_equal' | 'selected_items') => void;
  allowTableRequests: boolean;
  billRequestedPending: boolean;
  requestBusy: TableRequestType | null;
  onTableRequest: (type: TableRequestType, note?: string) => void;
  aggregatedSplitItems: SplitAggregatedItem[];
  selectedSplitQtyMap: Record<string, number>;
  onChangeSelectedSplitQty: (key: string, nextQty: number) => void;
  itemizedSubtotalCents: number;
  itemizedTipCents: number;
  itemizedTotalCents: number;
}

export function CustomerSplitBillSection({
  splitMode,
  onChangeSplitMode,
  splitBaseCents,
  activeTableOrdersTotalCents,
  cartTotalCents,
  includeCartInSplit,
  onChangeIncludeCartInSplit,
  splitPeopleCount,
  onChangeSplitPeopleCount,
  splitTipPercent,
  onChangeSplitTipPercent,
  splitPerPersonCents,
  splitTotalCents,
  splitTipCents,
  allowQrSelfCheckout,
  hasMercadoPago,
  remainingUnpaidCents,
  qrCheckoutBusy,
  onCreateQrCheckout,
  allowTableRequests,
  billRequestedPending,
  requestBusy,
  onTableRequest,
  aggregatedSplitItems,
  selectedSplitQtyMap,
  onChangeSelectedSplitQty,
  itemizedSubtotalCents,
  itemizedTipCents,
  itemizedTotalCents,
}: CustomerSplitBillSectionProps) {
  return (
    <div
      id="qr-split-bill-card"
      className="mt-4 rounded-xl border border-sky-200 bg-sky-50/50 p-3.5 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-blue-700" />
          <h3 className="text-xs font-extrabold text-slate-900">Dividir la cuenta</h3>
        </div>
        <span className="font-mono text-xs font-bold text-slate-700 tabular-nums">
          Consumo: {formatARS(splitBaseCents)}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-xl border border-sky-200 bg-white p-1">
        <button
          type="button"
          onClick={() => onChangeSplitMode('equal')}
          className={`rounded-lg py-1.5 text-[11px] font-bold transition-colors ${
            splitMode === 'equal' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          Partes iguales
        </button>
        <button
          type="button"
          onClick={() => onChangeSplitMode('items')}
          className={`rounded-lg py-1.5 text-[11px] font-bold transition-colors ${
            splitMode === 'items' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          Por ítem consumido
        </button>
      </div>

      {splitMode === 'equal' ? (
        <>
          {activeTableOrdersTotalCents > 0 && cartTotalCents > 0 && (
            <label className="flex items-center gap-2 text-[11px] font-medium text-slate-700">
              <input
                type="checkbox"
                checked={includeCartInSplit}
                onChange={(e) => onChangeIncludeCartInSplit(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              Incluir carrito actual ({formatARS(cartTotalCents)})
            </label>
          )}

          <div>
            <p className="text-[11px] font-semibold text-slate-600">
              ¿Entre cuántas personas dividen?
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {[2, 3, 4, 5, 6].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onChangeSplitPeopleCount(n)}
                  className={`min-h-[32px] min-w-[36px] rounded-lg border px-2.5 font-mono text-xs font-bold transition-colors ${
                    splitPeopleCount === n
                      ? 'border-blue-700 bg-blue-700 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {n}
                </button>
              ))}
              <div className="ml-auto flex items-center gap-1 rounded-lg border border-slate-300 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => onChangeSplitPeopleCount(Math.max(1, splitPeopleCount - 1))}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100"
                  aria-label="Restar persona"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={splitPeopleCount}
                  onChange={(e) =>
                    onChangeSplitPeopleCount(
                      Math.max(1, Math.min(30, Math.round(Number(e.target.value) || 1))),
                    )
                  }
                  className="w-10 text-center font-mono text-xs font-bold text-slate-900 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => onChangeSplitPeopleCount(Math.min(30, splitPeopleCount + 1))}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100"
                  aria-label="Sumar persona"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          <div>
            <p className="text-[11px] font-semibold text-slate-600">Propina opcional</p>
            <div className="mt-1.5 flex gap-1.5">
              {[0, 10, 15].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => onChangeSplitTipPercent(pct)}
                  className={`flex-1 rounded-lg border py-1.5 font-mono text-[11px] font-bold transition-colors ${
                    splitTipPercent === pct
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {pct === 0 ? 'Sin propina' : `+${pct}%`}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-sky-200 bg-white px-3.5 py-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                Cada uno paga ({splitPeopleCount}{' '}
                {splitPeopleCount === 1 ? 'persona' : 'personas'})
              </span>
              <span className="font-mono text-lg font-extrabold text-blue-800 tabular-nums">
                {formatARS(splitPerPersonCents)}
              </span>
            </div>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
              Total {formatARS(splitTotalCents)}
              {splitTipPercent > 0 ? ` (incluye propina ${formatARS(splitTipCents)})` : ''} ÷{' '}
              {splitPeopleCount}
            </p>
          </div>

          {allowQrSelfCheckout && hasMercadoPago && remainingUnpaidCents > 0 && (
            <button
              type="button"
              disabled={qrCheckoutBusy}
              onClick={() => onCreateQrCheckout('split_equal')}
              className="min-h-[42px] w-full rounded-xl bg-sky-600 px-3 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              {qrCheckoutBusy
                ? 'Generando link Mercado Pago...'
                : `Pagar mi 1/${splitPeopleCount} online (${formatARS(splitPerPersonCents)})`}
            </button>
          )}

          {allowTableRequests && activeTableOrdersTotalCents > 0 && (
            <button
              type="button"
              disabled={billRequestedPending || requestBusy === 'request_bill'}
              onClick={() =>
                onTableRequest(
                  'request_bill',
                  `Dividir cuenta en ${splitPeopleCount} (${formatARS(splitPerPersonCents)} c/u${splitTipPercent > 0 ? `, propina ${splitTipPercent}%` : ''})`,
                )
              }
              className="min-h-[38px] w-full rounded-xl bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {billRequestedPending
                ? 'Cuenta ya solicitada al mozo'
                : `Pedir cuenta dividida en ${splitPeopleCount}`}
            </button>
          )}
        </>
      ) : (
        <>
          {aggregatedSplitItems.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 bg-white py-4 text-center text-[11px] text-slate-500">
              Cuando envíes un pedido, podrás elegir tus platos consumidos aquí.
            </p>
          ) : (
            <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {aggregatedSplitItems.map((row) => {
                const picked = Math.min(row.maxQty, selectedSplitQtyMap[row.key] || 0);
                return (
                  <div
                    key={row.key}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-slate-900">{row.name}</p>
                      <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {formatARS(row.unitPriceCents)} c/u · Máx {row.maxQty}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          onChangeSelectedSplitQty(row.key, Math.max(0, (selectedSplitQtyMap[row.key] || 0) - 1))
                        }
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-700"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-6 text-center font-mono text-xs font-bold tabular-nums">
                        {picked}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeSelectedSplitQty(
                            row.key,
                            Math.min(row.maxQty, (selectedSplitQtyMap[row.key] || 0) + 1),
                          )
                        }
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-700"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div>
            <p className="text-[11px] font-semibold text-slate-600">Propina opcional</p>
            <div className="mt-1.5 flex gap-1.5">
              {[0, 10, 15].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => onChangeSplitTipPercent(pct)}
                  className={`flex-1 rounded-lg border py-1.5 font-mono text-[11px] font-bold transition-colors ${
                    splitTipPercent === pct
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {pct === 0 ? 'Sin propina' : `+${pct}%`}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-sky-200 bg-white px-3.5 py-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">Tu parte seleccionada</span>
              <span className="font-mono text-lg font-extrabold text-blue-800 tabular-nums">
                {formatARS(itemizedTotalCents)}
              </span>
            </div>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
              Subtotal {formatARS(itemizedSubtotalCents)}
              {splitTipPercent > 0 ? ` + propina ${formatARS(itemizedTipCents)}` : ''}
            </p>
          </div>

          {allowQrSelfCheckout &&
            hasMercadoPago &&
            remainingUnpaidCents > 0 &&
            itemizedTotalCents > 0 && (
              <button
                type="button"
                disabled={qrCheckoutBusy}
                onClick={() => onCreateQrCheckout('selected_items')}
                className="min-h-[42px] w-full rounded-xl bg-sky-600 px-3 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {qrCheckoutBusy
                  ? 'Generando link Mercado Pago...'
                  : `Pagar mis ítems online (${formatARS(itemizedTotalCents)})`}
              </button>
            )}

          {allowTableRequests && itemizedTotalCents > 0 && (
            <button
              type="button"
              disabled={billRequestedPending || requestBusy === 'request_bill'}
              onClick={() => {
                const summary = aggregatedSplitItems
                  .filter((r) => (selectedSplitQtyMap[r.key] || 0) > 0)
                  .map((r) => `${selectedSplitQtyMap[r.key]}x ${r.name}`)
                  .join(', ');
                onTableRequest(
                  'request_bill',
                  `Pago por ítems (${summary}): ${formatARS(itemizedTotalCents)}`,
                );
              }}
              className="min-h-[38px] w-full rounded-xl bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {billRequestedPending
                ? 'Cuenta ya solicitada al mozo'
                : `Pedir mi parte (${formatARS(itemizedTotalCents)})`}
            </button>
          )}
        </>
      )}
    </div>
  );
}
