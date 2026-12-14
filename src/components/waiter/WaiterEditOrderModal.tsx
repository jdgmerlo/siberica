import { Minus, Plus, Trash2, X } from 'lucide-react';
import type { FormEvent } from 'react';
import { formatARS, type Order, type Product } from '../../types.ts';
import type { DraftOrderLine } from './waiterTypes.ts';

interface WaiterEditOrderModalProps {
  editingOrder: Order | null;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
  editLines: DraftOrderLine[];
  onUpdateLineQty: (key: string, delta: number) => void;
  onRemoveLine: (key: string) => void;
  onAddProductLine: (product: Product) => void;
  products: Product[];
  editProductToAddId: number | '';
  onChangeEditProductToAddId: (val: number | '') => void;
  editCustomerNotes: string;
  onChangeEditCustomerNotes: (val: string) => void;
  editTotalCents: number;
  editSubmitting: boolean;
}

export function WaiterEditOrderModal({
  editingOrder,
  onClose,
  onSubmit,
  editLines,
  onUpdateLineQty,
  onRemoveLine,
  onAddProductLine,
  products,
  editProductToAddId,
  onChangeEditProductToAddId,
  editCustomerNotes,
  onChangeEditCustomerNotes,
  editTotalCents,
  editSubmitting,
}: WaiterEditOrderModalProps) {
  if (!editingOrder) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-lg rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="font-display text-base font-bold tracking-tight text-slate-900">
              Editar Ítems · Pedido #{editingOrder.id} ({editingOrder.tableCode})
            </h3>
            <p className="text-xs text-slate-500">
              Recalcula precios y actualiza la comanda en tiempo real.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-2">
          {editLines.map((ln) => (
            <div
              key={ln.key}
              className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-slate-900">{ln.productName}</p>
                {ln.variantName && <p className="text-[11px] text-slate-500">{ln.variantName}</p>}
                <p className="font-mono text-[11px] text-blue-800 tabular-nums">
                  {formatARS(ln.unitPriceCents * ln.quantity)}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onUpdateLineQty(ln.key, -1)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <span className="w-6 text-center font-mono text-xs font-bold tabular-nums">
                  {ln.quantity}
                </span>
                <button
                  type="button"
                  onClick={() => onUpdateLineQty(ln.key, 1)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200"
                >
                  <Plus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveLine(ln.key)}
                  className="ml-1 flex h-7 w-7 items-center justify-center rounded-lg text-red-600 hover:bg-red-50"
                  title="Quitar ítem"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="flex gap-2">
          <select
            value={editProductToAddId}
            onChange={(e) => onChangeEditProductToAddId(e.target.value ? Number(e.target.value) : '')}
            className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="">+ Agregar otro plato...</option>
            {products
              .filter((p) => p.isAvailable)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({formatARS(p.priceCents)})
                </option>
              ))}
          </select>
          <button
            type="button"
            disabled={!editProductToAddId}
            onClick={() => {
              const p = products.find((x) => x.id === Number(editProductToAddId));
              if (!p) return;
              onAddProductLine(p);
              onChangeEditProductToAddId('');
            }}
            className="rounded-xl border border-blue-700 bg-sky-50 px-3 py-2 text-xs font-bold text-blue-800 disabled:opacity-40"
          >
            Agregar
          </button>
        </div>

        <label className="block text-xs font-semibold text-slate-700">
          Observaciones del pedido
          <input
            type="text"
            value={editCustomerNotes}
            onChange={(e) => onChangeEditCustomerNotes(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
          />
        </label>

        <div className="flex items-center justify-between border-t border-slate-200 pt-3 text-sm font-extrabold">
          <span>Nuevo Total</span>
          <span className="font-mono tabular-nums">{formatARS(editTotalCents)}</span>
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={editLines.length === 0 || editSubmitting}
            className="rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {editSubmitting ? 'Guardando...' : 'Guardar Cambios'}
          </button>
        </div>
      </form>
    </div>
  );
}
