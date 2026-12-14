import { AlertTriangle, RotateCcw, Save, Trash2, X } from 'lucide-react';
import type { FormEvent } from 'react';
import type { SaasPlanRecord, TenantPlan, TenantStatus, TenantWithStats } from '../../types.ts';

export interface OwnerTenantModalsProps {
  plans: SaasPlanRecord[];
  // Edit modal
  editingTenant: TenantWithStats | null;
  onCloseEdit: () => void;
  onSubmitEdit: (e: FormEvent) => Promise<void>;
  savingEditTenant: boolean;
  editName: string;
  setEditName: (v: string) => void;
  editCity: string;
  setEditCity: (v: string) => void;
  editSlug: string;
  setEditSlug: (v: string) => void;
  editBillingEmail: string;
  setEditBillingEmail: (v: string) => void;
  editCurrency: string;
  setEditCurrency: (v: string) => void;
  editPlan: TenantPlan;
  setEditPlan: (v: TenantPlan) => void;
  editStatus: TenantStatus;
  setEditStatus: (v: TenantStatus) => void;
  editBranchName: string;
  setEditBranchName: (v: string) => void;
  editBranchAddress: string;
  setEditBranchAddress: (v: string) => void;
  editBranchPhone: string;
  setEditBranchPhone: (v: string) => void;
  // Reset / clean modal
  resettingTenant: TenantWithStats | null;
  onCloseReset: () => void;
  onSubmitReset: (e: FormEvent) => Promise<void>;
  resetConfirmChecked: boolean;
  setResetConfirmChecked: (v: boolean) => void;
  resetConfirmText: string;
  setResetConfirmText: (v: string) => void;
  runningTenantReset: boolean;
  // Delete modal
  deletingTenant: TenantWithStats | null;
  onCloseDelete: () => void;
  onSubmitDelete: (e: FormEvent) => Promise<void>;
  deleteConfirmText: string;
  setDeleteConfirmText: (v: string) => void;
  runningTenantDelete: boolean;
}

