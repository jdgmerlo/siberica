import { KeyRound, ShieldCheck, Trash2 } from 'lucide-react';
import type { FormEvent } from 'react';
import {
  ROLE_LABELS,
  resolveStaffPermissions,
  type PlanFeatures,
  type PlanLimits,
  type StaffMembershipRow,
  type StaffPermissions,
  type StaffRole,
  type TenantUsageStats,
} from '../../types.ts';

interface AdminStaffTabProps {
  authUserEmail: string;
  staff: StaffMembershipRow[];
  features: PlanFeatures | null;
  limits: PlanLimits | null;
  usage: TenantUsageStats | null;
  planName: string;
  isStaffAtLimit: boolean;
  isBlocked: boolean;
  staffDisplayName: string;
  staffEmail: string;
  staffPassword: string;
  staffRole: StaffRole;
  staffPin: string;
  generatedResetInfo: { email: string; code: string; expiresAt: string } | null;
  confirmDeleteStaffId: number | null;
  onSetStaffDisplayName: (val: string) => void;
  onSetStaffEmail: (val: string) => void;
  onSetStaffPassword: (val: string) => void;
  onSetStaffRole: (role: StaffRole) => void;
  onSetStaffPin: (val: string) => void;
  onSaveStaffCredentials: (e: FormEvent) => void;
  onUpgradeToPro: () => void;
  onGoToSubscription: () => void;
  onCopyResetCode: (code: string) => void;
  onDismissResetInfo: () => void;
  onOpenPinModal: (member: StaffMembershipRow) => void;
  onOpenPermsModal: (member: StaffMembershipRow, resolved: StaffPermissions) => void;
  onGenerateResetCode: (membershipId: number) => void;
  onToggleStaffStatus: (member: StaffMembershipRow) => void;
  onSetConfirmDeleteStaffId: (id: number | null) => void;
  onDeleteStaff: (membershipId: number) => void;
}

