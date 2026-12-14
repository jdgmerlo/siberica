import {
  CalendarClock,
  CheckCircle2,
  MapPin,
  RefreshCw,
  Store,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { InlineErrorAlert } from './ErrorReporterProvider.tsx';
import { SibericaLogoMark } from './SibericaLogo.tsx';

interface PublicVenueInfo {
  tenant: {
    id: number;
    name: string;
    slug: string;
    city: string;
    avgTurnMinutes: number;
    googleMapsReviewUrl?: string;
  };
  branches: Array<{
    id: number;
    name: string;
    address: string;
    phone: string;
  }>;
  occupancy: {
    totalTablesCount: number;
    availableTablesCount: number;
    maxTableSeats: number;
  };
}

interface PublicVenueAppProps {
  slug: string;
  isLegacyWaitlistPath?: boolean;
}

function defaultReservationDatetimeLocal(): string {
  const d = new Date(Date.now() + 90 * 60_000);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function sanitizeExternalMapsUrl(raw?: string): string {
  const txt = (raw || '').trim();
  if (!txt) return '';
  try {
    const parsed = new URL(txt);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    return '';
  }
  return '';
}

export function PublicVenueApp({ slug, isLegacyWaitlistPath = false }: PublicVenueAppProps) {
  const [venue, setVenue] = useState<PublicVenueInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedBranchId, setSelectedBranchId] = useState<number>(0);

  // Reservation form state
  const [resName, setResName] = useState('');
  const [resPhone, setResPhone] = useState('');
  const [resPartySize, setResPartySize] = useState<number>(2);
  const [resDateTime, setResDateTime] = useState<string>(defaultReservationDatetimeLocal);
  const [resNotes, setResNotes] = useState('');
  const [resBusy, setResBusy] = useState(false);
  const [confirmedReservation, setConfirmedReservation] = useState<{
    id: number;
    tableCode: string;
    customerName: string;
    partySize: number;
    reservedFor: string;
  } | null>(null);

  const cleanSlug = slug.trim().toLowerCase();

  const loadVenue = useCallback(async () => {
    if (!cleanSlug) {
      setErrorMsg('Indicá un enlace válido de restaurante (ej: /reservar/mi-resto).');
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/public/venue/${encodeURIComponent(cleanSlug)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo cargar la información del local.');
      setVenue(data);
      if (data.branches?.length > 0) {
        setSelectedBranchId((prev) =>
          data.branches.some((b: { id: number }) => b.id === prev) ? prev : data.branches[0].id,
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error conectando con el restaurante.');
    } finally {
      setLoading(false);
    }
  }, [cleanSlug]);

  useEffect(() => {
    void loadVenue();
  }, [loadVenue]);

  const handleCreateReservation = async (e: FormEvent) => {
    e.preventDefault();
    if (!venue) return;
    setResBusy(true);
    setErrorMsg(null);
    try {
      const isoDate = new Date(resDateTime).toISOString();
      const res = await fetch(
        `/api/public/venue/${encodeURIComponent(venue.tenant.slug)}/reservations`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            branchId: selectedBranchId || venue.branches[0]?.id,
            customerName: resName.trim(),
            customerPhone: resPhone.trim(),
            partySize: resPartySize,
            reservedFor: isoDate,
            notes: resNotes.trim(),
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo confirmar la reserva.');
      setConfirmedReservation({
        id: data.reservation.id,
        tableCode: data.reservation.tableCode,
        customerName: data.reservation.customerName,
        partySize: data.reservation.partySize,
        reservedFor: data.reservation.reservedFor,
      });
      void loadVenue();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error confirmando la reserva.');
    } finally {
      setResBusy(false);
    }
  };

  const mapsUrl = sanitizeExternalMapsUrl(venue?.tenant.googleMapsReviewUrl);

  return (
    <div className="min-h-screen bg-[#F3F6FA] text-[#061B36] flex flex-col">
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-[#061B36] text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <SibericaLogoMark size={34} />
            <div className="min-w-0">
              <h1 className="truncate font-display text-lg font-extrabold tracking-tight text-white">
                {venue?.tenant.name || 'SIBERICA · Reservas Online'}
              </h1>
              {venue && (
                <p className="text-xs text-slate-400 truncate">
                  {venue.tenant.city} · Turno promedio {venue.tenant.avgTurnMinutes} min
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadVenue()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 space-y-6">
        {isLegacyWaitlistPath && venue && (
          <div className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs font-medium text-sky-900">
            La Fila Virtual fue reemplazada por reservas directas por horario. Podés reservar tu mesa online a continuación.
          </div>
        )}

        {errorMsg && <InlineErrorAlert message={errorMsg} onClear={() => setErrorMsg(null)} />}

        {loading && !venue ? (
          <div className="rounded-2xl border border-slate-200/90 bg-white p-10 text-center text-sm text-slate-500">
            Consultando disponibilidad del salón en tiempo real...
          </div>
        ) : !venue ? (
          <div className="rounded-2xl border border-slate-200/90 bg-white p-8 text-center space-y-3">
            <Store className="mx-auto h-10 w-10 text-slate-400" />
            <h2 className="font-display text-base font-extrabold text-slate-900">
              No pudimos abrir este restaurante
            </h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Verificá que el enlace corresponda a un local activo con el módulo de Reservas habilitado.
            </p>
            <a
              href="/"
              className="inline-flex min-h-[40px] items-center rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white"
            >
              Ir al Portal
            </a>
          </div>
        ) : (
          <>
            {/* Live Occupancy Strip */}
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-[#DCE5F0] bg-white p-4">
                <p className="text-[11px] font-medium text-slate-500">Mesas Libres Ahora</p>
                <p className="mt-1 font-mono text-2xl font-extrabold text-blue-700 tabular-nums">
                  {venue.occupancy.availableTablesCount}
                  <span className="ml-1 text-xs font-medium text-slate-400">
                    / {venue.occupancy.totalTablesCount}
                  </span>
                </p>
              </div>
              <div className="rounded-2xl border border-[#DCE5F0] bg-white p-4">
                <p className="text-[11px] font-medium text-slate-500">Capacidad Máx. Mesa</p>
                <p className="mt-1 font-mono text-2xl font-extrabold text-[#061B36] tabular-nums">
                  {venue.occupancy.maxTableSeats} pers.
                </p>
              </div>
              <div className="rounded-2xl border border-[#DCE5F0] bg-white p-4 flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-medium text-slate-500">Ubicación y Opiniones</p>
                  <p className="mt-1 text-xs font-bold text-[#061B36]">
                    {venue.tenant.city || venue.tenant.name}
                  </p>
                </div>
                {mapsUrl && (
                  <a
                    href={mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <MapPin className="h-3.5 w-3.5 text-blue-700" />
                    Google Maps
                  </a>
                )}
              </div>
            </section>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
              {confirmedReservation ? (
                <section className="lg:col-span-7 rounded-2xl border border-emerald-200 bg-white p-6 space-y-4">
                  <div className="flex items-center gap-3">
                    <CheckCircle2 className="h-8 w-8 text-emerald-700 shrink-0" />
                    <div>
                      <p className="text-xs font-semibold text-emerald-700">
                        Reserva confirmada al instante
                      </p>
                      <h2 className="text-xl font-extrabold text-slate-900">
                        Mesa {confirmedReservation.tableCode} · {confirmedReservation.customerName}
                      </h2>
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs space-y-1.5">
                    <p>
                      Código de reserva: <strong className="font-mono">#{confirmedReservation.id}</strong>
                    </p>
                    <p>
                      Fecha y hora:{' '}
                      <strong>
                        {new Date(confirmedReservation.reservedFor).toLocaleString('es-AR', {
                          dateStyle: 'full',
                          timeStyle: 'short',
                        })}
                      </strong>
                    </p>
                    <p>
                      Comensales: <strong className="font-mono">{confirmedReservation.partySize} personas</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmedReservation(null)}
                    className="inline-flex min-h-[42px] items-center rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Hacer otra reserva
                  </button>
                </section>
              ) : (
                <form
                  onSubmit={(e) => void handleCreateReservation(e)}
                  className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-6 space-y-4"
                >
                  <div>
                    <h2 className="text-base font-extrabold text-slate-900">
                      Reservar Mesa Online (sin comisiones)
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      Elegí fecha, horario y cantidad de personas. El sistema asigna automáticamente una mesa disponible.
                    </p>
                  </div>

                  {venue.branches.length > 1 && (
                    <label className="block text-xs font-semibold text-slate-700">
                      Sucursal
                      <select
                        value={selectedBranchId}
                        onChange={(e) => setSelectedBranchId(Number(e.target.value))}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
                      >
                        {venue.branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} {b.address ? `· ${b.address}` : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      Nombre completo
                      <input
                        type="text"
                        required
                        value={resName}
                        onChange={(e) => setResName(e.target.value)}
                        placeholder="Ej: Martín Gómez"
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-slate-700">
                      WhatsApp / Teléfono
                      <input
                        type="tel"
                        required
                        value={resPhone}
                        onChange={(e) => setResPhone(e.target.value)}
                        placeholder="+54 9 11 5555-8899"
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-mono text-sm"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      Fecha y Hora
                      <input
                        type="datetime-local"
                        required
                        value={resDateTime}
                        onChange={(e) => setResDateTime(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-mono text-sm"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-slate-700">
                      Personas
                      <input
                        type="number"
                        min={1}
                        max={24}
                        required
                        value={resPartySize}
                        onChange={(e) =>
                          setResPartySize(Math.max(1, Math.min(24, Number(e.target.value) || 2)))
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-mono text-sm"
                      />
                    </label>
                  </div>

                  <label className="block text-xs font-semibold text-slate-700">
                    Notas especiales (opcional)
                    <input
                      type="text"
                      value={resNotes}
                      onChange={(e) => setResNotes(e.target.value)}
                      placeholder="Cumpleaños, mesa tranquila, celíaco..."
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={resBusy}
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    <CalendarClock className="h-4 w-4" />
                    {resBusy ? 'Verificando mesas...' : 'Confirmar Reserva Online'}
                  </button>
                </form>
              )}

              <aside className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 space-y-3 text-xs text-slate-600">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Reservas directas sin intermediarios
                </h3>
                <p>
                  Tu reserva ingresa directamente al plano de mesas de <strong>{venue.tenant.name}</strong> y bloquea tu lugar en el horario elegido.
                </p>
                {venue.branches.length > 0 && (
                  <div className="border-t border-slate-100 pt-3 space-y-1">
                    <p className="font-bold text-slate-800">Sucursales</p>
                    {venue.branches.map((b) => (
                      <p key={b.id}>
                        <strong>{b.name}</strong>
                        {b.address ? ` · ${b.address}` : ''}
                        {b.phone ? ` · ${b.phone}` : ''}
                      </p>
                    ))}
                  </div>
                )}
              </aside>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
