import {
  CalendarCheck,
  Check,
  Copy,
  Crown,
  ExternalLink,
  Lock,
  MessageCircle,
  MessageSquareHeart,
  QrCode,
  Save,
  Star,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type {
  GuestFeedbackRecord,
  ReservationRecord,
  ReservationStatus,
  RestaurantTable,
  Tenant,
} from '../types.ts';
import { buildWhatsAppUrl } from '../utils/whatsappLink.ts';

interface AdminReservationsReputationTabProps {
  tenantId: number;
  tenant: Tenant | null;
  authToken: string;
  tables: RestaurantTable[];
  reservations: ReservationRecord[];
  guestFeedbacks: GuestFeedbackRecord[];
  reservationsEnabled: boolean;
  publicBookingEnabled: boolean;
  guestFeedbackEnabled: boolean;
  resTableId: number;
  resCustomerName: string;
  resCustomerPhone: string;
  resPartySize: string;
  resReservedFor: string;
  resNotes: string;
  onSetResTableId: (id: number) => void;
  onSetResCustomerName: (val: string) => void;
  onSetResCustomerPhone: (val: string) => void;
  onSetResPartySize: (val: string) => void;
  onSetResReservedFor: (val: string) => void;
  onSetResNotes: (val: string) => void;
  onCreateReservation: (e: FormEvent) => void;
  onUpdateReservationStatus: (id: number, status: ReservationStatus) => void;
  onRefresh: () => Promise<void>;
  onUpdatedTenant: (t: Tenant) => void;
  onUpgradePlan: () => void;
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
}

function isSafeHttpsUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  try {
    return new URL(trimmed).protocol === 'https:';
  } catch {
    return false;
  }
}