export function AdminStaffTab({
  authUserEmail,
  staff,
  features,
  limits,
  usage,
  planName,
  isStaffAtLimit,
  isBlocked,
  staffDisplayName,
  staffEmail,
  staffPassword,
  staffRole,
  staffPin,
  generatedResetInfo,
  confirmDeleteStaffId,
  onSetStaffDisplayName,
  onSetStaffEmail,
  onSetStaffPassword,
  onSetStaffRole,
  onSetStaffPin,
  onSaveStaffCredentials,
  onUpgradeToPro,
  onGoToSubscription,
  onCopyResetCode,
  onDismissResetInfo,
  onOpenPinModal,
  onOpenPermsModal,
  onGenerateResetCode,
  onToggleStaffStatus,
  onSetConfirmDeleteStaffId,
  onDeleteStaff,
}: AdminStaffTabProps) {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <form
        onSubmit={onSaveStaffCredentials}
        className="lg:col-span-5 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3 h-fit"
      >
        <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
          Crear / Actualizar Acceso de Personal
        </h2>
        <p className="text-xs text-slate-500">
          Guardá correo, contraseña y rol para que mozos, cocina o administración ingresen a su
          panel correspondiente.
        </p>

        <label className="block text-xs font-semibold text-slate-700">
          Nombre
          <input
            type="text"
            value={staffDisplayName}
            onChange={(e) => onSetStaffDisplayName(e.target.value)}
            placeholder="Ej: Lucas Salón"
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </label>

        <label className="block text-xs font-semibold text-slate-700">
          Correo electrónico
          <input
            type="email"
            required
            value={staffEmail}
            onChange={(e) => onSetStaffEmail(e.target.value)}
            placeholder="mozo@restaurante.com"
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </label>

        <label className="block text-xs font-semibold text-slate-700">
          Contraseña (mínimo 6 caracteres)
          <input
            type="password"
            required
            minLength={6}
            value={staffPassword}
            onChange={(e) => onSetStaffPassword(e.target.value)}
            placeholder="••••••••"
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs font-semibold text-slate-700">
            Rol operativo
            <select
              value={staffRole}
              onChange={(e) => onSetStaffRole(e.target.value as StaffRole)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="waiter" disabled={Boolean(features && !features.waiterApp)}>
                Mozo / Salón {features && !features.waiterApp ? '(Requiere Plan Pro)' : ''}
              </option>
              <option value="kitchen" disabled={Boolean(features && !features.kitchenKds)}>
                Cocina y Barra {features && !features.kitchenKds ? '(Requiere Plan Pro)' : ''}
              </option>
              <option value="restaurant_admin">Admin Restaurante</option>
            </select>
          </label>

          {features?.staffPinAntifraud && (
            <label className="block text-xs font-semibold text-slate-700">
              PIN rápido (4–6 dígitos, opcional)
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={staffPin}
                onChange={(e) => onSetStaffPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Ej: 1234"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm tracking-widest"
              />
            </label>
          )}
        </div>

        {features && (!features.waiterApp || !features.kitchenKds) && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700 flex items-center justify-between gap-2">
            <span>
              Tu plan actual ({planName}) permite cuentas de <strong>Administración</strong>. Los
              roles de <strong>Mozo</strong> y <strong>Cocina / Barra</strong> se habilitan desde
              Plan Pro.
            </span>
            <button
              type="button"
              onClick={onUpgradeToPro}
              className="shrink-0 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-white"
            >
              Ver Pro
            </button>
          </div>
        )}

        {features && !features.staffPinAntifraud && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900 flex items-center justify-between gap-2">
            <span>
              <strong>PIN rápido y Permisos Antifraude</strong> disponibles desde Plan Pro.
            </span>
            <button
              type="button"
              onClick={onUpgradeToPro}
              className="shrink-0 rounded-lg bg-amber-700 px-2.5 py-1 text-[11px] font-bold text-white"
            >
              Mejorar
            </button>
          </div>
        )}

        {isStaffAtLimit && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
            Cupo de usuarios activos alcanzado ({usage?.staffUsersCount}/{limits?.maxStaffUsers}).
            Podés actualizar la clave de un integrante existente o{' '}
            <button type="button" onClick={onGoToSubscription} className="font-bold underline">
              ampliar tu plan
            </button>
            .
          </p>
        )}

        <button
          type="submit"
          disabled={isBlocked}
          className="min-h-[42px] w-full rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
        >
          Guardar Credenciales
        </button>
      </form>

      <div className="lg:col-span-7 space-y-3">
        <h2 className="text-sm font-extrabold text-slate-900">
          Equipo Registrado ({staff.length}
          {limits
            ? ` · Cupo activos: ${usage?.staffUsersCount ?? staff.filter((s) => s.isActive).length}/${limits.maxStaffUsers}`
            : ''}
          )
        </h2>

        {generatedResetInfo && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-300 bg-sky-50 p-4 text-xs">
            <div>
              <p className="font-bold text-blue-950">
                Código de recuperación generado para {generatedResetInfo.email}
              </p>
              <p className="mt-0.5 text-blue-800">
                Vence: {new Date(generatedResetInfo.expiresAt).toLocaleTimeString('es-AR')} (uso
                único, 15 min)
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-lg border border-sky-300 bg-white px-3 py-1.5 font-mono text-base font-extrabold tracking-widest text-slate-900">
                {generatedResetInfo.code}
              </span>
              <button
                type="button"
                onClick={() => onCopyResetCode(generatedResetInfo.code)}
                className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
              >
                Copiar
              </button>
              <button
                type="button"
                onClick={onDismissResetInfo}
                className="rounded-lg border border-sky-300 bg-white px-2.5 py-1.5 text-xs text-slate-600"
              >
                Cerrar
              </button>
            </div>
          </div>
        )}

        {staff.map((m) => {
          const isSelf = m.email.toLowerCase() === authUserEmail.toLowerCase();
          const perms = resolveStaffPermissions(m.role, m.permissionsJson);
          return (
            <div
              key={m.id}
              className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${
                m.isActive
                  ? 'border-slate-200 bg-white'
                  : 'border-slate-200 bg-slate-100/70 opacity-75'
              }`}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-mono text-sm font-semibold text-slate-900">{m.email}</p>
                  {isSelf && (
                    <span className="rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                      Vos
                    </span>
                  )}
                  {features?.staffPinAntifraud && (
                    <span
                      className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                        m.hasPin
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 bg-slate-50 text-slate-500'
                      }`}
                    >
                      {m.hasPin ? 'PIN activo' : 'Sin PIN'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {ROLE_LABELS[m.role] || m.role} ·{' '}
                  <span
                    className={
                      m.isActive ? 'font-semibold text-emerald-700' : 'font-semibold text-red-700'
                    }
                  >
                    {m.isActive ? 'Activo' : 'Desactivado'}
                  </span>
                </p>
                {features?.staffPinAntifraud && (
                  <p className="text-[11px] text-slate-500">
                    {perms.canCancelOrders ? 'Puede anular' : 'Sin anulación'} ·{' '}
                    {perms.canEditAcceptedOrders ? 'Edita aceptados' : 'Requiere PIN editar'} ·{' '}
                    {perms.canApplyDiscounts
                      ? `Dto. hasta ${perms.maxDiscountPercent}%`
                      : 'Sin descuentos'}{' '}
                    · {perms.canIssueCreditNotes ? 'Emite NC' : 'Sin NC'}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {features?.staffPinAntifraud && (
                  <>
                    <button
                      type="button"
                      onClick={() => onOpenPinModal(m)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2.5 text-xs font-semibold text-blue-800 hover:bg-sky-100"
                      title="Configurar o quitar PIN rápido personal (4 a 6 dígitos)"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      {m.hasPin ? 'Cambiar PIN' : 'Asignar PIN'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenPermsModal(m, perms)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      title="Configurar permisos antifraude para anulaciones, ediciones y descuentos"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 text-blue-700" />
                      Permisos
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => onGenerateResetCode(m.id)}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  title="Generar código temporal de 15 minutos para que restablezca su contraseña"
                >
                  <KeyRound className="h-3.5 w-3.5 text-slate-600" />
                  Código 15m
                </button>

                {!isSelf && (
                  <>
                    <button
                      type="button"
                      onClick={() => onToggleStaffStatus(m)}
                      className={`min-h-[34px] rounded-lg border px-2.5 text-xs font-semibold ${
                        m.isActive
                          ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                          : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      }`}
                    >
                      {m.isActive ? 'Desactivar' : 'Reactivar'}
                    </button>

                    {confirmDeleteStaffId === m.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onDeleteStaff(m.id)}
                          className="min-h-[34px] rounded-lg bg-red-700 px-2.5 text-xs font-bold text-white"
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          onClick={() => onSetConfirmDeleteStaffId(null)}
                          className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-600"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSetConfirmDeleteStaffId(m.id)}
                        className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                        title="Eliminar integrante"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
