import {
  Bookmark,
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  Navigation,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { buildGoogleMapsDirectionsUrl, type Coords } from '../../hooks/useDiscoveryRadar.ts';
import {
  formatARS,
  type DinerUserProfile,
  type PublicRecommendationPayload,
} from '../../types.ts';

interface DinerRecommendationModalProps {
  isOpen: boolean;
  loading: boolean;
  error: string | null;
  data: PublicRecommendationPayload | null;
  dinerUser: DinerUserProfile | null;
  isAlreadySaved: boolean;
  savingBusy: boolean;
  userCoords: Coords | null;
  onClose: () => void;
  onSaveRecommendation: (data: PublicRecommendationPayload) => Promise<void>;
  onOpenVenueMenu: (data: PublicRecommendationPayload) => void;
}

function safeImageUrl(raw?: string | null): string | null {
  const val = (raw || '').trim();
  if (!val) return null;
  if (val.startsWith('/') && !val.startsWith('//')) return val;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function DinerRecommendationModal({
  isOpen,
  loading,
  error,
  data,
  dinerUser,
  isAlreadySaved,
  savingBusy,
  userCoords,
  onClose,
  onSaveRecommendation,
  onOpenVenueMenu,
}: DinerRecommendationModalProps) {
  if (!isOpen) return null;

  const imgSrc = data ? safeImageUrl(data.saved.itemImageUrl) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#061B36]/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-slate-300 sm:hidden" />
        <div className="flex items-center justify-between gap-3 border-b border-[#DCE5F0] px-5 py-4">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-700">
              <UserCheck className="h-3.5 w-3.5" />
              {data ? `Recomendado por ${data.recommendedBy}` : 'Recomendación compartida'}
            </p>
            <h2 className="truncate font-display text-lg font-extrabold text-[#061B36]">
              {data ? data.saved.itemTitle : 'Cargando recomendación...'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar recomendación"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#DCE5F0] text-slate-600 hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {loading ? (
            <p className="py-8 text-center text-sm text-slate-500">
              Cargando detalle de la recomendación...
            </p>
          ) : error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-800">
              {error}
            </div>
          ) : data ? (
            <>
              {imgSrc && (
                <div className="aspect-[16/9] w-full overflow-hidden rounded-2xl border border-[#DCE5F0] bg-slate-100">
                  <img
                    src={imgSrc}
                    alt={data.saved.itemTitle}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
              )}

              <div className="space-y-2 rounded-2xl border border-[#DCE5F0] bg-[#F8FAFC] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#061B36]">
                    {data.saved.venueName} · {data.saved.branchName} · {data.saved.city}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 font-bold ${
                      data.isOpenNow ? 'text-emerald-700' : 'text-slate-600'
                    }`}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    {data.isOpenNow ? 'Abierto ahora' : 'Cerrado ahora'}
                  </span>
                </div>

                {data.saved.itemType === 'dish' && data.saved.itemPriceCents !== null && (
                  <p className="font-mono text-sm font-extrabold text-blue-700 tabular-nums">
                    Plato recomendado · {formatARS(data.saved.itemPriceCents)}
                  </p>
                )}

                {data.saved.address && (
                  <p className="text-xs text-slate-600">
                    <MapPin className="mr-1 inline h-3.5 w-3.5 text-blue-700" />
                    {data.saved.address}, {data.saved.city}
                  </p>
                )}

                {data.saved.note && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-950">
                    <span className="font-bold">{data.recommendedBy} escribió:</span> “
                    {data.saved.note}”
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => onOpenVenueMenu(data)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#061B36] px-4 text-xs font-extrabold text-white hover:bg-slate-800"
                >
                  <Sparkles className="h-4 w-4 text-amber-400" />
                  Ver Carta en vivo
                </button>

                <button
                  type="button"
                  disabled={savingBusy || isAlreadySaved}
                  onClick={() => void onSaveRecommendation(data)}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-4 text-xs font-extrabold transition-colors ${
                    isAlreadySaved
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-blue-700 bg-blue-700 text-white hover:bg-blue-800'
                  } disabled:opacity-75`}
                >
                  {isAlreadySaved ? (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      Guardado en tu lista
                    </>
                  ) : (
                    <>
                      <Bookmark className="h-4 w-4" />
                      {dinerUser ? 'Guardar en mis guardados' : 'Ingresar y guardar'}
                    </>
                  )}
                </button>
              </div>

              {(data.latitude !== null || data.saved.address) && (
                <a
                  href={buildGoogleMapsDirectionsUrl(
                    {
                      latitude: data.latitude,
                      longitude: data.longitude,
                      address: data.saved.address,
                      city: data.saved.city,
                      restaurantName: data.saved.venueName,
                    },
                    userCoords,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#DCE5F0] bg-white px-4 text-xs font-bold text-[#061B36] hover:bg-slate-50"
                >
                  <Navigation className="h-3.5 w-3.5 text-blue-700" />
                  Cómo llegar en Google Maps
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
