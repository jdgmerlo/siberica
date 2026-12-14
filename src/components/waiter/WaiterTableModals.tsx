import { X } from 'lucide-react';
import type { FormEvent } from 'react';
import type { RestaurantTable } from '../../types.ts';
import { TABLE_STATUS_BADGE } from './waiterTypes.ts';

interface WaiterTableModalsProps {
  salonTables: RestaurantTable[];
  moveSourceTable: RestaurantTable | null;
  moveTargetTableId: number | '';
  movingTable: boolean;
  onCloseMoveModal: () => void;
  onChangeMoveTargetTableId: (val: number | '') => void;
  onSubmitMoveTable: (e: FormEvent) => void;
  mergePrimaryTable: RestaurantTable | null;
  mergeSecondaryIds: number[];
  mergingTables: boolean;
  onCloseMergeModal: () => void;
  onToggleMergeSecondaryId: (tableId: number) => void;
  onSubmitMergeTables: (e: FormEvent) => void;
}

export function WaiterTableModals({
  salonTables,
  moveSourceTable,
  moveTargetTableId,
  movingTable,
  onCloseMoveModal,
  onChangeMoveTargetTableId,
  onSubmitMoveTable,
  mergePrimaryTable,
  mergeSecondaryIds,
  mergingTables,
  onCloseMergeModal,
  onToggleMergeSecondaryId,
  onSubmitMergeTables,
}: WaiterTableModalsProps) {
  return (
    <>
      {/* MOVE TABLE MODAL */}
      {moveSourceTable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={onSubmitMoveTable}
            className="w-full max-w-sm rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold tracking-tight text-slate-900">
                Mover Mesa {moveSourceTable.code}
              </h3>
              <button
                type="button"
                onClick={onCloseMoveModal}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Trasladá los pedidos y la sesión QR activa de Mesa {moveSourceTable.code} a otra mesa.
            </p>
            <label className="block text-xs font-semibold text-slate-700">
              Mesa de destino
              <select
                required
                value={moveTargetTableId}
                onChange={(e) =>
                  onChangeMoveTargetTableId(e.target.value ? Number(e.target.value) : '')
                }
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
              >
                <option value="">Seleccionar mesa destino...</option>
                {salonTables
                  .filter(
                    (t) =>
                      t.id !== moveSourceTable.id &&
                      !t.mergedIntoTableId &&
                      t.status !== 'reserved',
                  )
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      Mesa {t.code} ({TABLE_STATUS_BADGE[t.status].label})
                    </option>
                  ))}
              </select>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onCloseMoveModal}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={!moveTargetTableId || movingTable}
                className="rounded-xl bg-blue-700 px-4 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {movingTable ? 'Moviendo...' : 'Confirmar Traslado'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MERGE TABLES MODAL */}
      {mergePrimaryTable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={onSubmitMergeTables}
            className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold tracking-tight text-slate-900">
                Unir mesas a {mergePrimaryTable.code}
              </h3>
              <button
                type="button"
                onClick={onCloseMergeModal}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Seleccioná las mesas anexas que pasarán a operar junto a{' '}
              <strong>Mesa {mergePrimaryTable.code}</strong>:
            </p>
            <div className="grid max-h-60 grid-cols-2 gap-2 overflow-y-auto">
              {salonTables
                .filter(
                  (t) =>
                    t.id !== mergePrimaryTable.id &&
                    !t.mergedIntoTableId &&
                    t.status !== 'reserved',
                )
                .map((t) => {
                  const selected = mergeSecondaryIds.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onToggleMergeSecondaryId(t.id)}
                      className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold ${
                        selected
                          ? 'border-indigo-700 bg-indigo-50 text-indigo-900'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Mesa {t.code} · {t.seats} lug.
                    </button>
                  );
                })}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onCloseMergeModal}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={mergeSecondaryIds.length === 0 || mergingTables}
                className="rounded-xl bg-indigo-700 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-50"
              >
                {mergingTables ? 'Uniendo...' : `Unir (${mergeSecondaryIds.length})`}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
