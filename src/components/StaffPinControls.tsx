import { Delete, KeyRound, Layers, ShieldAlert, UserCheck, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  ROLE_LABELS,
  type AuthUserSummary,
  type MembershipSummary,
  type Product,
} from '../types.ts';

interface QuickPinSwitchModalProps {
  open: boolean;
  darkSurface?: boolean;
  authToken: string;
  tenantId?: number | null;
  currentEmail?: string;
  onClose: () => void;
  onGoToAssignPin?: () => void;
  onSuccess: (payload: {
    token: string;
    user: AuthUserSummary;
    memberships: MembershipSummary[];
    switchedMembership: MembershipSummary;
  }) => void;
}

export function QuickPinSwitchModal({
  open,
  darkSurface,
  authToken,
  tenantId,
  currentEmail,
  onClose,
  onGoToAssignPin,
  onSuccess,
}: QuickPinSwitchModalProps) {
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPin('');
      setError(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const submitPin = async (e?: FormEvent) => {
    e?.preventDefault();
    if (pin.length < 4 || pin.length > 6) {
      setError('Ingresá tu PIN de 4 a 6 dígitos.');
      return;
    }
    const resolvedTenantId =
      typeof tenantId === 'number' && Number.isInteger(tenantId) && tenantId > 0
        ? tenantId
        : typeof window !== 'undefined'
          ? Number(new URLSearchParams(window.location.search).get('tenantId') || 0)
          : 0;
    if (!Number.isInteger(resolvedTenantId) || resolvedTenantId <= 0) {
      setError('No se pudo identificar el local activo. Recargá el panel e intentá nuevamente.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/staff/pin/switch', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SIBERICA',
          'x-tenant-id': String(resolvedTenantId),
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ tenantId: resolvedTenantId, pin }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'PIN incorrecto.');
      }
      onSuccess(data);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo validar el PIN.');
      setPin('');
    } finally {
      setSubmitting(false);
    }
  };

  const appendDigit = (digit: string) => {
    setError(null);
    setPin((prev) => (prev.length < 6 ? `${prev}${digit}` : prev));
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/70 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`my-auto w-full max-w-sm rounded-2xl border p-6 shadow-2xl ${
          darkSurface
            ? 'border-slate-700 bg-slate-900 text-slate-100'
            : 'border-slate-200 bg-white text-slate-900'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600/15 text-blue-600">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-extrabold">Cambiar Operador con PIN</h3>
              <p className={`text-xs ${darkSurface ? 'text-slate-400' : 'text-slate-500'}`}>
                Terminal compartida · Operador actual: {currentEmail || 'Equipo'}
              </p>
              <p className={`mt-0.5 text-[11px] ${darkSurface ? 'text-slate-400' : 'text-slate-500'}`}>
                Sirve para cambiar de usuario usando un PIN ya creado. Para asignar o cambiar un PIN, entrá en{' '}
                <strong>Equipo &amp; Accesos → Asignar PIN</strong>.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void submitPin(e)} className="mt-5 space-y-4">
          <div>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="••••"
              className={`w-full rounded-xl border px-4 py-3 text-center font-mono text-2xl tracking-[0.45em] focus:outline-none focus:ring-2 focus:ring-sky-500 ${
                darkSurface
                  ? 'border-slate-700 bg-slate-950 text-white'
                  : 'border-slate-300 bg-slate-50 text-slate-900'
              }`}
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Limpiar', '0', 'Borrar'].map(
              (btn) => (
                <button
                  key={btn}
                  type="button"
                  onClick={() => {
                    if (btn === 'Limpiar') setPin('');
                    else if (btn === 'Borrar') setPin((p) => p.slice(0, -1));
                    else appendDigit(btn);
                  }}
                  className={`flex min-h-[44px] items-center justify-center rounded-xl border text-sm font-bold transition-colors ${
                    darkSurface
                      ? 'border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700'
                      : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {btn === 'Borrar' ? <Delete className="h-4 w-4" /> : btn}
                </button>
              ),
            )}
          </div>

          {error && (
            <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-500">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || pin.length < 4}
            className="min-h-[44px] w-full rounded-xl bg-blue-700 text-sm font-bold text-white shadow-xs transition-colors hover:bg-blue-800 disabled:opacity-50"
          >
            {submitting ? 'Verificando PIN...' : 'Ingresar como Operador'}
          </button>

          {onGoToAssignPin && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onGoToAssignPin();
              }}
              className={`w-full rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                darkSurface
                  ? 'border-slate-700 bg-slate-800/70 text-sky-300 hover:bg-slate-800'
                  : 'border-sky-200 bg-sky-50 text-blue-800 hover:bg-sky-100'
              }`}
            >
              ¿No asignaste un PIN todavía? Ir a Equipo &amp; Accesos
            </button>
          )}
        </form>
      </div>
    </div>,
    document.body,
  );
}

