import {
  CalendarClock,
  Flame,
  Heart,
  MapPin,
  Navigation,
  ShoppingBag,
  Star,
  Utensils,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import {
  buildGoogleMapsDirectionsUrl,
  getVenueCoverImage,
  type Coords,
  type QuickBookTarget,
} from '../../hooks/useDiscoveryRadar.ts';
import { formatARS, type PublicDiscoveryVenue } from '../../types.ts';
import {
  computeClientFlashUnitPricing,
  formatClientFlashBadge,
  formatFlashCountdown,
  getClientRemainingFlashUnits,
  isClientFlashOfferLive,
} from '../../utils/flashOffersClient.ts';
import { formatDistanceLabelLike } from '../../utils/geoFormat.ts';

interface QuieroComerVenueCardProps {
  venue: PublicDiscoveryVenue;
  isFavorite: boolean;
  isSelected: boolean;
  userCoords: Coords | null;
  nowMs?: number;
  onSelect: (branchId: number) => void;
  onToggleFavorite: (branchId: number) => void;
  onOpenDetail: (venue: PublicDiscoveryVenue) => void;
  onOpenQuickBooking: (target: QuickBookTarget) => void;
}

export function QuieroComerVenueCard({
  venue,
  isFavorite,
  isSelected,
  userCoords,
  nowMs,
  onSelect,
  onToggleFavorite,
  onOpenDetail,
  onOpenQuickBooking,
}: QuieroComerVenueCardProps) {
  const coverSrc = getVenueCoverImage(venue);
  const [imgFailed, setImgFailed] = useState(false);

  const liveFlash =
    (venue.activeFlashOffers || []).find((o) => isClientFlashOfferLive(o, { nowMs })) ?? null;
  const liveFlashRemaining = liveFlash ? getClientRemainingFlashUnits(liveFlash) : null;
  const liveFlashPrice =
    liveFlash && liveFlash.productId && liveFlash.originalPriceCents > 0
      ? computeClientFlashUnitPricing(liveFlash, liveFlash.originalPriceCents).flashUnitPriceCents
      : null;
  const regularOffer = venue.activeOffers.find((o) => !o.isFlashAuto && !o.isFlashOffer) ?? null;

  return (
    <article
      onClick={() => onSelect(venue.branchId)}
      className={`flex flex-col justify-between overflow-hidden rounded-2xl border bg-white transition-all duration-150 ${
        isSelected
          ? 'border-[#0066E6] ring-2 ring-[#0066E6]/15 shadow-sm'
          : 'border-[#DCE5F0] hover:border-slate-300 hover:shadow-sm'
      }`}
    >
      <div>
        {/* HEADER COMPACTO */}
        <div className="flex items-center justify-between gap-2.5 px-3.5 py-3">
          <div className="min-w-0">
            <h3 className="truncate font-display text-base font-extrabold text-[#061B36]">
              {venue.restaurantName}
            </h3>
            <p className="truncate text-xs text-slate-500">
              {venue.cuisineTag}
              {venue.branchName ? ` · ${venue.branchName}` : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(venue.branchId);
            }}
            aria-label={isFavorite ? 'Quitar de favoritos' : 'Guardar en favoritos'}
            className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors ${
              isFavorite
                ? 'border-rose-200 bg-rose-50 text-rose-600'
                : 'border-[#DCE5F0] bg-white text-slate-500 hover:bg-slate-50 hover:text-rose-500'
            }`}
          >
            <Heart className={`h-4 w-4 ${isFavorite ? 'fill-rose-500' : ''}`} />
          </button>
        </div>

        {/* PORTADA COMPACTA */}
        <div
          onClick={(e) => {
            e.stopPropagation();
            onOpenDetail(venue);
          }}
          className="relative h-36 sm:h-40 w-full cursor-pointer overflow-hidden bg-[#061B36]"
        >
          {!imgFailed ? (
            <img
              src={coverSrc}
              alt={venue.restaurantName}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-slate-300">
              <Utensils className="h-6 w-6 text-sky-400" />
              <span className="text-xs font-bold text-white">{venue.restaurantName}</span>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#061B36]/85 via-[#061B36]/15 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs text-white">
            <span className="inline-flex items-center gap-1.5 font-bold tabular-nums">
              <Utensils className="h-3.5 w-3.5 text-emerald-300" />
              {venue.availableTablesCount > 0
                ? `${venue.availableTablesCount} mesas libres`
                : venue.totalTablesCount > 0
                  ? 'Sin mesas libres'
                  : 'Barra / Retiro'}
            </span>
            <div className="flex items-center gap-2 font-mono tabular-nums">
              {venue.distanceKm !== null && (
                <span className="rounded-md bg-black/55 px-2 py-0.5 text-[11px] font-bold text-amber-300">
                  {formatDistanceLabelLike(venue.distanceKm)}
                  {venue.walkingMinutes ? ` · ${venue.walkingMinutes}m` : ''}
                </span>
              )}
              {venue.ratingAvg !== null && (
                <span className="inline-flex items-center gap-1 rounded-md bg-black/55 px-2 py-0.5 text-[11px] font-bold text-white">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                  {venue.ratingAvg.toFixed(1)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* DATOS ESENCIALES */}
        <div className="space-y-2.5 px-3.5 pt-3 pb-2.5">
          <div className="flex items-center gap-1.5 text-xs text-slate-600">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#0066E6]" />
            <span className="truncate">
              {venue.address ? `${venue.address}, ` : ''}
              {venue.city}
            </span>
          </div>

          {liveFlash && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenDetail(venue);
              }}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50 px-3 py-2 text-left transition-colors hover:border-amber-400"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <Zap className="h-3.5 w-3.5 shrink-0 text-orange-600" />
                  <span className="rounded bg-[#061B36] px-1.5 py-0.5 text-[10px] font-extrabold text-amber-300">
                    {formatClientFlashBadge(liveFlash)}
                  </span>
                  <span className="truncate text-xs font-extrabold text-[#061B36]">
                    {liveFlash.title}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-amber-900 tabular-nums">
                  <span>Termina en {formatFlashCountdown(liveFlash.endsAt, nowMs)}</span>
                  {liveFlashRemaining !== null && (
                    <span>· Quedan {liveFlashRemaining} u.</span>
                  )}
                </div>
              </div>
              {liveFlashPrice !== null && (
                <div className="shrink-0 text-right tabular-nums">
                  <p className="font-mono text-[10px] text-slate-400 line-through">
                    {formatARS(liveFlash.originalPriceCents)}
                  </p>
                  <p className="font-mono text-xs font-extrabold text-orange-700">
                    {formatARS(liveFlashPrice)}
                  </p>
                </div>
              )}
            </button>
          )}

          {venue.flashHappyHour?.active ? (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2">
              <div className="min-w-0">
                <p className="inline-flex items-center gap-1 text-[11px] font-extrabold text-amber-900">
                  <Flame className="h-3.5 w-3.5 shrink-0 text-orange-600" />
                  <span className="truncate">{venue.flashHappyHour.headline}</span>
                </p>
              </div>
              {venue.publicBookingEnabled && venue.availableTablesCount > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenQuickBooking({
                      slug: venue.slug,
                      restaurantName: venue.restaurantName,
                      branchId: venue.branchId,
                      branchName: venue.branchName,
                      address: venue.address,
                      city: venue.city,
                      latitude: venue.latitude,
                      longitude: venue.longitude,
                      flashHeadline: venue.flashHappyHour?.headline,
                      availableTablesCount: venue.availableTablesCount,
                    });
                  }}
                  className="inline-flex min-h-[36px] shrink-0 items-center rounded-lg bg-[#061B36] px-2.5 text-[11px] font-bold text-amber-300"
                >
                  Reservar
                </button>
              )}
            </div>
          ) : !liveFlash && regularOffer ? (
            <p className="flex items-center gap-1.5 truncate text-xs font-semibold text-amber-800">
              <Flame className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span className="truncate">
                {regularOffer.name} · {regularOffer.label}
              </span>
            </p>
          ) : !liveFlash && venue.combosCount > 0 ? (
            <p className="truncate text-xs font-semibold text-slate-600">
              {venue.combosCount} {venue.combosCount === 1 ? 'combo' : 'combos'} en carta
            </p>
          ) : null}
        </div>
      </div>

      {/* ACCIONES */}
      <div className="px-3.5 pb-3.5 pt-1 space-y-1.5">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenDetail(venue);
            }}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#061B36] px-3 text-xs font-bold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            Ver carta
          </button>
          <a
            href={buildGoogleMapsDirectionsUrl(venue, userCoords)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-white px-3 text-xs font-bold text-[#061B36] transition-colors hover:bg-slate-50 whitespace-nowrap"
          >
            <Navigation className="h-3.5 w-3.5 shrink-0 text-[#0066E6]" />
            Cómo llegar
          </a>
        </div>

        {(venue.publicBookingEnabled || venue.deliveryEnabled || venue.pickupEnabled) && (
          <div className="flex items-center justify-between gap-2 pt-0.5 text-xs font-semibold">
            {venue.publicBookingEnabled && (
              <a
                href={`/reservar/${encodeURIComponent(venue.slug)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex min-h-[40px] items-center gap-1.5 text-[#0066E6] hover:underline"
              >
                <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                Reservar mesa
              </a>
            )}
            {(venue.deliveryEnabled || venue.pickupEnabled) && (
              <a
                href={`/pedir/${encodeURIComponent(venue.slug)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex min-h-[40px] items-center gap-1.5 text-slate-600 hover:text-[#061B36] hover:underline"
              >
                <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                Pedir / Retirar
              </a>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
