import type { FormEvent } from 'react';
import { CalendarClock, Flame, Navigation, X } from 'lucide-react';
import {
  buildGoogleMapsDirectionsUrl,
  type Coords,
  type QuickBookTarget,
} from '../../hooks/useDiscoveryRadar.ts';

interface QuieroComerQuickBookModalProps {
  target: QuickBookTarget | null;
  userCoords: Coords | null;
  name: string;
  phone: string;
  partySize: number;
  submitting: boolean;
  error: string | null;
  result: { tableCode: string; reservedFor: string } | null;
  onChangeName: (value: string) => void;
  onChangePhone: (value: string) => void;
  onChangePartySize: (value: number) => void;
  onSubmit: (e: FormEvent) => void;
  onClose: () => void;
}

export function QuieroComerQuickBookModal({
  target,
  userCoords,
  name,
  phone,
  partySize,
  submitting,
  error,
  result,
  onChangeName,
  onChangePhone,
  onChangePartySize,
  onSubmit,
  onClose,
}: QuieroComerQuickBookModalProps) {
  if (!target) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#061B36]/70 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 pb-7 shadow-2xl sm:rounded-3xl sm:p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto -mt-1.5 h-1.5 w-10 rounded-full bg-slate-300 sm:hidden" />

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700">
              Reserva Instantánea · Llego en 15 min
            </p>
            <h3 className="truncate font-display text-lg font-extrabold text-[#061B36]">
              {target.restaurantName} · {target.branchName}
            </h3>
            <p className="text-xs text-slate-500">
              {target.availableTablesCount} mesas libres ahora
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar reserva rápida"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#DCE5F0] text-slate-600 hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {target.flashHeadline && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-950">
            <Flame className="mr-1 inline h-3.5 w-3.5 text-orange-600" />
            {target.flashHeadline}
          </div>
        )}

        {result ? (
          <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wide text-emerald-800">
                ¡Mesa Confirmada al Instante!
              </p>
              <p className="mt-1 font-display text-lg font-extrabold text-[#061B36]">
                Mesa {result.tableCode} reservada para vos
              </p>
              <p className="text-xs text-slate-700">
                Te esperan en {target.address}, {target.city}.
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <a
                href={buildGoogleMapsDirectionsUrl(target, userCoords)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#061B36] px-4 text-xs font-bold text-white hover:bg-slate-800"
              >
                <Navigation className="h-3.5 w-3.5 text-amber-400" />
                Cómo llegar en Google Maps
              </a>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] rounded-xl border border-[#DCE5F0] bg-white px-4 text-xs font-bold text-[#061B36]"
              >
                Listo
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-3">
            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                {error}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Tu nombre</label>
              <input
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => onChangeName(e.target.value)}
                placeholder="Ej: Sofía Méndez"
                className="min-h-[44px] w-full rounded-xl border border-[#DCE5F0] px-3 text-sm text-[#061B36] focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  WhatsApp / Teléfono
                </label>
                <input
                  type="tel"
                  required
                  minLength={6}
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => onChangePhone(e.target.value)}
                  placeholder="Ej: 3515551234"
                  className="min-h-[44px] w-full rounded-xl border border-[#DCE5F0] px-3 text-sm text-[#061B36] focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">Personas</label>
                <select
                  value={partySize}
                  onChange={(e) => onChangePartySize(Number(e.target.value))}
                  className="min-h-[44px] w-full rounded-xl border border-[#DCE5F0] bg-white px-3 text-sm font-semibold text-[#061B36] focus:border-blue-700 focus:outline-none"
                >
                  {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? 'persona' : 'personas'}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 text-sm font-extrabold text-[#061B36] shadow-sm hover:bg-amber-400 active:scale-[0.99] disabled:opacity-60"
            >
              <CalendarClock className="h-4 w-4" />
              {submitting ? 'Asignando mesa libre...' : 'Confirmar Mesa Ahora (1 Clic)'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
