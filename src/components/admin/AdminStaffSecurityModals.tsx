import { X } from 'lucide-react';
import type { FormEvent } from 'react';
import {
  ROLE_LABELS,
  type StaffMembershipRow,
  type StaffPermissions,
} from '../../types.ts';

interface AdminStaffSecurityModalsProps {
  editingPinStaff: StaffMembershipRow | null;
  staffPinDraft: string;
  savingPinStaff: boolean;
  onSetStaffPinDraft: (val: string) => void;
  onClosePinModal: () => void;
  onSubmitPinModal: (e: FormEvent) => void;
  editingPermsStaff: StaffMembershipRow | null;
  staffPermsDraft: StaffPermissions | null;
  savingPermsStaff: boolean;
  onSetStaffPermsDraft: (
    updater: (prev: StaffPermissions | null) => StaffPermissions | null,
  ) => void;
  onClosePermsModal: () => void;
  onSubmitPermsModal: (e: FormEvent) => void;
}

export function AdminStaffSecurityModals({
  editingPinStaff,
  staffPinDraft,
  savingPinStaff,
  onSetStaffPinDraft,
  onClosePinModal,
  onSubmitPinModal,
  editingPermsStaff,
  staffPermsDraft,
  savingPermsStaff,
  onSetStaffPermsDraft,
  onClosePermsModal,
  onSubmitPermsModal,
}: AdminStaffSecurityModalsProps) {
  return (
    <>
      {editingPinStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={onSubmitPinModal}
            className="w-full max-w-sm rounded-2xl border border-slate-200/90 bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  PIN Rápido de Terminal
                </h3>
                <p className="text-xs text-slate-500">{editingPinStaff.email}</p>
              </div>
              <button
                type="button"
                onClick={onClosePinModal}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="block text-xs font-semibold text-slate-700">
              PIN numérico (4 a 6 dígitos — dejá vacío para quitar)
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                autoFocus
                value={staffPinDraft}
                onChange={(e) => onSetStaffPinDraft(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••"
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-center font-mono text-xl tracking-[0.4em]"
              />
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClosePinModal}
                className="flex-1 min-h-[40px] rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingPinStaff}
                className="flex-1 min-h-[40px] rounded-xl bg-blue-700 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {savingPinStaff ? 'Guardando...' : staffPinDraft.trim() ? 'Guardar PIN' : 'Quitar PIN'}
              </button>
            </div>
          </form>
        </div>
      )}

      {editingPermsStaff && staffPermsDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={onSubmitPermsModal}
            className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Permisos Antifraude
                </h3>
                <p className="text-xs text-slate-500">
                  {editingPermsStaff.email} ({ROLE_LABELS[editingPermsStaff.role]})
                </p>
              </div>
              <button
                type="button"
                onClick={onClosePermsModal}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              {(
                [
                  {
                    key: 'canCancelOrders',
                    label: 'Anular pedidos aceptados / en preparación sin PIN de Supervisor',
                  },
                  {
                    key: 'canEditAcceptedOrders',
                    label: 'Quitar o reducir platos de comandas ya aceptadas',
                  },
                  {
                    key: 'canIssueCreditNotes',
                    label: 'Emitir Notas de Crédito (anulación de facturas)',
                  },
                  {
                    key: 'canOpenCashDrawer',
                    label: 'Abrir cajón de dinero y operar movimientos de caja',
                  },
                  {
                    key: 'canApplyDiscounts',
                    label: 'Aplicar descuentos / cortesías sin autorización',
                  },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 font-semibold text-slate-800 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(staffPermsDraft[item.key])}
                    onChange={(e) =>
                      onSetStaffPermsDraft((prev) =>
                        prev ? { ...prev, [item.key]: e.target.checked } : prev,
                      )
                    }
                    className="mt-0.5 h-4 w-4 accent-blue-700"
                  />
                  <span>{item.label}</span>
                </label>
              ))}

              {staffPermsDraft.canApplyDiscounts && (
                <label className="block rounded-xl border border-slate-200 bg-white p-3 font-semibold text-slate-800">
                  Tope máximo de descuento sin PIN de Supervisor (%)
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={staffPermsDraft.maxDiscountPercent}
                    onChange={(e) =>
                      onSetStaffPermsDraft((prev) =>
                        prev
                          ? {
                              ...prev,
                              maxDiscountPercent: Math.max(
                                0,
                                Math.min(100, Number(e.target.value) || 0),
                              ),
                            }
                          : prev,
                      )
                    }
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm"
                  />
                </label>
              )}
            </div>

            <div className="flex gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={onClosePermsModal}
                className="flex-1 min-h-[40px] rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingPermsStaff}
                className="flex-1 min-h-[40px] rounded-xl bg-blue-700 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {savingPermsStaff ? 'Guardando...' : 'Guardar Permisos'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