interface QuickPinSwitchButtonProps {
  authToken: string | null;
  tenantId?: number | null;
  currentEmail?: string;
  currentRoleLabel?: string;
  darkSurface?: boolean;
  onGoToAssignPin?: () => void;
  onSwitchSession: (
    token: string,
    user: AuthUserSummary,
    memberships: MembershipSummary[],
    switched?: MembershipSummary,
  ) => void;
}

export function QuickPinSwitchButton({
  authToken,
  tenantId,
  currentEmail,
  currentRoleLabel,
  darkSurface,
  onGoToAssignPin,
  onSwitchSession,
}: QuickPinSwitchButtonProps) {
  const [open, setOpen] = useState(false);
  if (!authToken) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
          darkSurface
            ? 'border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700'
            : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
        }`}
        title="Cambiar rápidamente de operador usando un PIN ya asignado en Equipo & Accesos"
      >
        <KeyRound className="h-3.5 w-3.5 text-blue-600" />
        <span className="hidden sm:inline">Cambiar Operador</span>
        {currentRoleLabel && (
          <span className="hidden md:inline text-[11px] opacity-75">· {currentRoleLabel}</span>
        )}
      </button>

      <QuickPinSwitchModal
        open={open}
        darkSurface={darkSurface}
        authToken={authToken}
        tenantId={tenantId}
        currentEmail={currentEmail}
        onClose={() => setOpen(false)}
        onGoToAssignPin={onGoToAssignPin}
        onSuccess={(payload) => {
          onSwitchSession(
            payload.token,
            payload.user,
            payload.memberships,
            payload.switchedMembership,
          );
        }}
      />
    </>
  );
}

interface SupervisorPinOverrideModalProps {
  open: boolean;
  title?: string;
  description: string;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (data: { supervisorPin: string; reason: string }) => void;
}

export function SupervisorPinOverrideModal({
  open,
  title = 'Autorización de Supervisor Requerida',
  description,
  busy,
  error,
  onClose,
  onConfirm,
}: SupervisorPinOverrideModalProps) {
  const [pin, setPin] = useState('');
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPin('');
      setReason('');
      setLocalError(null);
    }
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) {
      setLocalError('Ingresá el motivo de la operación (mínimo 3 caracteres).');
      return;
    }
    if (pin.length < 4 || pin.length > 6) {
      setLocalError('Ingresá un PIN de Supervisor de 4 a 6 dígitos.');
      return;
    }
    setLocalError(null);
    onConfirm({ supervisorPin: pin, reason: reason.trim() });
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/70 p-4 backdrop-blur-xs">
      <div className="my-auto w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-slate-900 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-extrabold text-slate-900">{title}</h3>
              <p className="text-xs text-slate-600">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Motivo antifraude (obligatorio)
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej: Error de carga del mozo / Cortesía gerente"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              PIN de Supervisor / Encargado (4 a 6 dígitos)
            </label>
            <input
              type="password"
              inputMode="numeric"
              required
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="••••"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-center font-mono text-xl tracking-[0.4em] focus:border-blue-600 focus:outline-none"
            />
          </div>

          {(localError || error) && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {localError || error}
            </p>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] flex-1 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[42px] flex-1 rounded-xl bg-rose-700 text-xs font-bold text-white hover:bg-rose-800 disabled:opacity-50"
            >
              {busy ? 'Validando...' : 'Autorizar y Ejecutar'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

interface ComboSelectorModalProps {
  product: Product | null;
  onClose: () => void;
  onConfirm: (payload: {
    product: Product;
    comboOptionIds: string[];
    comboSummary: string[];
    extraPriceCents: number;
    notes: string;
  }) => void;
}

export function ComboSelectorModal({ product, onClose, onConfirm }: ComboSelectorModalProps) {
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string[]>>({});
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!product) return;
    const initial: Record<string, string[]> = {};
    for (const grp of product.comboGroupsJson || []) {
      if (grp.required && grp.options[0]) {
        initial[grp.id] = [grp.options[0].id];
      } else {
        initial[grp.id] = [];
      }
    }
    setSelectedByGroup(initial);
    setNotes('');
  }, [product]);

  if (!product || typeof document === 'undefined') return null;

  const groups = product.comboGroupsJson || [];
  let extraCents = 0;
  const chosenIds: string[] = [];
  const chosenLabels: string[] = [];
  for (const grp of groups) {
    const selIds = selectedByGroup[grp.id] || [];
    for (const opt of grp.options) {
      if (selIds.includes(opt.id)) {
        chosenIds.push(opt.id);
        chosenLabels.push(`${grp.name}: ${opt.productName}`);
        extraCents += Math.max(0, opt.extraPriceCents || 0);
      }
    }
  }

  const toggleOption = (groupId: string, optionId: string, maxSelect: number) => {
    setSelectedByGroup((prev) => {
      const current = prev[groupId] || [];
      if (maxSelect <= 1) {
        return { ...prev, [groupId]: current.includes(optionId) ? [] : [optionId] };
      }
      if (current.includes(optionId)) {
        return { ...prev, [groupId]: current.filter((id) => id !== optionId) };
      }
      if (current.length >= maxSelect) {
        return { ...prev, [groupId]: [...current.slice(1), optionId] };
      }
      return { ...prev, [groupId]: [...current, optionId] };
    });
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/70 p-4 backdrop-blur-xs">
      <div className="my-auto max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
                Armá tu Combo
              </span>
              <h3 className="font-display text-lg font-extrabold">{product.name}</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {groups.map((grp) => {
            const selIds = selectedByGroup[grp.id] || [];
            return (
              <div key={grp.id} className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                    {grp.name}
                  </p>
                  <span className="text-[11px] font-semibold text-slate-500">
                    {grp.required ? 'Obligatorio' : 'Opcional'} · Máx. {grp.maxSelect || 1}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {grp.options.map((opt) => {
                    const active = selIds.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => toggleOption(grp.id, opt.id, grp.maxSelect || 1)}
                        className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                          active
                            ? 'border-blue-700 bg-sky-50 text-blue-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>{opt.productName}</span>
                        {opt.extraPriceCents > 0 && (
                          <span className="font-mono text-[11px] text-blue-700">
                            +${Math.round(opt.extraPriceCents / 100)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Nota adicional (opcional)
            </label>
            <input
              type="text"
              maxLength={180}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej: Sin hielo, aderezos aparte..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="font-mono text-base font-extrabold text-slate-900 tabular-nums">
            Total: ${Math.round((product.priceCents + extraCents) / 100).toLocaleString('es-AR')}
          </div>
          <button
            type="button"
            onClick={() =>
              onConfirm({
                product,
                comboOptionIds: chosenIds,
                comboSummary: chosenLabels,
                extraPriceCents: extraCents,
                notes: notes.trim(),
              })
            }
            className="min-h-[42px] rounded-xl bg-blue-700 px-5 text-xs font-bold text-white hover:bg-blue-800"
          >
            Agregar Combo
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function formatRoleChip(role: MembershipSummary['role']): string {
  return ROLE_LABELS[role] || role;
}