export function AdminReservationsReputationTab({
  tenantId,
  tenant,
  authToken,
  tables,
  reservations,
  guestFeedbacks,
  reservationsEnabled,
  publicBookingEnabled: publicBookingFeatureEnabled,
  guestFeedbackEnabled,
  resTableId,
  resCustomerName,
  resCustomerPhone,
  resPartySize,
  resReservedFor,
  resNotes,
  onSetResTableId,
  onSetResCustomerName,
  onSetResCustomerPhone,
  onSetResPartySize,
  onSetResReservedFor,
  onSetResNotes,
  onCreateReservation,
  onUpdateReservationStatus,
  onRefresh,
  onUpdatedTenant,
  onUpgradePlan,
  onFeedback,
  onError,
}: AdminReservationsReputationTabProps) {
  const [mapsUrl, setMapsUrl] = useState(tenant?.googleMapsReviewUrl || '');
  const [feedbackPromptEnabled, setFeedbackPromptEnabled] = useState(
    tenant?.feedbackPromptEnabled !== false,
  );
  const [publicBookingEnabled, setPublicBookingEnabled] = useState(
    tenant?.publicBookingEnabled !== false,
  );
  const [savingSettings, setSavingSettings] = useState(false);

  const [feedbackFilter, setFeedbackFilter] = useState<'all' | 'alerts'>('all');
  const [resolutionNotesById, setResolutionNotesById] = useState<Record<number, string>>({});
  const [busyFeedbackId, setBusyFeedbackId] = useState<number | null>(null);

  useEffect(() => {
    if (!tenant) return;
    setMapsUrl(tenant.googleMapsReviewUrl || '');
    setFeedbackPromptEnabled(tenant.feedbackPromptEnabled !== false);
    setPublicBookingEnabled(tenant.publicBookingEnabled !== false);
  }, [tenant]);

  const authHeaders = useMemo(
    () => ({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    }),
    [authToken],
  );

  const physicalTables = useMemo(
    () => tables.filter((t) => t.code !== 'MOSTRADOR'),
    [tables],
  );

  const baseOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const reservePublicUrl = tenant?.slug ? `${baseOrigin}/reservar/${tenant.slug}` : '';

  const unresolvedAlertsCount = guestFeedbacks.filter(
    (f) => f.routedTo === 'private_alert' && f.status !== 'resolved',
  ).length;

  const avgRating = useMemo(() => {
    if (guestFeedbacks.length === 0) return null;
    const sum = guestFeedbacks.reduce((acc, f) => acc + f.rating, 0);
    return (sum / guestFeedbacks.length).toFixed(1);
  }, [guestFeedbacks]);

  const filteredFeedbacks = useMemo(
    () =>
      feedbackFilter === 'alerts'
        ? guestFeedbacks.filter((f) => f.routedTo === 'private_alert' && f.status !== 'resolved')
        : guestFeedbacks,
    [guestFeedbacks, feedbackFilter],
  );

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!isSafeHttpsUrl(mapsUrl)) {
      onError('El link de reseñas de Google Maps debe empezar con https://');
      return;
    }
    setSavingSettings(true);
    onError('');
    try {
      const res = await fetch(`/api/admin/reputation-settings?tenantId=${tenantId}`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId,
          googleMapsReviewUrl: mapsUrl.trim(),
          feedbackPromptEnabled,
          publicBookingEnabled,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar la configuración.');
      if (data.tenant) onUpdatedTenant(data.tenant);
      onFeedback('Configuración de Reservas Online y Reseñas Google Maps guardada.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error guardando configuración.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleResolveFeedback = async (feedbackId: number) => {
    setBusyFeedbackId(feedbackId);
    onError('');
    try {
      const res = await fetch(`/api/staff/feedback/${feedbackId}?tenantId=${tenantId}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({
          tenantId,
          status: 'resolved',
          staffNotes: resolutionNotesById[feedbackId] || 'Atendido por administración',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo actualizar la encuesta.');
      onFeedback('Alerta de satisfacción marcada como atendida.');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error actualizando feedback.');
    } finally {
      setBusyFeedbackId(null);
    }
  };

  const copyText = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text);
    onFeedback(`${label} copiado al portapapeles.`);
  };

  return (
    <div className="space-y-6">
      {/* RESERVATIONS SECTION */}
      {!reservationsEnabled ? (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-xs text-amber-950">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <p className="font-bold">Agenda de Reservas &amp; Link /reservar disponible en Pro</p>
              <p className="mt-0.5">
                Gestioná reservas en salón, bloqueo automático de mesas y confirmación gratis vía
                WhatsApp Web ($0).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onUpgradePlan}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-amber-600 px-4 text-xs font-bold text-white hover:bg-amber-700"
          >
            <Crown className="h-3.5 w-3.5" />
            Mejorar Plan
          </button>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={onCreateReservation}
            className="lg:col-span-5 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3 h-fit"
          >
            <div className="flex items-center gap-2">
              <CalendarCheck className="h-4 w-4 text-blue-700" />
              <h2 className="font-display text-sm font-bold tracking-tight text-slate-900">
                Nueva Reserva de Mesa
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              Al registrar la reserva, la mesa queda marcada como <strong>Reservada</strong> y si
              alguien escanea el QR verá el aviso de mesa reservada hasta que sientes al cliente.
            </p>

            {physicalTables.length === 0 ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                Primero creá al menos una mesa en la pestaña Salas &amp; Mesas QR.
              </div>
            ) : (
              <>
                <label className="block text-xs font-semibold text-slate-700">
                  Mesa a ocupar
                  <select
                    value={resTableId || physicalTables[0]?.id}
                    onChange={(e) => onSetResTableId(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {physicalTables.map((tbl) => (
                      <option key={tbl.id} value={tbl.id}>
                        Mesa {tbl.code} ({tbl.seats} sillas) —{' '}
                        {tbl.status === 'reserved'
                          ? 'Reservada'
                          : tbl.status === 'browsing'
                            ? 'Mirando carta'
                            : tbl.status === 'occupied'
                              ? 'Ocupada'
                              : 'Libre'}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Nombre del cliente
                    <input
                      type="text"
                      required
                      value={resCustomerName}
                      onChange={(e) => onSetResCustomerName(e.target.value)}
                      placeholder="Ej: Martín Gómez"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700">
                    Teléfono / WhatsApp
                    <input
                      type="text"
                      value={resCustomerPhone}
                      onChange={(e) => onSetResCustomerPhone(e.target.value)}
                      placeholder="+54 9 11..."
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Cantidad de personas
                    <input
                      type="number"
                      min="1"
                      max="40"
                      required
                      value={resPartySize}
                      onChange={(e) => onSetResPartySize(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700">
                    Fecha y hora
                    <input
                      type="datetime-local"
                      required
                      value={resReservedFor}
                      onChange={(e) => onSetResReservedFor(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                    />
                  </label>
                </div>

                <label className="block text-xs font-semibold text-slate-700">
                  Notas / preferencias (opcional)
                  <input
                    type="text"
                    value={resNotes}
                    onChange={(e) => onSetResNotes(e.target.value)}
                    placeholder="Ej: Cumpleaños, silla para bebé, sin TACC..."
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>

                <button
                  type="submit"
                  className="min-h-[42px] w-full rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
                >
                  Confirmar Reserva &amp; Bloquear Mesa
                </button>
              </>
            )}
          </form>

          <div className="lg:col-span-7 space-y-3">
            <h2 className="text-sm font-extrabold text-slate-900">
              Agenda de Reservas ({reservations.length})
            </h2>

            {reservations.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                Todavía no hay reservas registradas.
              </div>
            ) : (
              <div className="space-y-2.5">
                {reservations.map((r) => {
                  const statusBadge =
                    r.status === 'confirmed'
                      ? {
                          label: 'Confirmada (Mesa bloqueada)',
                          classes: 'border-violet-300 bg-violet-50 text-violet-800',
                        }
                      : r.status === 'seated'
                        ? {
                            label: 'En Mesa (Habilitada QR)',
                            classes: 'border-sky-300 bg-sky-50 text-sky-800',
                          }
                        : r.status === 'completed'
                          ? {
                              label: 'Finalizada',
                              classes: 'border-emerald-200 bg-emerald-50 text-emerald-700',
                            }
                          : {
                              label: 'Cancelada',
                              classes: 'border-slate-200 bg-slate-100 text-slate-600',
                            };

                  const formattedDate = new Date(r.reservedFor).toLocaleString('es-AR', {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  const waUrl = buildWhatsAppUrl(
                    r.customerPhone,
                    `Hola ${r.customerName}! Te confirmamos tu reserva en ${tenant?.name || 'el restaurante'} para ${r.partySize} persona(s) el ${formattedDate}hs (Mesa ${r.tableCode}). ¡Te esperamos!`,
                  );

                  return (
                    <div
                      key={r.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-extrabold text-slate-900">
                              Mesa {r.tableCode}
                            </span>
                            <span className="text-sm font-bold text-slate-800">
                              · {r.customerName}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {new Date(r.reservedFor).toLocaleString('es-AR')} · {r.partySize} personas
                            {r.customerPhone ? ` · ${r.customerPhone}` : ''}
                          </p>
                          {r.notes && (
                            <p className="mt-1 text-xs italic text-slate-600">“{r.notes}”</p>
                          )}
                        </div>

                        <span
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${statusBadge.classes}`}
                        >
                          {statusBadge.label}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
                        {r.status === 'confirmed' && (
                          <>
                            <button
                              type="button"
                              onClick={() => onUpdateReservationStatus(r.id, 'seated')}
                              className="min-h-[34px] rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800"
                            >
                              Sentar Cliente (Habilitar QR)
                            </button>
                            {waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                                Recordar por WhatsApp ($0)
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => onUpdateReservationStatus(r.id, 'cancelled')}
                              className="min-h-[34px] rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-100"
                            >
                              Cancelar y Liberar Mesa
                            </button>
                          </>
                        )}
                        {r.status === 'seated' && (
                          <button
                            type="button"
                            onClick={() => onUpdateReservationStatus(r.id, 'completed')}
                            className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Finalizar Reserva y Liberar
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* REPUTATION GOOGLE MAPS + PUBLIC BOOKING LINK */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={(e) => void handleSaveSettings(e)}
          className="lg:col-span-7 rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4"
        >
          <div className="flex items-center gap-2">
            <MessageSquareHeart className="h-4 w-4 text-blue-700" />
            <h2 className="font-display text-sm font-extrabold tracking-tight text-slate-900">
              Reseñas Google Maps &amp; Encuesta 1-Toque en QR
            </h2>
          </div>

          <label className="block text-xs font-semibold text-slate-700">
            URL directa de reseña en Google Maps (https://...)
            <input
              type="url"
              value={mapsUrl}
              onChange={(e) => setMapsUrl(e.target.value)}
              placeholder="https://g.page/r/tu-restaurante/review"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-sm font-mono text-slate-900 transition-colors focus:border-blue-700 focus:bg-white focus:outline-none"
            />
            <span className="mt-1 block text-[11px] font-normal text-slate-500">
              Si el comensal califica 4★ o 5★ en la carta QR, se le invita a dejar esta reseña
              pública. Si califica 1★–3★, dispara alerta privada interna.
            </span>
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs transition-colors hover:bg-slate-100/60">
              <input
                type="checkbox"
                checked={feedbackPromptEnabled}
                onChange={(e) => setFeedbackPromptEnabled(e.target.checked)}
                className="mt-0.5 accent-blue-700"
              />
              <span>
                <strong className="block text-slate-900">Encuesta 1-toque en QR</strong>
                <span className="text-slate-500">Mostrar al pedir la cuenta o pagar en mesa.</span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs transition-colors hover:bg-slate-100/60">
              <input
                type="checkbox"
                checked={publicBookingEnabled}
                onChange={(e) => setPublicBookingEnabled(e.target.checked)}
                className="mt-0.5 accent-blue-700"
              />
              <span>
                <strong className="block text-slate-900">Reservas online públicas</strong>
                <span className="text-slate-500">Habilitar link /reservar para Instagram o web.</span>
              </span>
            </label>
          </div>

          <button
            type="submit"
            disabled={savingSettings}
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-blue-800 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {savingSettings ? 'Guardando...' : 'Guardar Configuración'}
          </button>
        </form>

        <div className="lg:col-span-5 rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <QrCode className="h-4 w-4 text-blue-700" />
              <h2 className="text-sm font-extrabold text-slate-900">
                Link de Reservas Online (Bio IG / Web)
              </h2>
            </div>
            {!publicBookingFeatureEnabled && (
              <button
                type="button"
                onClick={onUpgradePlan}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white"
              >
                <Crown className="h-3 w-3" />
                Plan Pro
              </button>
            )}
          </div>

          {!publicBookingFeatureEnabled ? (
            <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
              <Lock className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                El link público de Reservas Online sin comisiones (/reservar) está disponible desde
                el Plan Pro.
              </span>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
              {reservePublicUrl && (
                <div className="inline-block rounded-lg border border-slate-200 bg-white p-2">
                  <QRCodeSVG value={reservePublicUrl} size={112} />
                </div>
              )}
              <p className="font-mono text-[11px] text-slate-600 break-all">{reservePublicUrl}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => copyText(reservePublicUrl, 'Link de Reservas')}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copiar Link
                </button>
                <a
                  href={reservePublicUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Abrir
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* GUEST FEEDBACK INBOX */}
      <section className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/50 px-5 py-3.5">
          <div>
            <h3 className="font-display flex items-center gap-2 text-sm font-extrabold tracking-tight text-slate-900">
              <Star className="h-4 w-4 text-amber-500" />
              Encuestas Relámpago 1★–5★ ({guestFeedbacks.length})
            </h3>
            <p className="text-xs text-slate-500">
              Promedio:{' '}
              <strong className="font-mono">{avgRating ? `${avgRating} ★` : 'Sin votos'}</strong> ·
              Alertas 1–3★ sin atender:{' '}
              <strong className={unresolvedAlertsCount > 0 ? 'text-red-700' : 'text-emerald-700'}>
                {unresolvedAlertsCount}
              </strong>
            </p>
          </div>
          <div className="flex gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setFeedbackFilter('all')}
              className={`rounded-lg px-2.5 py-1 font-semibold ${
                feedbackFilter === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 text-slate-600'
              }`}
            >
              Todas
            </button>
            <button
              type="button"
              onClick={() => setFeedbackFilter('alerts')}
              className={`rounded-lg px-2.5 py-1 font-semibold ${
                feedbackFilter === 'alerts'
                  ? 'bg-red-700 text-white'
                  : 'border border-red-200 bg-red-50 text-red-700'
              }`}
            >
              Alertas 1–3★ ({unresolvedAlertsCount})
            </button>
          </div>
        </div>

        {!guestFeedbackEnabled ? (
          <div className="p-6 text-center text-xs text-slate-600 space-y-2">
            <p>
              Las encuestas 1-toque y el desvío inteligente a Google Maps se activan desde Plan Pro.
            </p>
            <button
              type="button"
              onClick={onUpgradePlan}
              className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-bold text-white"
            >
              Ver planes
            </button>
          </div>
        ) : filteredFeedbacks.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-slate-500">
            No hay respuestas en este filtro todavía.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
            {filteredFeedbacks.map((fb) => {
              const isNeg = fb.routedTo === 'private_alert';
              return (
                <div
                  key={fb.id}
                  className={`p-4 text-xs space-y-2 ${
                    isNeg && fb.status !== 'resolved' ? 'bg-red-50/40' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-extrabold text-slate-900">
                        {fb.rating} ★
                      </span>
                      <span className="font-semibold text-slate-700">
                        Mesa {fb.tableCode || '—'}
                      </span>
                      <span
                        className={`font-semibold ${
                          isNeg ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        · {isNeg ? 'Alerta Privada' : 'Invitado a Google Maps'}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400">
                      {new Date(fb.createdAt).toLocaleString('es-AR')}
                    </span>
                  </div>

                  {fb.comment && (
                    <p className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-800">
                      “{fb.comment}”
                    </p>
                  )}

                  {(fb.guestName || fb.guestContact) && (
                    <p className="text-[11px] text-slate-500">
                      Comensal: {fb.guestName || 'Anónimo'}
                      {fb.guestContact ? ` · ${fb.guestContact}` : ''}
                    </p>
                  )}

                  {isNeg && fb.status !== 'resolved' ? (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <input
                        type="text"
                        value={resolutionNotesById[fb.id] || ''}
                        onChange={(e) =>
                          setResolutionNotesById((prev) => ({
                            ...prev,
                            [fb.id]: e.target.value,
                          }))
                        }
                        placeholder="Nota de seguimiento (ej: cortesía / charla en mesa)"
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={busyFeedbackId === fb.id}
                        onClick={() => void handleResolveFeedback(fb.id)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Marcar atendido
                      </button>
                    </div>
                  ) : fb.status === 'resolved' ? (
                    <p className="text-[11px] font-semibold text-emerald-700">
                      Atendido {fb.staffNotes ? `· ${fb.staffNotes}` : ''}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