export function OwnerTenantModals({
  plans,
  editingTenant,
  onCloseEdit,
  onSubmitEdit,
  savingEditTenant,
  editName,
  setEditName,
  editCity,
  setEditCity,
  editSlug,
  setEditSlug,
  editBillingEmail,
  setEditBillingEmail,
  editCurrency,
  setEditCurrency,
  editPlan,
  setEditPlan,
  editStatus,
  setEditStatus,
  editBranchName,
  setEditBranchName,
  editBranchAddress,
  setEditBranchAddress,
  editBranchPhone,
  setEditBranchPhone,
  resettingTenant,
  onCloseReset,
  onSubmitReset,
  resetConfirmChecked,
  setResetConfirmChecked,
  resetConfirmText,
  setResetConfirmText,
  runningTenantReset,
  deletingTenant,
  onCloseDelete,
  onSubmitDelete,
  deleteConfirmText,
  setDeleteConfirmText,
  runningTenantDelete,
}: OwnerTenantModalsProps) {
  const planOptions =
    plans.length > 0
      ? plans
      : [
          { code: 'Starter', name: 'Starter Free' },
          { code: 'Pro', name: 'Pro' },
          { code: 'Enterprise', name: 'Enterprise' },
        ];

  return (
    <>
      {/* MODAL: EDITAR DATOS BÁSICOS DEL RESTAURANTE */}
      {editingTenant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={(e) => void onSubmitEdit(e)}
            className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                  Tenant #{editingTenant.id}
                </p>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Editar Datos del Restaurante
                </h3>
              </div>
              <button
                type="button"
                onClick={onCloseEdit}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Cerrar modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-700">
                Nombre comercial
                <input
                  type="text"
                  required
                  minLength={2}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                Ciudad
                <input
                  type="text"
                  required
                  minLength={2}
                  value={editCity}
                  onChange={(e) => setEditCity(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                Slug público (/pedir/slug)
                <input
                  type="text"
                  required
                  value={editSlug}
                  onChange={(e) => setEditSlug(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                Correo de facturación
                <input
                  type="email"
                  value={editBillingEmail}
                  onChange={(e) => setEditBillingEmail(e.target.value)}
                  placeholder="admin@restaurante.com"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700">
                Moneda
                <select
                  value={editCurrency}
                  onChange={(e) => setEditCurrency(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                >
                  <option value="ARS">ARS (Peso Argentino)</option>
                  <option value="USD">USD (Dólar)</option>
                  <option value="EUR">EUR (Euro)</option>
                  <option value="UYU">UYU (Peso Uruguayo)</option>
                  <option value="CLP">CLP (Peso Chileno)</option>
                  <option value="MXN">MXN (Peso Mexicano)</option>
                  <option value="BRL">BRL (Real)</option>
                  <option value="COP">COP (Peso Colombiano)</option>
                </select>
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Plan
                  <select
                    value={editPlan}
                    onChange={(e) => setEditPlan(e.target.value as TenantPlan)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-2.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                  >
                    {planOptions.map((p) => (
                      <option key={p.code} value={p.code}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  Estado
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as TenantStatus)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-2.5 py-2 text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                  >
                    <option value="active">Activo</option>
                    <option value="suspended">Suspendido</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-3 space-y-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Sucursal Principal
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block text-xs font-semibold text-slate-700">
                  Nombre sucursal
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={editBranchName}
                    onChange={(e) => setEditBranchName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  Dirección
                  <input
                    type="text"
                    value={editBranchAddress}
                    onChange={(e) => setEditBranchAddress(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  Teléfono
                  <input
                    type="text"
                    value={editBranchPhone}
                    onChange={(e) => setEditBranchPhone(e.target.value)}
                    placeholder="+54 9 ..."
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                  />
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={onCloseEdit}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingEditTenant}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {savingEditTenant ? 'Guardando...' : 'Guardar Cambios'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: LIMPIAR / REESTABLECER BASE DEL TENANT */}
      {resettingTenant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={(e) => void onSubmitReset(e)}
            className="w-full max-w-xl rounded-2xl border border-amber-200 bg-white p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                  <RotateCcw className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                    Reestablecer a Cero
                  </p>
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    Limpiar base de “{resettingTenant.name}”
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseReset}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Cerrar modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs leading-relaxed text-slate-600">
              Esta acción deja al restaurante exactamente como recién creado para empezar desde cero,
              conservando únicamente sus datos básicos y el acceso principal del administrador.
            </p>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
              <div className="rounded-xl border border-red-200 bg-red-50/50 p-3 space-y-1.5">
                <p className="font-bold text-red-900">Se elimina y vuelve a cero:</p>
                <ul className="space-y-1 text-red-800 list-disc pl-4">
                  <li>Carta completa: categorías, platos y combos</li>
                  <li>Personal: mozos, cocina y usuarios secundarios</li>
                  <li>Salones extra, mesas QR y reservas</li>
                  <li>Pedidos, cajas, movimientos y comprobantes AFIP/ARCA</li>
                  <li>Stock por unidad, promociones y cupones</li>
                  <li>Config. Mercado Pago, impresoras e IA dedicada</li>
                </ul>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 space-y-1.5">
                <p className="font-bold text-emerald-900">Permanece intacto:</p>
                <ul className="space-y-1 text-emerald-800 list-disc pl-4">
                  <li>ID (#{resettingTenant.id}), nombre, ciudad y slug público</li>
                  <li>Plan ({resettingTenant.plan}), moneda y estado de suscripción</li>
                  <li>Sucursal base ({resettingTenant.primaryBranchName || 'Casa Central'})</li>
                  <li>Salón Principal vacío listo para cargar mesas</li>
                  <li>
                    Usuario administrador principal (
                    <span className="font-mono">{resettingTenant.adminEmail || 'sin email'}</span>)
                  </li>
                </ul>
              </div>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-700 select-none">
              <input
                type="checkbox"
                checked={resetConfirmChecked}
                onChange={(e) => setResetConfirmChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-amber-700"
              />
              <span>
                Confirmo que quiero borrar todos los datos operativos de{' '}
                <strong>{resettingTenant.name}</strong> y reestablecer sus parámetros a cero.
              </span>
            </label>

            <label className="block text-xs font-semibold text-slate-700">
              Escribí <span className="font-mono font-bold text-amber-900">LIMPIAR</span> para
              habilitar el botón
              <input
                type="text"
                value={resetConfirmText}
                onChange={(e) => setResetConfirmText(e.target.value)}
                placeholder="LIMPIAR"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm uppercase focus:border-amber-600 focus:outline-none"
              />
            </label>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={onCloseReset}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={
                  runningTenantReset ||
                  !resetConfirmChecked ||
                  resetConfirmText.trim().toUpperCase() !== 'LIMPIAR'
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-600 px-5 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {runningTenantReset ? 'Limpiando base...' : 'Limpiar y Reestablecer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: ELIMINAR TENANT PERMANENTEMENTE */}
      {deletingTenant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={(e) => void onSubmitDelete(e)}
            className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-red-700">
                    Eliminación Irreversible
                  </p>
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    Eliminar “{deletingTenant.name}”
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseDelete}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Cerrar modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs leading-relaxed text-slate-600">
              Se eliminará el restaurante completo (#{deletingTenant.id}), su suscripción, sucursales,
              menús, pedidos, facturas, usuarios sin otros locales y todos sus registros. Si solo
              querés vaciar los datos para volver a empezar, usá <strong>Limpiar</strong>.
            </p>

            <label className="block text-xs font-semibold text-slate-700">
              Escribí <span className="font-mono font-bold text-red-700">{deletingTenant.name}</span>{' '}
              (o <span className="font-mono font-bold">ELIMINAR</span>) para confirmar
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder={deletingTenant.name}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-red-600 focus:outline-none"
              />
            </label>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={onCloseDelete}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={
                  runningTenantDelete ||
                  (deleteConfirmText.trim().toLowerCase() !== deletingTenant.name.trim().toLowerCase() &&
                    deleteConfirmText.trim().toUpperCase() !== 'ELIMINAR')
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-red-600 px-5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {runningTenantDelete ? 'Eliminando...' : 'Eliminar Permanentemente'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
