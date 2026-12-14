import {
  ArrowUpRight,
  Bookmark,
  CalendarClock,
  Clock,
  ExternalLink,
  Flame,
  MapPin,
  Navigation,
  Phone,
  Search,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  buildGoogleMapsDirectionsUrl,
  type Coords,
  type QuickBookTarget,
} from '../../hooks/useDiscoveryRadar.ts';
import type { VenueDetailPayload } from '../../services/discoveryService.ts';
import { formatARS } from '../../types.ts';
import {
  computeClientFlashUnitPricing,
  formatClientFlashBadge,
  formatFlashCountdown,
  getBestProductFlashOffer,
  getClientRemainingFlashUnits,
  isClientFlashOfferLive,
} from '../../utils/flashOffersClient.ts';

interface QuieroComerVenueModalProps {
  isOpen: boolean;
  loading: boolean;
  error: string | null;
  data: VenueDetailPayload | null;
  userCoords: Coords | null;
  isSavedBranch?: boolean;
  savedDishIds?: number[];
  onToggleSaveBranch?: (branchId: number) => void;
  onToggleSaveDish?: (branchId: number, productId: number) => void;
  onClose: () => void;
  onOpenQuickBooking: (target: QuickBookTarget) => void;
}

export function QuieroComerVenueModal({
  isOpen,
  loading,
  error,
  data,
  userCoords,
  isSavedBranch = false,
  savedDishIds = [],
  onToggleSaveBranch,
  onToggleSaveDish,
  onClose,
  onOpenQuickBooking,
}: QuieroComerVenueModalProps) {
  const [dishQuery, setDishQuery] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setDishQuery('');
  }, [data?.branch.id, isOpen]);

  const hasFlashCandidates = Boolean(isOpen && (data?.activeFlashOffers?.length ?? 0) > 0);
  useEffect(() => {
    if (!hasFlashCandidates) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasFlashCandidates]);

  const liveFlashOffers = useMemo(
    () =>
      (data?.activeFlashOffers || []).filter((o) =>
        isClientFlashOfferLive(o, { branchId: data?.branch.id ?? null, nowMs }),
      ),
    [data?.activeFlashOffers, data?.branch.id, nowMs],
  );

  const regularOffers = useMemo(
    () => (data?.activeOffers || []).filter((o) => !o.isFlashOffer),
    [data?.activeOffers],
  );

  const filteredProducts = useMemo(() => {
    if (!data) return [];
    const q = dishQuery.trim().toLowerCase();
    if (!q) return data.products;
    return data.products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) || (p.description || '').toLowerCase().includes(q),
    );
  }, [data, dishQuery]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#061B36]/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile sheet drag handle */}
        <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-slate-300 sm:hidden" />

        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[#DCE5F0] bg-white px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
              {data?.branch.cuisineTag || 'Carta & Promociones'}
            </p>
            <h3 className="truncate font-display text-base font-extrabold text-[#061B36] sm:text-lg">
              {data ? `${data.tenant.name} · ${data.branch.name}` : 'Cargando local...'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar carta"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#DCE5F0] text-slate-600 hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-5">
          {loading ? (
            <p className="py-10 text-center text-sm text-slate-500">Cargando carta y ofertas...</p>
          ) : error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              {error}
            </div>
          ) : data ? (
            <>
              <div className="rounded-2xl border border-[#DCE5F0] bg-[#F8FAFC] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-bold text-emerald-700">
                    <Clock className="h-3.5 w-3.5 shrink-0" />
                    Abierto ahora · {data.branch.availableTablesCount} mesas libres de{' '}
                    {data.branch.totalTablesCount}
                  </span>
                  {data.branch.phone && (
                    <span className="inline-flex items-center gap-1 text-slate-600">
                      <Phone className="h-3.5 w-3.5 shrink-0" />
                      {data.branch.phone}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600">
                  <MapPin className="mr-1 inline h-3.5 w-3.5 text-blue-700" />
                  {data.branch.address}, {data.tenant.city}
                </p>
                {data.branch.discoveryBio && (
                  <p className="text-sm text-slate-800">{data.branch.discoveryBio}</p>
                )}
                <div className="grid grid-cols-1 gap-2 pt-1 sm:flex sm:flex-wrap">
                  <a
                    href={buildGoogleMapsDirectionsUrl(
                      {
                        latitude: data.branch.latitude,
                        longitude: data.branch.longitude,
                        address: data.branch.address,
                        city: data.tenant.city,
                        restaurantName: data.tenant.name,
                      },
                      userCoords,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#061B36] px-4 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    <Navigation className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    Abrir en Google Maps
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                  {onToggleSaveBranch && (
                    <button
                      type="button"
                      onClick={() => onToggleSaveBranch(data.branch.id)}
                      className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-4 text-xs font-bold transition-colors ${
                        isSavedBranch
                          ? 'border-rose-200 bg-rose-50 text-rose-700'
                          : 'border-[#DCE5F0] bg-white text-[#061B36] hover:bg-slate-50'
                      }`}
                    >
                      <Bookmark className={`h-3.5 w-3.5 shrink-0 ${isSavedBranch ? 'fill-rose-500' : ''}`} />
                      {isSavedBranch ? 'Local guardado' : 'Guardar local'}
                    </button>
                  )}
                  {data.tenant.publicBookingEnabled && data.branch.availableTablesCount > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenQuickBooking({
                          slug: data.tenant.slug,
                          restaurantName: data.tenant.name,
                          branchId: data.branch.id,
                          branchName: data.branch.name,
                          address: data.branch.address,
                          city: data.tenant.city,
                          latitude: data.branch.latitude,
                          longitude: data.branch.longitude,
                          flashHeadline: data.branch.flashHappyHour?.headline,
                          availableTablesCount: data.branch.availableTablesCount,
                        })
                      }
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-extrabold text-[#061B36] hover:bg-amber-400"
                    >
                      <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                      Reservar en 1 Clic (Voy Ahora)
                    </button>
                  )}
                  {data.tenant.publicBookingEnabled && (
                    <a
                      href={`/reservar/${encodeURIComponent(data.tenant.slug)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-blue-700 bg-sky-50 px-4 text-xs font-bold text-blue-800 hover:bg-sky-100"
                    >
                      Otro horario
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                    </a>
                  )}
                  {(data.tenant.deliveryEnabled || data.tenant.pickupEnabled) && (
                    <a
                      href={`/pedir/${encodeURIComponent(data.tenant.slug)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-white px-4 text-xs font-bold text-[#061B36] hover:bg-slate-50"
                    >
                      Pedir Online
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                    </a>
                  )}
                </div>
              </div>

              {data.branch.flashHappyHour?.active && (
                <div className="rounded-2xl border border-amber-400 bg-gradient-to-r from-amber-50 to-orange-50 p-4 space-y-1.5">
                  <p className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-amber-900">
                    <Flame className="h-4 w-4 text-orange-600" />
                    Flash Happy Hour Activo en Vivo
                  </p>
                  <p className="text-sm font-extrabold text-[#061B36]">
                    {data.branch.flashHappyHour.headline}
                  </p>
                </div>
              )}

              {liveFlashOffers.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="inline-flex items-center gap-1.5 font-display text-sm font-extrabold text-[#061B36]">
                      <Zap className="h-4 w-4 text-orange-600" />
                      Ofertas Flash en Vivo
                    </h4>
                    <span className="text-[11px] font-bold text-orange-700">
                      Stock y tiempo limitado
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {liveFlashOffers.map((offer) => {
                      const remaining = getClientRemainingFlashUnits(offer);
                      const flashPricing =
                        offer.productId && offer.originalPriceCents > 0
                          ? computeClientFlashUnitPricing(offer, offer.originalPriceCents)
                          : null;
                      return (
                        <div
                          key={offer.id}
                          className="rounded-xl border border-amber-300 bg-gradient-to-br from-amber-50 to-orange-50 px-3.5 py-3 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="rounded bg-[#061B36] px-2 py-0.5 text-[10px] font-extrabold text-amber-300">
                              {formatClientFlashBadge(offer)}
                            </span>
                            <span className="font-mono text-xs font-extrabold text-orange-800 tabular-nums">
                              {formatFlashCountdown(offer.endsAt, nowMs)}
                            </span>
                          </div>
                          <p className="text-xs font-extrabold text-[#061B36]">{offer.title}</p>
                          {offer.description && (
                            <p className="text-[11px] text-slate-600">{offer.description}</p>
                          )}
                          <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] tabular-nums">
                            {remaining !== null ? (
                              <span className="font-bold text-amber-900">
                                Quedan {remaining} u.
                              </span>
                            ) : (
                              <span className="font-semibold text-amber-900">Cupo libre</span>
                            )}
                            {flashPricing && (
                              <span className="font-mono font-extrabold text-orange-700">
                                <span className="mr-1.5 font-normal text-slate-400 line-through">
                                  {formatARS(offer.originalPriceCents)}
                                </span>
                                {formatARS(flashPricing.flashUnitPriceCents)}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {regularOffers.length > 0 && (
                <div className="space-y-2">
                  <h4 className="font-display text-sm font-extrabold text-[#061B36]">
                    Ofertas &amp; Happy Hours Vigentes
                  </h4>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {regularOffers.map((offer) => (
                      <div
                        key={offer.id}
                        className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5"
                      >
                        <p className="text-xs font-extrabold text-amber-950">{offer.name}</p>
                        <p className="font-mono text-xs font-semibold text-amber-800">
                          {offer.label}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-3">
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <h4 className="font-display text-sm font-extrabold text-[#061B36]">
                    Carta Disponible ({filteredProducts.length} platos)
                  </h4>
                  {data.products.length > 5 && (
                    <div className="relative w-full sm:w-56">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={dishQuery}
                        onChange={(e) => setDishQuery(e.target.value)}
                        placeholder="Buscar en la carta..."
                        className="min-h-[40px] w-full rounded-xl border border-[#DCE5F0] bg-[#F8FAFC] pl-8 pr-3 text-xs text-[#061B36] focus:border-blue-700 focus:bg-white focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                {filteredProducts.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    No encontramos platos que coincidan con “{dishQuery}”.
                  </p>
                ) : (
                  data.categories.map((cat) => {
                    const catProducts = filteredProducts.filter((p) => p.categoryId === cat.id);
                    if (catProducts.length === 0) return null;
                    return (
                      <div key={cat.id} className="space-y-2">
                        <h5 className="border-b border-slate-100 pb-1 text-xs font-bold uppercase tracking-wider text-slate-500">
                          {cat.name}
                        </h5>
                        <div className="divide-y divide-slate-100">
                          {catProducts.map((prod) => {
                            const isDishSaved = savedDishIds.includes(prod.id);
                            const matchedFlash = getBestProductFlashOffer(
                              liveFlashOffers,
                              prod.id,
                              prod.priceCents,
                              'all',
                              data.branch.id,
                              nowMs,
                            );
                            const flashUnitPrice = matchedFlash
                              ? computeClientFlashUnitPricing(matchedFlash, prod.priceCents)
                                  .flashUnitPriceCents
                              : null;
                            const flashRem = matchedFlash
                              ? getClientRemainingFlashUnits(matchedFlash)
                              : null;
                            return (
                              <div
                                key={prod.id}
                                className="flex items-start justify-between gap-3 py-2.5"
                              >
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <p className="text-sm font-bold text-[#061B36]">
                                      {prod.isCombo && (
                                        <span className="mr-1.5 font-mono text-xs text-blue-700">
                                          [COMBO]
                                        </span>
                                      )}
                                      {prod.name}
                                    </p>
                                    {matchedFlash && (
                                      <span className="inline-flex items-center gap-1 rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-extrabold text-orange-800">
                                        <Zap className="h-3 w-3" />
                                        {formatClientFlashBadge(matchedFlash)}
                                        {flashRem !== null ? ` · ${flashRem} u.` : ''}
                                      </span>
                                    )}
                                  </div>
                                  {prod.description && (
                                    <p className="text-xs text-slate-500">{prod.description}</p>
                                  )}
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  {flashUnitPrice !== null ? (
                                    <div className="text-right tabular-nums">
                                      <p className="font-mono text-[11px] text-slate-400 line-through">
                                        {formatARS(prod.priceCents)}
                                      </p>
                                      <p className="font-mono text-sm font-extrabold text-orange-700">
                                        {formatARS(flashUnitPrice)}
                                      </p>
                                    </div>
                                  ) : (
                                    <span className="font-mono text-sm font-extrabold text-[#061B36] tabular-nums">
                                      {formatARS(prod.priceCents)}
                                    </span>
                                  )}
                                  {onToggleSaveDish && (
                                    <button
                                      type="button"
                                      onClick={() => onToggleSaveDish(data.branch.id, prod.id)}
                                      aria-label={
                                        isDishSaved
                                          ? `Quitar ${prod.name} de guardados`
                                          : `Guardar ${prod.name}`
                                      }
                                      title={isDishSaved ? 'Plato guardado' : 'Guardar plato'}
                                      className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border transition-colors ${
                                        isDishSaved
                                          ? 'border-blue-700 bg-blue-50 text-blue-700'
                                          : 'border-[#DCE5F0] bg-white text-slate-500 hover:bg-slate-50 hover:text-blue-700'
                                      }`}
                                    >
                                      <Bookmark
                                        className={`h-4 w-4 ${isDishSaved ? 'fill-blue-700' : ''}`}
                                      />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
